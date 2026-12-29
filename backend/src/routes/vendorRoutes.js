import { Router } from 'express';
import validate from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole, loadOwnVendor, requireApprovedVendor } from '../middleware/rbac.js';
import { idParams } from '../validators/common.js';
import {
  vendorApplicationSchema,
  vendorProfileUpdateSchema,
  vendorProductListQuery,
  vendorPublicQuery,
  inventoryQuery,
  vendorIdSchema,
} from '../validators/vendor.js';
import {
  productCreateSchema,
  productUpdateSchema,
  skuCreateSchema,
  skuUpdateSchema,
  skuParams,
} from '../validators/catalog.js';
import { orderListQuery, vendorOrderListQuery, fulfilmentSchema } from '../validators/orders.js';
import { analyticsQuery, notificationListQuery } from '../validators/admin.js';
import {
  applyVendor,
  getMyApplication,
  getVendorProfile,
  updateVendorProfile,
  listVendorProducts,
  getVendorProduct,
  createVendorProduct,
  updateVendorProduct,
  deleteVendorProduct,
  addVendorSku,
  updateVendorSku,
  deleteVendorSku,
  listVendorInventory,
  listVendorOrders,
  getVendorOrder,
  getVendorAnalytics,
  updateFulfilment,
} from '../controllers/vendorController.js';

const router = Router();

// --- Vendor onboarding (any signed-in shopper or vendor may apply / check status) ---
router.post('/vendor/apply', authenticate, validate(vendorApplicationSchema), applyVendor);
router.get('/vendor/application', authenticate, getMyApplication);

// --- Storefront profile (approved vendors only) ---
router.get('/vendor/profile', authenticate, requireRole('vendor'), loadOwnVendor, requireApprovedVendor, getVendorProfile);
router.patch('/vendor/profile', authenticate, requireRole('vendor'), loadOwnVendor, requireApprovedVendor, validate(vendorProfileUpdateSchema), updateVendorProfile);

// --- Vendor management: every handler scopes queries to req.vendor._id loaded from the user ---
const vendorWrite = [authenticate, requireRole('vendor'), loadOwnVendor, requireApprovedVendor];

router.get('/vendor/products', ...vendorWrite, validate({ query: vendorProductListQuery }), listVendorProducts);
router.post('/vendor/products', ...vendorWrite, validate(productCreateSchema), createVendorProduct);
router.get('/vendor/products/:id', ...vendorWrite, validate({ params: idParams }), getVendorProduct);
router.patch('/vendor/products/:id', ...vendorWrite, validate(productUpdateSchema), updateVendorProduct);
router.delete('/vendor/products/:id', ...vendorWrite, validate({ params: idParams }), deleteVendorProduct);
router.post('/vendor/products/:id/skus', ...vendorWrite, validate(skuCreateSchema), addVendorSku);
router.patch('/vendor/products/:id/skus/:skuId', ...vendorWrite, validate(skuUpdateSchema), updateVendorSku);
router.delete('/vendor/products/:id/skus/:skuId', ...vendorWrite, validate(skuParams), deleteVendorSku);

router.get('/vendor/inventory', ...vendorWrite, validate({ query: inventoryQuery }), listVendorInventory);

router.get('/vendor/orders', ...vendorWrite, validate({ query: vendorOrderListQuery }), listVendorOrders);
router.get('/vendor/orders/:id', ...vendorWrite, validate({ params: idParams }), getVendorOrder);
router.patch('/vendor/orders/:orderId/groups/:groupId/fulfilment', ...vendorWrite, validate(fulfilmentSchema), updateFulfilment);

router.get('/vendor/analytics', ...vendorWrite, validate({ query: analyticsQuery }), getVendorAnalytics);

export { orderListQuery, vendorPublicQuery, vendorIdSchema };
export default router;
