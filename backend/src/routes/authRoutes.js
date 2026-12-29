import { Router } from 'express';
import validate from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { registerSchema, loginSchema, updateProfileSchema, changePasswordSchema } from '../validators/auth.js';
import { register, login, logout, me, updateProfile, changePassword } from '../controllers/authController.js';
import { listAddresses, createAddress, updateAddress, deleteAddress, setDefaultAddress } from '../controllers/addressController.js';
import { createAddressSchema, updateAddressSchema, addressIdSchema } from '../validators/address.js';

const router = Router();

router.post('/auth/register', authLimiter, validate(registerSchema), register);
router.post('/auth/login', authLimiter, validate(loginSchema), login);
router.post('/auth/logout', logout);
router.get('/auth/me', authenticate, me);
router.patch('/auth/me', authenticate, validate(updateProfileSchema), updateProfile);
router.post('/auth/change-password', authenticate, validate(changePasswordSchema), changePassword);

// Customer address book (scoped to the authenticated account in every handler).
router.get('/addresses', authenticate, listAddresses);
router.post('/addresses', authenticate, validate(createAddressSchema), createAddress);
router.patch('/addresses/:id', authenticate, validate(updateAddressSchema), updateAddress);
router.delete('/addresses/:id', authenticate, validate(addressIdSchema), deleteAddress);
router.patch('/addresses/:id/default', authenticate, validate(addressIdSchema), setDefaultAddress);

export default router;
