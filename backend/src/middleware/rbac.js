import Vendor from '../models/Vendor.js';
import ApiError from '../utils/ApiError.js';

/** Explicit role gate. Always used after authenticate(). */
export function requireRole(...roles) {
  return function roleGuard(req, _res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(ApiError.forbidden('Your role does not permit this operation', 'ROLE_FORBIDDEN'));
    }
    return next();
  };
}

/** Loads the vendor organisation owned by the authenticated user. */
export async function loadOwnVendor(req, _res, next) {
  try {
    const vendor = await Vendor.findOne({ user: req.user._id });
    if (!vendor) return next(ApiError.notFound('Vendor profile not found', 'VENDOR_NOT_FOUND'));
    req.vendor = vendor;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireApprovedVendor(req, _res, next) {
  if (!req.vendor) return next(ApiError.forbidden('Vendor profile required', 'VENDOR_REQUIRED'));
  if (req.vendor.status !== 'approved') {
    return next(ApiError.forbidden('Your vendor account is not active', 'VENDOR_NOT_ACTIVE'));
  }
  return next();
}

export const requireCustomer = requireRole('customer');
export const requireAdmin = requireRole('admin');
export const requireVendor = requireRole('vendor');
