import { Router } from 'express';
import mongoose from 'mongoose';
import env from '../config/env.js';
import { mongoHealth } from '../config/db.js';
import { redisHealth } from '../config/redis.js';
import { getPaymentProvider } from '../services/payments/provider.js';

const router = Router();

/** Liveness + dependency health. Returns 503 when MongoDB is unavailable. */
router.get('/', async (_req, res) => {
  const [mongo, redis] = await Promise.all([mongoHealth(), redisHealth()]);
  const provider = getPaymentProvider();
  const healthy = mongo.ok;
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? (redis.ok ? 'ok' : 'degraded') : 'unhealthy',
      service: 'vendora-api',
      version: '1.0.0',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: {
        mongodb: mongo,
        redis,
        payments: { configured: provider.isConfigured(), provider: provider.name, mock: Boolean(provider.isMock) },
        storage: { driver: env.STORAGE_DRIVER },
        queues: { enabled: !(env.isTest && process.env.ENABLE_QUEUES_IN_TEST !== 'true') },
        mongooseState: mongoose.connection.readyState,
      },
    },
  });
});

export default router;
