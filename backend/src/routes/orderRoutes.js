import { Router } from 'express';
import validate from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { checkoutLimiter, paymentLimiter } from '../middleware/rateLimit.js';
import { idParams } from '../validators/common.js';
import {
  cartAddSchema,
  cartUpdateSchema,
  cartItemParams,
  cartPreviewSchema,
  checkoutSchema,
  verifyPaymentSchema,
  simulatePaymentSchema,
  orderListQuery,
  refundRequestSchema,
  disputeCreateSchema,
} from '../validators/orders.js';
import { notificationListQuery } from '../validators/admin.js';
import {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
  previewCart,
} from '../controllers/cartController.js';
import {
  checkout,
  verifyPayment,
  simulateTestPayment,
  listMyOrders,
  getMyOrder,
  cancelMyPendingOrder,
  getPaymentSession,
  requestRefund,
  listMyRefunds,
  openDispute,
  listMyDisputes,
  downloadInvoice,
} from '../controllers/orderController.js';
import { reviewCreateSchema } from '../validators/catalog.js';
import { createReview, listMyReviews } from '../controllers/reviewController.js';
import { listNotifications, markNotificationRead, markAllNotificationsRead } from '../controllers/notificationController.js';

const router = Router();
const customerOnly = [authenticate, requireRole('customer')];

// --- Cart (customer) ---
router.get('/cart', ...customerOnly, getCart);
router.post('/cart/items', ...customerOnly, validate(cartAddSchema), addToCart);
router.patch('/cart/items/:skuId', ...customerOnly, validate(cartUpdateSchema), updateCartItem);
router.delete('/cart/items/:skuId', ...customerOnly, validate(cartItemParams), removeCartItem);
router.delete('/cart', ...customerOnly, clearCart);
router.post('/cart/preview', ...customerOnly, validate(cartPreviewSchema), previewCart);

// --- Checkout and payments (customer) ---
router.post('/checkout', ...customerOnly, checkoutLimiter, validate(checkoutSchema), checkout);
router.post('/payments/verify', ...customerOnly, paymentLimiter, validate(verifyPaymentSchema), verifyPayment);
// Test-only simulator; returns 404 unless the non-production mock driver is active.
router.post('/payments/test-simulate', ...customerOnly, validate(simulatePaymentSchema), simulateTestPayment);

// --- Customer orders ---
router.get('/orders', ...customerOnly, validate({ query: orderListQuery }), listMyOrders);
router.get('/orders/:id', ...customerOnly, validate({ params: idParams }), getMyOrder);
router.get('/orders/:id/payment-session', ...customerOnly, paymentLimiter, validate({ params: idParams }), getPaymentSession);
router.post('/orders/:id/cancel', ...customerOnly, validate({ params: idParams }), cancelMyPendingOrder);
router.get('/orders/:id/invoice', authenticate, validate({ params: idParams }), downloadInvoice);

// --- Refunds and disputes ---
router.post('/refunds', ...customerOnly, validate(refundRequestSchema), requestRefund);
router.get('/refunds', ...customerOnly, listMyRefunds);
router.post('/disputes', ...customerOnly, validate(disputeCreateSchema), openDispute);
router.get('/disputes', ...customerOnly, listMyDisputes);

// --- Reviews ---
router.post('/reviews', ...customerOnly, validate(reviewCreateSchema), createReview);
router.get('/reviews/mine', ...customerOnly, listMyReviews);

// --- Notifications (any authenticated account) ---
router.get('/notifications', authenticate, validate({ query: notificationListQuery }), listNotifications);
router.patch('/notifications/:id/read', authenticate, validate({ params: idParams }), markNotificationRead);
router.post('/notifications/read-all', authenticate, markAllNotificationsRead);

export default router;
