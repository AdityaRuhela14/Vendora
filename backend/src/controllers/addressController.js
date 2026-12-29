import Address from '../models/Address.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { recordAudit } from '../services/auditService.js';

export const listAddresses = asyncHandler(async (req, res) => {
  const addresses = await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 }).lean();
  res.json({ success: true, data: { addresses: addresses.map((a) => ({ ...a, id: String(a._id) })) } });
});

export const createAddress = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  const existingCount = await Address.countDocuments({ user: req.user._id });
  const makeDefault = body.isDefault || existingCount === 0;
  if (makeDefault) await Address.updateMany({ user: req.user._id }, { $set: { isDefault: false } });
  const address = await Address.create({ ...body, isDefault: makeDefault, user: req.user._id });
  await recordAudit({ req, action: 'address.created', entityType: 'Address', entityId: address._id });
  res.status(201).json({ success: true, data: { address: address.toJSON() } });
});

export const updateAddress = asyncHandler(async (req, res) => {
  const address = await Address.findOne({ _id: req.valid.params.id, user: req.user._id });
  if (!address) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  const body = req.valid.body;
  if (body.isDefault === true) await Address.updateMany({ user: req.user._id, _id: { $ne: address._id } }, { $set: { isDefault: false } });
  for (const key of ['label', 'fullName', 'phone', 'line1', 'line2', 'city', 'state', 'postalCode', 'country', 'isDefault']) {
    if (body[key] !== undefined) address[key] = body[key];
  }
  if (body.isDefault === false && address.isDefault) {
    // Keep at least one default address if others exist.
    const another = await Address.findOne({ user: req.user._id, _id: { $ne: address._id } }).sort({ createdAt: -1 });
    if (another) {
      address.isDefault = false;
      another.isDefault = true;
      await another.save();
    } else {
      address.isDefault = true;
    }
  }
  await address.save();
  await recordAudit({ req, action: 'address.updated', entityType: 'Address', entityId: address._id });
  res.json({ success: true, data: { address: address.toJSON() } });
});

export const deleteAddress = asyncHandler(async (req, res) => {
  const address = await Address.findOneAndDelete({ _id: req.valid.params.id, user: req.user._id });
  if (!address) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  if (address.isDefault) {
    const next = await Address.findOne({ user: req.user._id }).sort({ createdAt: -1 });
    if (next) {
      next.isDefault = true;
      await next.save();
    }
  }
  await recordAudit({ req, action: 'address.deleted', entityType: 'Address', entityId: address._id });
  res.json({ success: true, data: { deleted: true } });
});

export const setDefaultAddress = asyncHandler(async (req, res) => {
  const address = await Address.findOne({ _id: req.valid.params.id, user: req.user._id });
  if (!address) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
  await Address.updateMany({ user: req.user._id }, { $set: { isDefault: false } });
  address.isDefault = true;
  await address.save();
  res.json({ success: true, data: { address: address.toJSON() } });
});
