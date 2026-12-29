export function publicVendor(v) {
  if (!v) return null;
  return {
    id: String(v._id || v.id),
    businessName: v.businessName,
    slug: v.slug,
    description: v.description || '',
    logoUrl: v.logoUrl || '',
    bannerUrl: v.bannerUrl || '',
    status: v.status,
    createdAt: v.createdAt,
  };
}

export function publicProductCard(p, { vendor = null, category = null } = {}) {
  return {
    id: String(p._id),
    name: p.name,
    slug: p.slug,
    brand: p.brand || '',
    image: p.images?.[0]?.url || '',
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    compareAtPrice: p.compareAtPrice || 0,
    ratingAverage: p.ratingAverage || 0,
    ratingCount: p.ratingCount || 0,
    soldCount: p.soldCount || 0,
    inStock: (p.totalStock || 0) > 0,
    totalStock: p.totalStock || 0,
    tags: p.tags || [],
    vendor: vendor ? { id: String(vendor._id), businessName: vendor.businessName, slug: vendor.slug } : null,
    category: category ? { id: String(category._id), name: category.name, slug: category.slug } : null,
    createdAt: p.createdAt,
  };
}

export function presentOrder({ order, items = [], role = 'customer', vendorId = null, payment = null }) {
  const o = order.toObject ? order.toObject() : order;
  const isVendor = role === 'vendor';
  const isCustomer = role === 'customer';
  const groups = (o.groups || [])
    .filter((g) => !isVendor || String(g.vendor) === String(vendorId))
    .map((g) => {
      const base = {
        id: String(g._id),
        vendor: String(g.vendor),
        vendorName: g.vendorName,
        status: g.status,
        subtotal: g.subtotal,
        discountTotal: g.discountTotal,
        taxTotal: g.taxTotal,
        shippingTotal: g.shippingTotal,
        total: g.total,
        carrier: g.carrier || '',
        trackingNumber: g.trackingNumber || '',
        trackingUrl: g.trackingUrl || '',
        placedAt: g.placedAt,
        processingAt: g.processingAt,
        shippedAt: g.shippedAt,
        deliveredAt: g.deliveredAt,
        refundedAt: g.refundedAt,
        cancellationReason: g.cancellationReason || '',
        items: items
          .filter((i) => String(i.groupId) === String(g._id) && (!isVendor || String(i.vendor) === String(vendorId)))
          .map((i) => ({
            id: String(i._id),
            product: String(i.product),
            sku: String(i.sku),
            productName: i.productName,
            productSlug: i.productSlug,
            skuCode: i.skuCode,
            skuTitle: i.skuTitle,
            image: i.image,
            unitPrice: i.unitPrice,
            quantity: i.quantity,
            subtotal: i.subtotal,
            discount: i.discount,
            taxRate: i.taxRate,
            taxAmount: i.taxAmount,
            lineTotal: i.lineTotal,
            status: i.status,
            refundedAmount: i.refundedAmount || 0,
            reviewed: Boolean(i.reviewed),
          })),
      };
      if (!isCustomer) {
        base.commissionTotal = g.commissionTotal;
        base.vendorPayout = g.vendorPayout;
      }
      return base;
    });

  const totalQty = items
    .filter((i) => !isVendor || String(i.vendor) === String(vendorId))
    .reduce((sum, i) => sum + i.quantity, 0);

  const result = {
    id: String(o._id),
    orderNumber: o.orderNumber,
    customer: isCustomer || role === 'admin' ? String(o.customer) : undefined,
    status: o.status,
    paymentStatus: o.paymentStatus,
    currency: o.currency,
    subtotal: o.subtotal,
    discountTotal: o.discountTotal,
    taxTotal: o.taxTotal,
    shippingTotal: o.shippingTotal,
    grandTotal: o.grandTotal,
    refundedTotal: o.refundedTotal,
    couponCode: o.couponCode,
    groups,
    shippingAddress: o.shippingAddress,
    reservationExpiresAt: o.reservationExpiresAt,
    paidAt: o.paidAt,
    cancelledAt: o.cancelledAt,
    expiredAt: o.expiredAt,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    totalQuantity: totalQty,
    statusHistory: o.statusHistory || [],
  };
  if (isVendor) {
    const visibleGroupIds = new Set(groups.map((g) => g.id));
    const vendorSubtotal = groups.reduce((sum, g) => sum + g.subtotal, 0);
    const vendorDiscount = groups.reduce((sum, g) => sum + g.discountTotal, 0);
    const vendorTax = groups.reduce((sum, g) => sum + g.taxTotal, 0);
    const vendorShipping = groups.reduce((sum, g) => sum + g.shippingTotal, 0);
    const vendorTotal = groups.reduce((sum, g) => sum + g.total, 0);
    result.vendorTotals = {
      subtotal: vendorSubtotal,
      discountTotal: vendorDiscount,
      taxTotal: vendorTax,
      shippingTotal: vendorShipping,
      total: vendorTotal,
      commissionTotal: groups.reduce((sum, g) => sum + (g.commissionTotal || 0), 0),
      vendorPayout: groups.reduce((sum, g) => sum + (g.vendorPayout || 0), 0),
      groupIds: [...visibleGroupIds],
    };
    delete result.subtotal;
    delete result.discountTotal;
    delete result.taxTotal;
    delete result.shippingTotal;
    delete result.grandTotal;
    delete result.refundedTotal;
  }
  if (payment) {
    result.payment = {
      id: String(payment._id),
      provider: payment.provider,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      method: payment.method,
      providerOrderId: payment.providerOrderId,
      providerPaymentId: payment.providerPaymentId,
      captured: payment.captured,
      verifiedAt: payment.verifiedAt,
      refundedAmount: payment.refundedAmount,
      createdAt: payment.createdAt,
    };
  }
  return result;
}

export function presentRefund(refund, order = null) {
  const r = refund.toObject ? refund.toObject() : refund;
  const o = order?.toObject ? order.toObject() : order;
  const group = o?.groups?.find((g) => String(g._id) === String(r.groupId));
  return {
    id: String(r._id),
    orderId: String(r.order),
    orderNumber: o?.orderNumber || null,
    groupId: String(r.groupId),
    group: group ? { id: String(group._id), vendorName: group.vendorName, status: group.status, total: group.total } : null,
    vendor: String(r.vendor),
    customer: r.customer ? String(r.customer) : undefined,
    amount: r.amount,
    reasonCategory: r.reasonCategory,
    reason: r.reason,
    status: r.status,
    isLatePayment: Boolean(r.isLatePayment),
    adminNote: r.adminNote,
    providerRefundId: r.providerRefundId,
    processedAt: r.processedAt,
    failureReason: r.failureReason,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
