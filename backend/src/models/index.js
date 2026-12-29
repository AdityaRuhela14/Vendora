import User from './User.js';
import Address from './Address.js';
import Vendor from './Vendor.js';
import Category from './Category.js';
import Product from './Product.js';
import SKU from './SKU.js';
import Cart from './Cart.js';
import Order from './Order.js';
import OrderItem from './OrderItem.js';
import InventoryReservation from './InventoryReservation.js';
import Payment from './Payment.js';
import WebhookEvent from './WebhookEvent.js';
import Coupon from './Coupon.js';
import CouponRedemption from './CouponRedemption.js';
import Review from './Review.js';
import Notification from './Notification.js';
import AuditLog from './AuditLog.js';
import OutboxEvent from './OutboxEvent.js';
import Refund from './Refund.js';
import Dispute from './Dispute.js';
import Setting from './Setting.js';

/** Registry of every model — used for index synchronisation and test setup. */
export const models = {
  User,
  Address,
  Vendor,
  Category,
  Product,
  SKU,
  Cart,
  Order,
  OrderItem,
  InventoryReservation,
  Payment,
  WebhookEvent,
  Coupon,
  CouponRedemption,
  Review,
  Notification,
  AuditLog,
  OutboxEvent,
  Refund,
  Dispute,
  Setting,
};

export default models;
