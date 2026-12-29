import multer from 'multer';
import ApiError from '../utils/ApiError.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const uploadImages = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 6, fields: 10 },
  fileFilter(_req, file, cb) {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      return cb(ApiError.badRequest('Only JPEG, PNG and WebP images are allowed', 'INVALID_UPLOAD_TYPE'));
    }
    return cb(null, true);
  },
}).array('images', 6);

/** Validates magic numbers — MIME type supplied by the client is never trusted alone. */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function validateImageFiles(files) {
  if (!files?.length) throw ApiError.badRequest('At least one image file is required', 'NO_FILES');
  return files.map((file) => {
    const detected = detectImageType(file.buffer);
    if (!detected) throw ApiError.badRequest(`File "${file.originalname}" is not a valid JPEG, PNG or WebP image`, 'INVALID_UPLOAD_CONTENT');
    if (file.size > MAX_IMAGE_BYTES) throw ApiError.badRequest('Each image must be 5 MB or smaller', 'UPLOAD_TOO_LARGE');
    return { ...file, detectedType: detected };
  });
}
