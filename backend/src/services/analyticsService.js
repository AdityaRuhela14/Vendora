import mongoose from 'mongoose';
import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import SKU from '../models/SKU.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import Refund from '../models/Refund.js';
import Dispute from '../models/Dispute.js';
import Review from '../models/Review.js';

const ACTIVE_GROUP_STATUSES = ['placed', 'processing', 'shipped', 'delivered'];
const ACTIVE_ITEM_STATUSES = ['placed', 'processing', 'shipped', 'delivered'];

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dateKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function fillDaily(rows, days) {
  const now = new Date();
  const start = new Date(startOfUtcDay(now).getTime() - (days - 1) * 86400000);
  const byDate = new Map(rows.map((r) => [r._id, r]));
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const key = dateKey(new Date(start.getTime() + i * 86400000));
    const row = byDate.get(key);
    out.push({ date: key, revenue: row?.revenue || 0, orders: row?.orders || 0 });
  }
  return { start, daily: out };
}

export async function vendorAnalytics(vendorId, days = 30) {
  const vendorOid = new mongoose.Types.ObjectId(String(vendorId));
  const { start, daily } = fillDaily([], days);

  const [groupRows, itemRows, lowStockCount, lowStockSkus, recentDocs] = await Promise.all([
    Order.aggregate([
      { $match: { 'groups.vendor': vendorOid, paidAt: { $ne: null }, paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] } } },
      { $unwind: '$groups' },
      { $match: { 'groups.vendor': vendorOid } },
      {
        $facet: {
          active: [
            { $match: { 'groups.status': { $in: ACTIVE_GROUP_STATUSES } } },
            {
              $group: {
                _id: null,
                netRevenue: { $sum: '$groups.total' },
                commission: { $sum: '$groups.commissionTotal' },
                payout: { $sum: '$groups.vendorPayout' },
                orders: { $addToSet: '$_id' },
              },
            },
          ],
          refunded: [{ $match: { 'groups.status': 'refunded' } }, { $group: { _id: null, amount: { $sum: '$groups.total' } } }],
          daily: [
            { $match: { 'groups.status': { $in: ACTIVE_GROUP_STATUSES }, paidAt: { $gte: start } } },
            { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt' } }, revenue: { $sum: '$groups.total' }, orders: { $addToSet: '$_id' } } },
            { $project: { _id: 1, revenue: 1, orders: { $size: '$orders' } } },
          ],
          byStatus: [{ $group: { _id: '$groups.status', count: { $sum: 1 } } }],
          pending: [{ $match: { 'groups.status': { $in: ['placed', 'processing'] }, status: { $ne: 'pending_payment' } } }, { $count: 'count' }],
        },
      },
    ]),
    OrderItem.aggregate([
      { $match: { vendor: vendorOid, status: { $in: ACTIVE_ITEM_STATUSES } } },
      { $lookup: { from: 'orders', localField: 'order', foreignField: '_id', as: 'order' } },
      { $unwind: '$order' },
      { $match: { 'order.paidAt': { $ne: null }, 'order.paymentStatus': { $in: ['paid', 'partially_refunded'] } } },
      {
        $facet: {
          totals: [{ $group: { _id: null, units: { $sum: '$quantity' } } }],
          topProducts: [
            { $group: { _id: '$product', name: { $first: '$productName' }, units: { $sum: '$quantity' }, revenue: { $sum: '$lineTotal' } } },
            { $sort: { revenue: -1 } },
            { $limit: 6 },
          ],
        },
      },
    ]),
    SKU.countDocuments({ vendor: vendorOid, isActive: true, $expr: { $lte: [{ $subtract: ['$stock', '$reserved'] }, '$lowStockThreshold'] } }),
    SKU.find({ vendor: vendorOid, isActive: true, $expr: { $lte: [{ $subtract: ['$stock', '$reserved'] }, '$lowStockThreshold'] } })
      .sort({ stock: 1 })
      .limit(8)
      .lean(),
    Order.find({ 'groups.vendor': vendorOid, status: { $ne: 'pending_payment' } }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);

  const facets = groupRows[0] || {};
  const active = facets.active?.[0] || { netRevenue: 0, commission: 0, payout: 0, orders: [] };
  const refundedAmount = facets.refunded?.[0]?.amount || 0;
  const itemFacets = itemRows[0] || {};
  const unitsSold = itemFacets.totals?.[0]?.units || 0;

  const productIds = lowStockSkus.map((s) => s.product);
  const recentGroupIds = recentDocs.map((o) => o._id);
  const [products, recentItems] = await Promise.all([
    Product.find({ _id: { $in: productIds } }).select('name').lean(),
    recentGroupIds.length ? OrderItem.find({ order: { $in: recentGroupIds }, vendor: vendorOid }).lean() : [],
  ]);
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const recentOrders = recentDocs.map((o) => {
    const group = o.groups.find((g) => String(g.vendor) === String(vendorId));
    return {
      orderId: String(o._id),
      orderNumber: o.orderNumber,
      status: group?.status || o.status,
      groupId: group ? String(group._id) : null,
      total: group?.total || 0,
      vendorPayout: group?.vendorPayout || 0,
      itemCount: recentItems.filter((i) => String(i.order) === String(o._id)).reduce((sum, i) => sum + i.quantity, 0),
      createdAt: o.createdAt,
    };
  });

  return {
    periodDays: days,
    summary: {
      netRevenue: active.netRevenue,
      commission: active.commission,
      vendorPayout: active.payout,
      refundedAmount,
      paidOrders: active.orders?.length || 0,
      unitsSold,
      pendingFulfilment: facets.pending?.[0]?.count || 0,
      lowStockCount,
    },
    dailySales: fillDaily(facets.daily || [], days).daily,
    topProducts: itemFacets.topProducts || [],
    ordersByStatus: (facets.byStatus || []).map((r) => ({ status: r._id, count: r.count })),
    lowStock: lowStockSkus.map((s) => ({
      id: String(s._id),
      code: s.code,
      title: s.title,
      productName: productById.get(String(s.product))?.name || 'Product',
      available: Math.max(0, s.stock - s.reserved),
      stock: s.stock,
      reserved: s.reserved,
      lowStockThreshold: s.lowStockThreshold,
    })),
    recentOrders,
  };
}

export async function adminAnalytics(days = 30) {
  const { start, daily } = fillDaily([], days);
  const paidMatch = { paidAt: { $ne: null }, paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] } };

  const [orderRows, itemRows, counts, recentDocs, lowStockCount] = await Promise.all([
    Order.aggregate([
      { $match: paidMatch },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                gmv: { $sum: '$grandTotal' },
                refundedTotal: { $sum: '$refundedTotal' },
                paidOrders: { $sum: 1 },
                activeCommission: {
                  $sum: {
                    $sum: {
                      $map: {
                        input: { $filter: { input: '$groups', as: 'g', cond: { $in: ['$$g.status', ACTIVE_GROUP_STATUSES] } } },
                        as: 'g',
                        in: '$$g.commissionTotal',
                      },
                    },
                  },
                },
                netRevenue: {
                  $sum: {
                    $sum: {
                      $map: {
                        input: { $filter: { input: '$groups', as: 'g', cond: { $in: ['$$g.status', ACTIVE_GROUP_STATUSES] } } },
                        as: 'g',
                        in: '$$g.total',
                      },
                    },
                  },
                },
              },
            },
          ],
          daily: [
            { $match: { paidAt: { $gte: start } } },
            { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt' } }, revenue: { $sum: '$grandTotal' }, orders: { $sum: 1 } } },
          ],
          topVendors: [
            { $unwind: '$groups' },
            { $match: { 'groups.status': { $in: ACTIVE_GROUP_STATUSES } } },
            { $group: { _id: '$groups.vendor', vendorName: { $first: '$groups.vendorName' }, revenue: { $sum: '$groups.total' }, commission: { $sum: '$groups.commissionTotal' }, orders: { $addToSet: '$_id' } } },
            { $project: { vendorName: 1, revenue: 1, commission: 1, orders: { $size: '$orders' } } },
            { $sort: { revenue: -1 } },
            { $limit: 6 },
          ],
        },
      },
    ]),
    OrderItem.aggregate([
      { $match: { status: { $in: ACTIVE_ITEM_STATUSES } } },
      { $lookup: { from: 'orders', localField: 'order', foreignField: '_id', as: 'order' } },
      { $unwind: '$order' },
      { $match: { 'order.paidAt': { $ne: null }, 'order.paymentStatus': { $in: ['paid', 'partially_refunded'] } } },
      {
        $facet: {
          totals: [{ $group: { _id: null, units: { $sum: '$quantity' } } }],
          topProducts: [
            { $group: { _id: '$product', name: { $first: '$productName' }, units: { $sum: '$quantity' }, revenue: { $sum: '$lineTotal' } } },
            { $sort: { revenue: -1 } },
            { $limit: 6 },
          ],
        },
      },
    ]),
    Promise.all([
      Order.countDocuments({}),
      User.countDocuments({ role: 'customer' }),
      Vendor.countDocuments({ status: 'approved' }),
      Vendor.countDocuments({ status: 'pending' }),
      Product.countDocuments({ moderationStatus: 'pending', status: { $ne: 'archived' } }),
      Review.countDocuments({ status: 'pending' }),
      Refund.countDocuments({ status: 'requested' }),
      Dispute.countDocuments({ status: { $in: ['open', 'under_review'] } }),
    ]),
    Order.find({}).sort({ createdAt: -1 }).limit(6).select('orderNumber customer status paymentStatus grandTotal createdAt').lean(),
    SKU.countDocuments({ isActive: true, $expr: { $lte: [{ $subtract: ['$stock', '$reserved'] }, '$lowStockThreshold'] } }),
  ]);

  const facets = orderRows[0] || {};
  const summary = facets.summary?.[0] || { gmv: 0, refundedTotal: 0, paidOrders: 0, activeCommission: 0, netRevenue: 0 };
  const itemFacets = itemRows[0] || {};
  const customerIds = recentDocs.map((o) => o.customer);
  const customers = await User.find({ _id: { $in: customerIds } }).select('name email').lean();
  const customerById = new Map(customers.map((c) => [String(c._id), c]));

  return {
    periodDays: days,
    summary: {
      gmv: summary.gmv,
      netRevenue: summary.netRevenue,
      platformRevenue: summary.activeCommission,
      refundedTotal: summary.refundedTotal,
      paidOrders: summary.paidOrders,
      totalOrders: counts[0],
      customers: counts[1],
      activeVendors: counts[2],
      averageOrderValue: summary.paidOrders ? Math.round(summary.gmv / summary.paidOrders) : 0,
      unitsSold: itemFacets.totals?.[0]?.units || 0,
    },
    counts: {
      pendingVendors: counts[3],
      pendingProducts: counts[4],
      pendingReviews: counts[5],
      pendingRefunds: counts[6],
      openDisputes: counts[7],
      lowStockItems: lowStockCount,
    },
    dailySales: fillDaily(facets.daily || [], days).daily,
    topVendors: (facets.topVendors || []).map((v) => ({ vendorId: String(v._id), vendorName: v.vendorName, revenue: v.revenue, commission: v.commission, orders: v.orders })),
    topProducts: itemFacets.topProducts || [],
    recentOrders: recentDocs.map((o) => ({
      id: String(o._id),
      orderNumber: o.orderNumber,
      customerName: customerById.get(String(o.customer))?.name || 'Customer',
      status: o.status,
      paymentStatus: o.paymentStatus,
      grandTotal: o.grandTotal,
      createdAt: o.createdAt,
    })),
  };
}
