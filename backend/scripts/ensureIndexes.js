/**
 * Builds every declared MongoDB index. Run during deploys (autoIndex is disabled in production).
 * Usage: npm run indexes
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { closeRedis } from '../src/config/redis.js';

// Import every model so its schema (and indexes) is registered before syncIndexes runs.
import '../src/models/User.js';
import '../src/models/Address.js';
import '../src/models/Vendor.js';
import '../src/models/Category.js';
import '../src/models/Product.js';
import '../src/models/SKU.js';
import '../src/models/Cart.js';
import '../src/models/Order.js';
import '../src/models/OrderItem.js';
import '../src/models/InventoryReservation.js';
import '../src/models/Payment.js';
import '../src/models/WebhookEvent.js';
import '../src/models/Coupon.js';
import '../src/models/CouponRedemption.js';
import '../src/models/Review.js';
import '../src/models/Notification.js';
import '../src/models/AuditLog.js';
import '../src/models/OutboxEvent.js';
import '../src/models/Refund.js';
import '../src/models/Dispute.js';
import '../src/models/Setting.js';

async function main() {
  await connectDB();
  console.log(`Synchronising indexes on "${mongoose.connection.name}" ...`);
  const models = Object.values(mongoose.models);
  let total = 0;
  for (const model of models) {
    try {
      const dropped = await model.syncIndexes();
      const indexes = await model.collection.indexes();
      total += indexes.length;
      console.log(`  ${model.modelName.padEnd(22)} ${String(indexes.length).padStart(2)} indexes${dropped?.length ? ` (dropped stale: ${dropped.join(', ')})` : ''}`);
    } catch (error) {
      console.error(`  ${model.modelName}: failed — ${error.message}`);
      process.exitCode = 1;
    }
  }
  console.log(`Done. ${total} indexes across ${models.length} collections.`);
}

main()
  .catch((error) => {
    console.error('Index build failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRedis().catch(() => {});
    await disconnectDB().catch(() => {});
  });
