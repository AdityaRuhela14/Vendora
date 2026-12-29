import { Router } from 'express';
import validate from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { idParams } from '../validators/common.js';
import { categoryCreateSchema, categoryUpdateSchema } from '../validators/catalog.js';
import {
  vendorRejectSchema,
  vendorSuspendSchema,
  vendorReinstateSchema,
  adminVendorListQuery,
  adminProductListQuery,
  moderateProductSchema,
  adminUserListQuery,
  adminUserStatusSchema,
  moderateReviewSchema,
  adminReviewListQuery,
  couponCreateSchema,
  couponUpdateSchema,
  adminCouponListQuery,
  adminRefundListQuery,
  adminDisputeListQuery,
  auditLogQuery,
  settingsUpdateSchema,
  analyticsQuery,
} from '../validators/admin.js';
import { adminOrderListQuery, adminRefundDecisionSchema, adminDisputeDecisionSchema } from '../validators/orders.js';
import {
  listVendorApplications,
  listVendors,
  approveVendor,
  rejectVendor,
  suspendVendor,
  reinstateVendor,
  listUsers,
  updateUserStatus,
  listAdminProducts,
  moderateProduct,
  listAdminCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listAdminReviews,
  moderateReview,
  listAdminCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  listAdminOrders,
  getAdminOrder,
  listAdminRefunds,
  approveRefund,
  rejectRefund,
  listAdminDisputes,
  updateDispute,
  listAuditLogs,
  getAdminSettings,
  putAdminSettings,
  getAdminAnalytics,
  getQueueStatus,
} from '../controllers/adminController.js';

const router = Router();

// Every admin route requires an authenticated account with the admin role.
router.use('/admin', authenticate, requireRole('admin'));

// Dashboard & analytics
router.get('/admin/analytics', validate({ query: analyticsQuery }), getAdminAnalytics);
router.get('/admin/queues', getQueueStatus);

// Vendor applications & lifecycle
router.get('/admin/vendor-applications', validate({ query: adminVendorListQuery }), listVendorApplications);
router.post('/admin/vendor-applications/:id/approve', validate({ params: idParams }), approveVendor);
router.post('/admin/vendor-applications/:id/reject', validate(vendorRejectSchema), rejectVendor);
router.get('/admin/vendors', validate({ query: adminVendorListQuery }), listVendors);
router.post('/admin/vendors/:id/suspend', validate(vendorSuspendSchema), suspendVendor);
router.post('/admin/vendors/:id/reinstate', validate(vendorReinstateSchema), reinstateVendor);

// Customers / accounts
router.get('/admin/users', validate({ query: adminUserListQuery }), listUsers);
router.patch('/admin/users/:id/status', validate(adminUserStatusSchema), updateUserStatus);

// Catalogue moderation
router.get('/admin/products', validate({ query: adminProductListQuery }), listAdminProducts);
router.patch('/admin/products/:id/moderate', validate(moderateProductSchema), moderateProduct);

// Categories
router.get('/admin/categories', listAdminCategories);
router.post('/admin/categories', validate(categoryCreateSchema), createCategory);
router.patch('/admin/categories/:id', validate(categoryUpdateSchema), updateCategory);
router.delete('/admin/categories/:id', validate({ params: idParams }), deleteCategory);

// Reviews
router.get('/admin/reviews', validate({ query: adminReviewListQuery }), listAdminReviews);
router.patch('/admin/reviews/:id/moderate', validate(moderateReviewSchema), moderateReview);

// Coupons
router.get('/admin/coupons', validate({ query: adminCouponListQuery }), listAdminCoupons);
router.post('/admin/coupons', validate(couponCreateSchema), createCoupon);
router.patch('/admin/coupons/:id', validate(couponUpdateSchema), updateCoupon);
router.delete('/admin/coupons/:id', validate({ params: idParams }), deleteCoupon);

// Orders
router.get('/admin/orders', validate({ query: adminOrderListQuery }), listAdminOrders);
router.get('/admin/orders/:id', validate({ params: idParams }), getAdminOrder);

// Refunds & disputes
router.get('/admin/refunds', validate({ query: adminRefundListQuery }), listAdminRefunds);
router.post('/admin/refunds/:id/approve', validate(adminRefundDecisionSchema), approveRefund);
router.post('/admin/refunds/:id/reject', validate(adminRefundDecisionSchema), rejectRefund);
router.get('/admin/disputes', validate({ query: adminDisputeListQuery }), listAdminDisputes);
router.patch('/admin/disputes/:id', validate(adminDisputeDecisionSchema), updateDispute);

// Audit trail, settings
router.get('/admin/audit-logs', validate({ query: auditLogQuery }), listAuditLogs);
router.get('/admin/settings', getAdminSettings);
router.put('/admin/settings', validate(settingsUpdateSchema), putAdminSettings);

export default router;
