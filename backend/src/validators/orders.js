import { z } from 'zod';
import { idParams, nonEmpty, objectId, pagination } from './common.js';

export const cartAddSchema = {
  body: z.object({ skuId: objectId, quantity: z.coerce.number().int().min(1).max(10).default(1) }).strict(),
};

export const cartItemParams = { params: z.object({ skuId: objectId }) };

export const cartUpdateSchema = {
  params: z.object({ skuId: objectId }),
  body: z.object({ quantity: z.coerce.number().int().min(1).max(10) }).strict(),
};

export const checkoutSchema = {
  body: z
    .object({
      addressId: objectId,
      couponCode: z.string().trim().max(32).optional().default(''),
    })
    .strict(),
};

export const verifyPaymentSchema = {
  body: z
    .object({
      razorpay_order_id: nonEmpty('Razorpay order id', 120),
      razorpay_payment_id: nonEmpty('Razorpay payment id', 120),
      razorpay_signature: nonEmpty('Razorpay signature', 200),
    })
    .strict(),
};

export const cartPreviewSchema = {
  body: z.object({ couponCode: z.string().trim().max(32).optional().default('') }).strict(),
};

export const simulatePaymentSchema = {
  body: z
    .object({
      providerOrderId: z.string().trim().min(4).max(120),
      outcome: z.enum(['captured', 'failed', 'underpaid']).optional().default('captured'),
    })
    .strict(),
};

export const retryCheckoutSchema = {
  body: z.object({}).strict().optional().default({}),
};

export const orderListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z
    .enum(['pending_payment', 'placed', 'processing', 'partially_shipped', 'shipped', 'delivered', 'partially_refunded', 'refunded', 'cancelled', 'expired'])
    .optional(),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'partially_refunded', 'refunded', 'expired', 'cancelled']).optional(),
});

export const vendorOrderListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z.enum(['pending_payment', 'placed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']).optional(),
});

export const fulfilmentSchema = {
  params: z.object({ orderId: objectId, groupId: objectId }),
  body: z
    .object({
      status: z.enum(['processing', 'shipped', 'delivered']),
      carrier: z.string().trim().max(80).optional().default(''),
      trackingNumber: z.string().trim().max(120).optional().default(''),
      trackingUrl: z.string().trim().max(500).optional().default(''),
      note: z.string().trim().max(500).optional().default(''),
    })
    .strict(),
};

export const refundRequestSchema = {
  body: z
    .object({
      orderId: objectId,
      groupId: objectId,
      reasonCategory: z.enum(['cancel', 'damaged', 'wrong_item', 'not_received', 'other']),
      reason: z.string().trim().min(10, 'Please describe the issue in at least 10 characters').max(1000),
    })
    .strict(),
};

export const disputeCreateSchema = {
  body: z
    .object({
      orderId: objectId,
      groupId: objectId,
      subject: z.string().trim().min(5).max(160),
      description: z.string().trim().min(20, 'Please provide at least 20 characters').max(3000),
    })
    .strict(),
};

export const adminRefundDecisionSchema = {
  params: idParams,
  body: z.object({ note: z.string().trim().max(1000).optional().default('') }).strict(),
};

export const adminDisputeDecisionSchema = {
  params: idParams,
  body: z
    .object({
      status: z.enum(['under_review', 'resolved', 'rejected']),
      resolutionNote: z.string().trim().max(1500).optional().default(''),
    })
    .strict(),
};

export const adminOrderListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(50).default(15),
  status: z.string().max(40).optional(),
  paymentStatus: z.string().max(40).optional(),
  search: z.string().trim().max(100).optional(),
});

export { idParams };
