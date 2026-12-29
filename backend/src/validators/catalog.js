import { z } from 'zod';
import { booleanQuery, idParams, nonEmpty, objectId, pagination, partialStrict } from './common.js';

const productImage = z
  .object({
    url: nonEmpty('Image URL', 500),
    publicId: z.string().max(300).optional().default(''),
    alt: z.string().max(160).optional().default(''),
  })
  .strict();

export const skuBody = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/, 'SKU code must be 3–32 characters (letters, numbers, - or _)')
      .optional(),
    title: z.string().trim().min(1, 'SKU title is required').max(120),
    attributes: z.record(z.string().max(30), z.string().max(80)).optional().default({}),
    price: z.coerce.number().int().min(100, 'Price must be at least ₹1').max(1000000000),
    compareAtPrice: z.coerce.number().int().min(0).max(1000000000).optional().default(0),
    stock: z.coerce.number().int().min(0).max(1000000).optional().default(0),
    lowStockThreshold: z.coerce.number().int().min(0).max(10000).optional().default(5),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const productCreateSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Product name is required').max(160),
      category: objectId,
      description: z.string().trim().min(20, 'Description must be at least 20 characters').max(5000),
      brand: z.string().trim().max(80).optional().default(''),
      tags: z.array(z.string().trim().toLowerCase().max(30)).max(15).optional().default([]),
      images: z.array(productImage).max(6).optional().default([]),
      status: z.enum(['draft', 'published']).optional().default('draft'),
      skus: z.array(skuBody).min(1, 'Add at least one SKU').max(30),
    })
    .strict(),
};

export const productUpdateSchema = {
  params: idParams,
  body: z
    .object({
      name: z.string().trim().min(2).max(160).optional(),
      category: objectId.optional(),
      description: z.string().trim().min(20).max(5000).optional(),
      brand: z.string().trim().max(80).optional(),
      tags: z.array(z.string().trim().toLowerCase().max(30)).max(15).optional(),
      images: z.array(productImage).max(6).optional(),
      status: z.enum(['draft', 'published', 'archived']).optional(),
    })
    .strict(),
};

export const skuCreateSchema = {
  params: idParams,
  body: skuBody,
};

export const skuUpdateSchema = {
  params: z.object({ id: objectId, skuId: objectId }),
  body: partialStrict(skuBody),
};

export const skuParams = { params: z.object({ id: objectId, skuId: objectId }) };

export const productListQuery = z.object({
  ...pagination,
  limit: z.coerce.number().int().min(1).max(48).default(12),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  vendor: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  inStock: booleanQuery.optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'rating', 'popular', 'relevance']).optional().default('newest'),
});

export const slugParams = { params: z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,100}$/) }) };

export const categoryBody = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(1000).optional().default(''),
    imageUrl: z.string().max(500).optional().default(''),
    parent: objectId.nullable().optional().default(null),
    isActive: z.boolean().optional().default(true),
    sortOrder: z.coerce.number().int().min(0).max(9999).optional().default(0),
  })
  .strict();

export const categoryCreateSchema = { body: categoryBody };
export const categoryUpdateSchema = { params: idParams, body: partialStrict(categoryBody) };

export const reviewCreateSchema = {
  body: z
    .object({
      orderItemId: objectId,
      rating: z.coerce.number().int().min(1).max(5),
      title: z.string().trim().min(3).max(120),
      comment: z.string().trim().min(10, 'Review must be at least 10 characters').max(2000),
    })
    .strict(),
};

export const productReviewsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
