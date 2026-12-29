import { z } from 'zod';
import { addressBody, email, idParams, nonEmpty, objectIdArray, phone, pagination, booleanQuery, partialStrict } from './common.js';

const vendorAddress = addressBody.omit({ label: true, isDefault: true });

export const vendorApplicationSchema = {
  body: z
    .object({
      businessName: z.string().trim().min(2, 'Business name is required').max(120),
      description: z.string().trim().min(20, 'Tell customers about your business in at least 20 characters').max(3000),
      email,
      phone,
      address: vendorAddress,
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[0-9A-Z]{15}$/, 'GSTIN must be 15 alphanumeric characters')
        .or(z.literal(''))
        .optional()
        .default(''),
      categories: objectIdArray(8).optional().default([]),
    })
    .strict(),
};

export const vendorProfileUpdateSchema = {
  body: z
    .object({
      businessName: z.string().trim().min(2).max(120).optional(),
      description: z.string().trim().min(20).max(3000).optional(),
      phone: phone.optional(),
      email: email.optional(),
      logoUrl: z.string().max(500).optional(),
      bannerUrl: z.string().max(500).optional(),
      address: partialStrict(vendorAddress).optional(),
      categories: objectIdArray(8).optional(),
    })
    .strict(),
};

export const vendorListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(100).default(24),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  sort: z.enum(['rating', 'newest', 'name']).optional().default('rating'),
});

export const vendorPublicQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'rating', 'popular']).optional().default('newest'),
  inStock: booleanQuery.optional(),
});

export const vendorIdSchema = { params: z.object({ id: idParams.shape.id }) };

export const inventoryQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  lowStock: booleanQuery.optional(),
  search: z.string().trim().max(100).optional(),
});

export const vendorProductListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  moderationStatus: z.enum(['pending', 'approved', 'flagged', 'removed']).optional(),
  search: z.string().trim().max(100).optional(),
});

export { idParams };
