import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import env from './config/env.js';
import logger from './config/logger.js';
import ApiError from './utils/ApiError.js';
import requestContext from './middleware/requestContext.js';
import csrfProtection from './middleware/csrf.js';
import { notFoundHandler, errorHandler } from './middleware/error.js';
import routes from './routes/index.js';
import healthRoutes from './routes/healthRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';
import swaggerSpec from './config/swagger.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY);

  app.use(requestContext);

  if (!env.isTest) {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.id,
        autoLogging: {
          ignore: (req) => req.url === '/api/v1/health' || req.url === '/health',
        },
        customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      }),
    );
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  const corsOptions = {
    origin(origin, callback) {
      // Same-origin / server-to-server / curl requests have no Origin header.
      if (!origin) return callback(null, true);
      if (env.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new ApiError(403, 'Origin is not allowed by CORS policy', { code: 'CORS_ORIGIN_DENIED' }));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy'],
    maxAge: 600,
  };
  app.use(cors(corsOptions));
  app.options(/.*/, cors(corsOptions));

  // Webhooks are mounted BEFORE JSON parsing and CSRF: they need the exact raw body
  // for HMAC verification and authenticate via signature, not via cookies.
  app.use('/api/v1/webhooks', webhookRoutes);

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  // Locally stored uploads (development / when Cloudinary is not configured).
  app.use(
    '/uploads',
    express.static(path.resolve(env.UPLOAD_DIR), {
      index: false,
      dotfiles: 'deny',
      fallthrough: true,
      maxAge: '7d',
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );

  // CSRF protection for all state-changing API requests authenticated by cookies.
  app.use('/api/v1', csrfProtection);

  // API documentation (Swagger UI). Uses inline scripts, so it gets a docs-specific CSP.
  app.get('/api/docs.json', (_req, res) => res.json(swaggerSpec));
  app.use(
    '/api/docs',
    (_req, res, next) => {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'",
      );
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      customSiteTitle: 'Vendora API Docs',
      swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, tryItOutEnabled: true },
    }),
  );

  app.use('/health', healthRoutes);
  app.use('/api/v1', routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp();
