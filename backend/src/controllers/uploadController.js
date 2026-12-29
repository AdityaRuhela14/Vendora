import asyncHandler from '../utils/asyncHandler.js';
import ApiError from '../utils/ApiError.js';
import { storeImages, assertStorageReady } from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';

const ALLOWED_FOLDERS = new Set(['products', 'categories', 'vendors', 'avatars']);

export const uploadImageFiles = asyncHandler(async (req, res) => {
  assertStorageReady();
  if (!req.files?.length) throw ApiError.badRequest('At least one image file is required', 'NO_FILES');
  let folder = String(req.body?.folder || 'products').toLowerCase();
  if (!ALLOWED_FOLDERS.has(folder)) folder = 'products';
  // Vendors may only upload product media; customers only avatars; admins choose any allowed folder.
  if (req.user.role === 'vendor') folder = 'products';
  if (req.user.role === 'customer') folder = 'avatars';
  const images = await storeImages(req.files, folder);
  await recordAudit({ req, action: 'upload.images', entityType: 'Upload', entityId: folder, metadata: { count: images.length, provider: images[0]?.publicId?.startsWith('local:') ? 'local' : 'cloudinary' } });
  res.status(201).json({ success: true, data: { images } });
});
