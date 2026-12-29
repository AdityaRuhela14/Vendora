/** Formats integer paise as Indian rupees. Whole amounts drop the decimals. */
export function inr(paise, { showPaise = false } = {}) {
  const value = (Number(paise) || 0) / 100;
  const whole = Number.isInteger(value);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showPaise || !whole ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
  return `₹${formatted}`;
}

/** Rupee text/number input → integer paise. */
export function rupeesToPaise(input) {
  if (input === '' || input === null || input === undefined) return 0;
  const n = Number(String(input).replace(/,/g, '').trim());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Integer paise → plain rupee string for form inputs. */
export function paiseToRupees(paise) {
  const value = (Number(paise) || 0) / 100;
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

export function titleCase(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDate(value, options = {}) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...options });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

export function timeAgo(value) {
  if (!value) return '';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function parseAttributes(text = '') {
  // "Colour: Indigo, Size: M" → { Colour: 'Indigo', Size: 'M' }
  const out = {};
  for (const pair of String(text).split(/[,;\n]/)) {
    const idx = pair.indexOf(':');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

export function stringifyAttributes(attrs = {}) {
  return Object.entries(attrs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
}

/** Client-side calendar date helper for datetime-local inputs. */
export function toDateTimeLocal(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// --- Status vocabulary → { label, tone } (tone maps to Badge variants) ---

const ORDER = {
  pending_payment: ['Awaiting payment', 'amber'],
  placed: ['Placed', 'blue'],
  processing: ['Processing', 'amber'],
  partially_shipped: ['Partially shipped', 'blue'],
  shipped: ['Shipped', 'blue'],
  delivered: ['Delivered', 'green'],
  partially_refunded: ['Partially refunded', 'clay'],
  refunded: ['Refunded', 'clay'],
  cancelled: ['Cancelled', 'neutral'],
  expired: ['Expired', 'neutral'],
};

const PAYMENT = {
  pending: ['Pending', 'amber'],
  paid: ['Paid', 'green'],
  failed: ['Failed', 'red'],
  partially_refunded: ['Partially refunded', 'clay'],
  refunded: ['Refunded', 'clay'],
  expired: ['Expired', 'neutral'],
  cancelled: ['Cancelled', 'neutral'],
  created: ['Created', 'amber'],
  captured: ['Captured', 'green'],
};

const REFUND = {
  requested: ['Requested', 'amber'],
  processing: ['Processing', 'blue'],
  processed: ['Refunded', 'green'],
  rejected: ['Rejected', 'red'],
  failed: ['Failed', 'red'],
};

const DISPUTE = {
  open: ['Open', 'amber'],
  under_review: ['Under review', 'blue'],
  resolved: ['Resolved', 'green'],
  rejected: ['Rejected', 'red'],
};

const MODERATION = {
  pending: ['Pending review', 'amber'],
  approved: ['Approved', 'green'],
  flagged: ['Flagged', 'clay'],
  removed: ['Removed', 'red'],
};

const VENDOR = {
  pending: ['Pending review', 'amber'],
  approved: ['Approved', 'green'],
  rejected: ['Rejected', 'red'],
  suspended: ['Suspended', 'clay'],
};

const PRODUCT = {
  draft: ['Draft', 'neutral'],
  published: ['Published', 'green'],
  archived: ['Archived', 'neutral'],
};

const REVIEW = {
  pending: ['Pending moderation', 'amber'],
  approved: ['Published', 'green'],
  rejected: ['Not published', 'red'],
};

const USER = {
  active: ['Active', 'green'],
  suspended: ['Suspended', 'red'],
};

const MAPS = {
  order: ORDER,
  payment: PAYMENT,
  refund: REFUND,
  dispute: DISPUTE,
  moderation: MODERATION,
  vendor: VENDOR,
  product: PRODUCT,
  review: REVIEW,
  user: USER,
};

export function statusOf(kind, value) {
  const hit = MAPS[kind]?.[value];
  return hit ? { label: hit[0], tone: hit[1], value } : { label: titleCase(value || '—'), tone: 'neutral', value };
}

/** Label for a fulfilment sub-status of an order group. */
export function groupStatusMeta(group) {
  if (group.status === 'pending_payment') return statusOf('order', 'pending_payment');
  return statusOf('order', group.status);
}

export function refundReasonLabel(category) {
  return (
    {
      cancel: 'Changed my mind / no longer needed',
      damaged: 'Arrived damaged or defective',
      wrong_item: 'Wrong item received',
      not_received: 'Not received',
      other: 'Other',
    }[category] || titleCase(category)
  );
}

export function stockLabel(sku) {
  if (!sku) return '';
  if (!sku.isActive) return 'Unavailable';
  if (sku.available <= 0) return 'Out of stock';
  if (sku.available <= 3) return `Only ${sku.available} left`;
  return 'In stock';
}
