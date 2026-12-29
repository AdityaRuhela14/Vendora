import Setting from '../models/Setting.js';
import { DEFAULT_SETTINGS } from '../utils/pricing.js';

const EDITABLE_FIELDS = [
  'platformName',
  'supportEmail',
  'announcement',
  'flatShippingFee',
  'freeShippingThreshold',
  'defaultCommissionRate',
  'defaultTaxRate',
  'reservationMinutes',
  'returnWindowDays',
  'maintenanceMode',
];

export async function getSettings() {
  const doc = await Setting.findOneAndUpdate(
    { key: 'platform' },
    { $setOnInsert: { key: 'platform', ...DEFAULT_SETTINGS } },
    { upsert: true, returnDocument: 'after', lean: true },
  );
  return { ...DEFAULT_SETTINGS, ...doc, id: String(doc._id), _id: doc._id };
}

export async function updateSettings(patch) {
  const update = {};
  for (const key of EDITABLE_FIELDS) {
    if (patch[key] !== undefined) update[key] = patch[key];
  }
  const doc = await Setting.findOneAndUpdate(
    { key: 'platform' },
    { $set: update, $setOnInsert: { key: 'platform' } },
    { upsert: true, returnDocument: 'after', runValidators: true, lean: true },
  );
  return { ...DEFAULT_SETTINGS, ...doc, id: String(doc._id), _id: doc._id };
}

/** Public subset exposed without authentication. */
export function publicSettings(settings) {
  return {
    platformName: settings.platformName,
    supportEmail: settings.supportEmail,
    announcement: settings.announcement,
    currency: settings.currency,
    flatShippingFee: settings.flatShippingFee,
    freeShippingThreshold: settings.freeShippingThreshold,
    reservationMinutes: settings.reservationMinutes,
    returnWindowDays: settings.returnWindowDays,
    maintenanceMode: settings.maintenanceMode,
  };
}
