/**
 * Pure, deterministic pricing engine. All amounts are integer paise.
 * The server is the single source of truth for every checkout value.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  flatShippingFee: 4900,
  freeShippingThreshold: 99900,
  defaultCommissionRate: 10,
  defaultTaxRate: 18,
  reservationMinutes: 15,
  returnWindowDays: 7,
  currency: 'INR',
  platformName: 'Vendora',
  supportEmail: 'support@vendora.test',
});

export function couponEligibleLine(coupon, line) {
  if (!coupon) return false;
  const scope = coupon.scope || 'all';
  if (scope === 'vendor') return (coupon.vendorIds || []).some((id) => String(id) === String(line.vendorId));
  if (scope === 'category') return (coupon.categoryIds || []).some((id) => String(id) === String(line.categoryId));
  return true;
}

/**
 * Evaluates a coupon against cart lines. Validity (dates, usage limits, ownership)
 * is checked by the caller against the database; this function is pure.
 */
export function evaluateCoupon(coupon, lines, now = new Date()) {
  if (!coupon) return { valid: false, discount: 0, reason: 'Coupon not found' };
  if (coupon.isActive === false) return { valid: false, discount: 0, reason: 'Coupon is inactive' };
  if (coupon.startsAt && new Date(coupon.startsAt) > now) return { valid: false, discount: 0, reason: 'Coupon is not active yet' };
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) return { valid: false, discount: 0, reason: 'Coupon has expired' };
  if (coupon.usageLimit != null && (coupon.usedCount || 0) >= coupon.usageLimit) {
    return { valid: false, discount: 0, reason: 'Coupon usage limit reached' };
  }

  const eligible = lines.filter((line) => couponEligibleLine(coupon, line));
  const eligibleSubtotal = eligible.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  if (eligible.length === 0) return { valid: false, discount: 0, reason: 'Coupon does not apply to items in this cart' };
  if (coupon.minOrderAmount && eligibleSubtotal < coupon.minOrderAmount) {
    return { valid: false, discount: 0, reason: `Minimum order of ₹${Math.ceil(coupon.minOrderAmount / 100)} required` };
  }

  let discount = 0;
  if (coupon.type === 'percent') {
    discount = Math.floor((eligibleSubtotal * coupon.value) / 100);
    if (coupon.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
  } else if (coupon.type === 'fixed') {
    discount = coupon.value;
  } else {
    return { valid: false, discount: 0, reason: 'Unsupported coupon type' };
  }
  discount = Math.max(0, Math.min(discount, eligibleSubtotal));
  return { valid: true, discount, eligibleSubtotal, reason: null };
}

/** Proportionally allocates an integer discount across lines using largest remainders. */
export function allocateDiscount(lines, discountTotal) {
  const weights = lines.map((line) => line.unitPrice * line.quantity);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (discountTotal <= 0 || totalWeight <= 0) return lines.map(() => 0);
  const capped = Math.min(discountTotal, totalWeight);
  const raw = weights.map((w) => (w * capped) / totalWeight);
  const floors = raw.map((v) => Math.floor(v));
  let remainder = capped - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v), weight: weights[i] }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.i - b.i);
  for (let k = 0; k < order.length && remainder > 0; k += 1) {
    floors[order[k].i] += 1;
    remainder -= 1;
  }
  return floors;
}

/**
 * @param {object} params
 * @param {Array} params.items cart lines enriched with DB data:
 *   { skuId, productId, vendorId, categoryId, name, skuCode, skuName, image,
 *     unitPrice, quantity, taxRate, commissionRate }
 * @param {object|null} params.coupon coupon document (or plain object)
 * @param {object} params.settings platform settings
 * @param {Date} params.now
 */
