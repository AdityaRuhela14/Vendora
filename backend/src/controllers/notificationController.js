import Notification from '../models/Notification.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const { page, limit, unreadOnly } = req.valid.query;
  const filter = { user: req.user._id };
  if (unreadOnly) filter.isRead = false;
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, isRead: false }),
  ]);
  res.json({
    success: true,
    data: {
      notifications: notifications.map((n) => ({ ...n, id: String(n._id) })),
      unreadCount,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.valid.params.id, user: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!notification) throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  const unreadCount = await Notification.countDocuments({ user: req.user._id, isRead: false });
  res.json({ success: true, data: { notification: { ...notification.toObject(), id: String(notification._id) }, unreadCount } });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany({ user: req.user._id, isRead: false }, { $set: { isRead: true, readAt: new Date() } });
  res.json({ success: true, data: { modified: result.modifiedCount, unreadCount: 0 } });
});
