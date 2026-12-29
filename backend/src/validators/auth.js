import { z } from 'zod';
import { email, phone, nonEmpty } from './common.js';

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .regex(/[A-Za-z]/, 'Password must include a letter')
  .regex(/[0-9]/, 'Password must include a number');

export const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
      email,
      password,
    })
    .strict(),
};

export const loginSchema = {
  body: z.object({ email, password: z.string().min(1, 'Password is required').max(128) }).strict(),
};

export const updateProfileSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      phone: z.union([phone, z.literal('')]).optional(),
      avatarUrl: z.union([z.string().url().max(500), z.literal('')]).optional(),
    })
    .strict(),
};

export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: password,
    })
    .strict(),
};

export const forgotPasswordSchema = {
  body: z.object({ email }).strict(),
};
