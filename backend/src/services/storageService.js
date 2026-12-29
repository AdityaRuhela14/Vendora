import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import logger from '../config/logger.js';
import { validateImageFiles } from '../middleware/upload.js';

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function cloudinaryConfigured() {
  return env.STORAGE_DRIVER === 'cloudinary' && env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET;
}

if (cloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

/**
 * Validates uploaded image bytes then stores them in Cloudinary (when configured)
 * or in the local uploads directory for development.
 */
export async function storeImages(files, folder = 'products') {
  const valid = validateImageFiles(files);
  const safeFolder = folder.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'misc';

  if (cloudinaryConfigured()) {
    const results = [];
    for (const file of valid) {
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: `vendora/${safeFolder}`, resource_type: 'image', allowed_formats: ['jpg', 'jpeg', 'png', 'webp'] },
          (error, result) => (error ? reject(error) : resolve(result)),
        );
        stream.end(file.buffer);
      });
      results.push({ url: uploaded.secure_url, publicId: uploaded.public_id, alt: '' });
    }
    return results;
  }

  const directory = path.join(env.UPLOAD_DIR, safeFolder);
  await fs.mkdir(directory, { recursive: true });
  const results = [];
  for (const file of valid) {
    const filename = `${crypto.randomUUID()}.${EXTENSIONS[file.detectedType]}`;
    await fs.writeFile(path.join(directory, filename), file.buffer);
    results.push({ url: `/uploads/${safeFolder}/${filename}`, publicId: `local:${safeFolder}/${filename}`, alt: '' });
  }
  return results;
}

export async function deleteStoredImage(image) {
  if (!image?.publicId) return;
  try {
    if (image.publicId.startsWith('local:')) {
      const relative = image.publicId.slice(6).split('/').map((p) => p.replace(/[^a-z0-9_.-]/gi, '')).join(path.sep);
      const full = path.join(env.UPLOAD_DIR, relative);
      if (full.startsWith(env.UPLOAD_DIR)) await fs.unlink(full).catch(() => {});
    } else if (cloudinaryConfigured()) {
      await cloudinary.uploader.destroy(image.publicId);
    }
  } catch (error) {
    logger.warn({ err: error.message }, 'Failed to delete stored image');
  }
}

export function assertStorageReady() {
  if (env.STORAGE_DRIVER === 'cloudinary' && !cloudinaryConfigured()) {
    throw ApiError.badRequest('Cloudinary storage is selected but credentials are incomplete', 'STORAGE_NOT_CONFIGURED');
  }
}
