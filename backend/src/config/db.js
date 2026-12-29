import mongoose from 'mongoose';
import env from './env.js';
import logger from './logger.js';

mongoose.set('strictQuery', true);
// Serialise the `id` string virtual alongside `_id` in every JSON API response.
mongoose.set('toJSON', { virtuals: true });
mongoose.set('toObject', { virtuals: true });

export async function connectDB(uri = env.MONGODB_URI) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  mongoose.set('autoIndex', !env.isProd);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: env.isTest ? 20 : 50,
  });
  logger.info({ database: mongoose.connection.name }, 'MongoDB connected');
  return mongoose.connection;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function mongoHealth() {
  if (mongoose.connection.readyState !== 1) return { ok: false, state: mongoose.connection.readyState };
  try {
    const started = Date.now();
    await mongoose.connection.db.admin().ping();
    return { ok: true, latencyMs: Date.now() - started, database: mongoose.connection.name };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export default mongoose;
