import { Router } from 'express';
import express from 'express';
import { razorpayWebhook } from '../controllers/webhookController.js';

const router = Router();

// Raw body is required for HMAC verification; this router is mounted before express.json().
router.post('/razorpay', express.raw({ type: '*/*', limit: '1mb' }), razorpayWebhook);

export default router;
