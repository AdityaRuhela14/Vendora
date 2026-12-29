import multer from 'multer';
import mongoose from 'mongoose';
import ApiError from '../utils/ApiError.js';
import env from '../config/env.js';
import logger from '../config/logger.js';

export function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'Unexpected server error';
  let details = err.details || null;

  if (err instanceof multer.MulterError) {
    status = 400;
    code = 'UPLOAD_ERROR';
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 5 MB or smaller' : err.message;
  } else if (err.name === 'ZodError') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = err.issues?.map((i) => ({ path: i.path.join('.'), message: i.message })) || null;
  } else if (err.name === 'ValidationError' && err instanceof mongoose.Error) {
    status = 400;
    code = 'VALIDATION_ERROR';
    details = Object.values(err.errors || {}).map((e) => ({ path: e.path, message: e.message }));
    message = details[0]?.message || 'Validation failed';
  } else if (err.name === 'CastError') {
    status = 400;
    code = 'INVALID_IDENTIFIER';
    message = `Invalid ${err.path || 'identifier'}`;
  } else if (err.code === 11000) {
    status = 409;
    code = 'DUPLICATE_RESOURCE';
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    message = fields.length ? `A record with this ${fields.join(', ')} already exists` : 'Duplicate resource';
  } else if (err.name === 'MongoServerError' && /Transaction|WriteConflict|TransientTransactionError/i.test(err.message || '')) {
    status = 409;
    code = 'CONCURRENT_MODIFICATION';
    message = 'The request conflicted with another update. Please retry.';
  }

  if (status >= 500) {
    logger.error({ err, reqId: req.id, path: req.originalUrl, method: req.method }, 'Unhandled request error');
    if (env.isProd) message = 'Unexpected server error';
  }

  res.status(status).json({
    success: false,
    error: { code, message, ...(details ? { details } : {}), ...(env.isDev && status >= 500 ? { stack: err.stack } : {}) },
    requestId: req.id,
  });
}
