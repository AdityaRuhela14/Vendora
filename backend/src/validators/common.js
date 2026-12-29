import { z } from 'zod';

export const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid identifier');
export const idParams = z.object({ id: objectId });

export const booleanQuery = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
};

export const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(160);
export const phone = z
  .string()
  .trim()
  .regex(/^[+]?[0-9][0-9\s\-()]{6,19}$/, 'Enter a valid phone number');
export const nonEmpty = (label, max = 500) => z.string().trim().min(1, `${label} is required`).max(max);
export const optionalText = (max = 500) => z.string().trim().max(max).optional();

export const addressBody = z
  .object({
    label: z.string().trim().max(30).optional().default('Home'),
    fullName: nonEmpty('Full name', 100),
    phone,
    line1: nonEmpty('Address line 1', 200),
    line2: z.string().trim().max(200).optional().default(''),
    city: nonEmpty('City', 80),
    state: nonEmpty('State', 80),
    postalCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9 -]{3,12}$/, 'Enter a valid postal code'),
    country: z.string().trim().max(60).optional().default('India'),
    isDefault: z.boolean().optional().default(false),
  })
  .strict();

export const objectIdArray = (max = 50) => z.array(objectId).max(max);

/**
 * Strict PATCH variant of an object schema. Zod's own `.partial()` keeps `.default()`
 * values, which would silently reset omitted fields to their defaults on every PATCH
 * (e.g. changing a SKU price would wipe its stock). Unwrapping defaults first means
 * omitted keys stay `undefined` and existing values are preserved.
 */
export function partialStrict(schema) {
  const shape = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    shape[key] = field instanceof z.ZodDefault ? field.unwrap().optional() : field.optional();
  }
  return z.object(shape).strict();
}
