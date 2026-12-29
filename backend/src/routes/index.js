import { Router } from 'express';
import { apiLimiter } from '../middleware/rateLimit.js';
import healthRoutes from './healthRoutes.js';
import authRoutes from './authRoutes.js';
import catalogRoutes from './catalogRoutes.js';
import vendorRoutes from './vendorRoutes.js';
import orderRoutes from './orderRoutes.js';
import adminRoutes from './adminRoutes.js';
import { uploadImageFiles } from '../controllers/uploadController.js';
import { uploadImages } from '../middleware/upload.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use('/health', healthRoutes);

// Global API limiter (generous for browsing; auth/checkout/payment routes have tighter limits).
router.use(apiLimiter);

// Authenticated image upload (vendors: products; customers: avatars; admins: any allowed folder).
router.post('/uploads', authenticate, uploadImages, uploadImageFiles);

router.use(authRoutes);
router.use(catalogRoutes);
router.use(vendorRoutes);
router.use(orderRoutes);
router.use(adminRoutes);

export default router;