export function calculateTotals({ items, coupon = null, settings = DEFAULT_SETTINGS, now = new Date() }) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Cannot calculate totals for an empty cart');

  let couponResult = { valid: true, discount: 0, reason: null };
  if (coupon) couponResult = evaluateCoupon(coupon, items, now);
  if (coupon && !couponResult.valid) throw new Error(couponResult.reason || 'Invalid coupon');

  const eligibleFlags = items.map((line) => (coupon ? couponEligibleLine(coupon, line) : false));
  const eligibleIndexes = eligibleFlags.map((flag, i) => (flag ? i : -1)).filter((i) => i >= 0);
  const eligibleLines = eligibleIndexes.map((i) => items[i]);
  const allocatedEligible = coupon && couponResult.discount > 0 ? allocateDiscount(eligibleLines, couponResult.discount) : eligibleLines.map(() => 0);
  const discountByLine = items.map(() => 0);
  eligibleIndexes.forEach((lineIndex, j) => {
    discountByLine[lineIndex] = allocatedEligible[j];
  });

  const computedItems = items.map((line, i) => {
    const subtotal = line.unitPrice * line.quantity;
    const discount = Math.min(discountByLine[i], subtotal);
    const taxable = subtotal - discount;
    const taxRate = line.taxRate ?? settings.defaultTaxRate ?? 18;
    const taxAmount = Math.round((taxable * taxRate) / 100);
    const lineTotal = taxable + taxAmount;
    const commissionRate = line.commissionRate ?? settings.defaultCommissionRate ?? 10;
    const commissionAmount = Math.round((taxable * commissionRate) / 100);
    return {
      ...line,
      subtotal,
      discount,
      taxRate,
      taxAmount,
      lineTotal,
      commissionRate,
      commissionAmount,
      vendorPayout: lineTotal - commissionAmount,
    };
  });

  const groupMap = new Map();
  for (const line of computedItems) {
    const key = String(line.vendorId);
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        vendorId: line.vendorId,
        items: [],
        subtotal: 0,
        discountTotal: 0,
        taxTotal: 0,
        shippingTotal: 0,
        total: 0,
        commissionTotal: 0,
        vendorPayout: 0,
      });
    }
    const group = groupMap.get(key);
    group.items.push(line);
    group.subtotal += line.subtotal;
    group.discountTotal += line.discount;
    group.taxTotal += line.taxAmount;
  }

  const groups = [...groupMap.values()].map((group) => {
    const merchandise = group.subtotal - group.discountTotal + group.taxTotal;
    const shippingTotal = merchandise >= settings.freeShippingThreshold ? 0 : settings.flatShippingFee;
    const commissionTotal = group.items.reduce((sum, item) => sum + item.commissionAmount, 0);
    const payout = group.items.reduce((sum, item) => sum + item.vendorPayout, 0);
    return {
      ...group,
      shippingTotal,
      total: merchandise + shippingTotal,
      commissionTotal,
      vendorPayout: payout + shippingTotal,
    };
  });

  const sum = (field, source = computedItems) => source.reduce((acc, item) => acc + item[field], 0);
  const subtotal = sum('subtotal');
  const discountTotal = sum('discount');
  const taxTotal = sum('taxAmount');
  const shippingTotal = groups.reduce((acc, g) => acc + g.shippingTotal, 0);
  const grandTotal = groups.reduce((acc, g) => acc + g.total, 0);
  const commissionTotal = groups.reduce((acc, g) => acc + g.commissionTotal, 0);
  const vendorPayoutTotal = groups.reduce((acc, g) => acc + g.vendorPayout, 0);

  if (grandTotal !== subtotal - discountTotal + taxTotal + shippingTotal) {
    throw new Error('Pricing invariant violated: totals do not reconcile');
  }

  return {
    items: computedItems,
    groups,
    coupon: coupon
      ? { couponId: coupon._id || coupon.id, code: coupon.code, type: coupon.type, discountTotal: discountTotal }
      : null,
    subtotal,
    discountTotal,
    taxTotal,
    shippingTotal,
    grandTotal,
    commissionTotal,
    vendorPayoutTotal,
    currency: settings.currency || 'INR',
  };
}
