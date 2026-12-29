/** All monetary values are stored as integer paise (1 INR = 100 paise). */
export function rupeesToPaise(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new TypeError('Invalid rupee amount');
  return Math.round(n * 100);
}

export function paiseToRupees(value) {
  return Number((Number(value || 0) / 100).toFixed(2));
}

export function formatINR(paise) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(paise || 0) / 100);
}

export function percentageOf(amount, percent) {
  return Math.round((Number(amount) * Number(percent)) / 100);
}

export function assertNonNegativeInt(value, field = 'amount') {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer (paise)`);
  }
  return value;
}
