import { z } from 'zod';
import { email, idParams, objectId, pagination, booleanQuery, partialStrict } from './common.js';

export const vendorRejectSchema = {
  params: idParams,
  body: z.object({ reason: z.string().trim().min(5, 'Provide a rejection reason').max(500) }).strict(),
};

export const vendorSuspendSchema = {
  params: idParams,
  body: z.object({ reason: z.string().trim().min(5, 'Provide a suspension reason').max(500) }).strict(),
};

export const vendorReinstateSchema = {
  params: idParams,
  body: z.object({ note: z.string().trim().max(500).optional().default('') }).strict(),
};

export const adminVendorListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const adminProductListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  moderationStatus: z.enum(['pending', 'approved', 'flagged', 'removed']).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const moderateProductSchema = {
  params: idParams,
  body: z
    .object({
      moderationStatus: z.enum(['approved', 'flagged', 'removed']),
      note: z.string().trim().max(500).optional().default(''),
    })
    .strict(),
};

export const adminUserListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.enum(['customer', 'vendor', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const adminUserStatusSchema = {
  params: idParams,
  body: z
    .object({
      status: z.enum(['active', 'suspended']),
      reason: z.string().trim().max(500).optional().default(''),
    })
    .strict(),
};

export const moderateReviewSchema = {
  params: idParams,
  body: z
    .object({
      status: z.enum(['approved', 'rejected']),
      note: z.string().trim().max(500).optional().default(''),
    })
    .strict(),
};

export const adminReviewListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

const couponBase = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,32}$/, 'Code must be 3–32 characters (A–Z, 0–9, _ or -)')
      .transform((v) => v.toUpperCase()),
    description: z.string().trim().max(300).optional().default(''),
    type: z.enum(['percent', 'fixed']),
    value: z.coerce.number().int().min(1).max(1000000000),
    maxDiscount: z.coerce.number().int().min(0).max(1000000000).nullable().optional().default(null),
    minOrderAmount: z.coerce.number().int().min(0).max(1000000000).optional().default(0),
    scope: z.enum(['all', 'vendor', 'category']).optional().default('all'),
    vendorIds: z.array(objectId).max(50).optional().default([]),
    categoryIds: z.array(objectId).max(50).optional().default([]),
    usageLimit: z.coerce.number().int().min(1).max(1000000).nullable().optional().default(null),
    perUserLimit: z.coerce.number().int().min(1).max(100).optional().default(1),
    startsAt: z.coerce.date().optional(),
    expiresAt: z.coerce.date(),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const couponBody = couponBase.superRefine((data, ctx) => {
    if (data.type === 'percent' && data.value > 90) {
      ctx.addIssue({ path: ['value'], code: 'custom', message: 'Percent coupons cannot exceed 90%' });
    }
    if (data.scope === 'vendor' && data.vendorIds.length === 0) {
      ctx.addIssue({ path: ['vendorIds'], code: 'custom', message: 'Select at least one vendor' });
    }
    if (data.scope === 'category' && data.categoryIds.length === 0) {
      ctx.addIssue({ path: ['categoryIds'], code: 'custom', message: 'Select at least one category' });
    }
  });

export const couponCreateSchema = { body: couponBody };
export const couponUpdateSchema = { params: idParams, body: partialStrict(couponBody) };

export const adminCouponListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  isActive: booleanQuery.optional(),
  search: z.string().trim().max(60).optional(),
});

export const adminRefundListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['requested', 'processing', 'processed', 'rejected', 'failed']).optional(),
});

export const adminDisputeListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['open', 'under_review', 'resolved', 'rejected']).optional(),
});

export const auditLogQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  actor: objectId.optional(),
});

export const settingsUpdateSchema = {
  body: z
    .object({
      platformName: z.string().trim().min(2).max(80).optional(),
      supportEmail: email.optional(),
      announcement: z.string().trim().max(300).optional(),
      flatShippingFee: z.coerce.number().int().min(0).max(10000000).optional(),
      freeShippingThreshold: z.coerce.number().int().min(0).max(100000000).optional(),
      defaultCommissionRate: z.coerce.number().min(0).max(50).optional(),
      defaultTaxRate: z.coerce.number().min(0).max(50).optional(),
      reservationMinutes: z.coerce.number().int().min(3).max(120).optional(),
      returnWindowDays: z.coerce.number().int().min(0).max(60).optional(),
      maintenanceMode: z.boolean().optional(),
    })
    .strict(),
};

export const notificationListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: booleanQuery.optional(),
});

export const analyticsQuery = z.object({
  days: z.coerce.number().int().min(7).max(180).default(30),
});
