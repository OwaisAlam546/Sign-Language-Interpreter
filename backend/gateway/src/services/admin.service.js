// ─────────────────────────────────────────────────────────────
//  services/admin.service.js — ADMIN LOGIC
// ─────────────────────────────────────────────────────────────
const User = require('../models/user.model');
const Translation = require('../models/translation.model');
const Feedback = require('../models/feedback.model');
const Notification = require('../models/notification.model');
const PredictionLog = require('../models/predictionLog.model');
const tokenService = require('./token.service');
const { purgeUserData } = require('./purge.service');
const ApiError = require('../utils/ApiError');
const { requireObjectId } = require('../utils/objectId');
const { buildListQuery, paginate } = require('../utils/listQuery');

async function listUsers(query) {
  const opts = buildListQuery(query, {
    searchFields: ['name', 'email'],
    filterFields: { role: 'role' },
    sortMap: {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
    },
  });
  return paginate(User, opts.conditions, opts);
}

async function getUser(userId) {
  requireObjectId(userId);
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User does not exist.');
  return user;
}

async function setUserRole(userId, role, actingAdminId) {
  requireObjectId(userId);
  if (String(userId) === String(actingAdminId)) {
    throw new ApiError(400, 'INVALID_OPERATION', 'You cannot change your own role.');
  }

  const target = await User.findById(userId);
  if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User does not exist.');

  if (target.role === 'admin' && role !== 'admin') {
    const otherAdmins = await User.countDocuments({ role: 'admin', _id: { $ne: target._id } });
    if (otherAdmins === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot demote the last remaining administrator.');
    }
  }

  target.role = role;
  await target.save();
  await tokenService.revokeAllUserSessions(target._id);
  return target;
}

async function deleteUser(userId, actingAdminId) {
  requireObjectId(userId);
  if (actingAdminId && String(userId) === String(actingAdminId)) {
    throw new ApiError(400, 'INVALID_OPERATION', 'Admins cannot delete their own account here.');
  }

  const target = await User.findById(userId);
  if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User does not exist.');

  if (target.role === 'admin') {
    const otherAdmins = await User.countDocuments({ role: 'admin', _id: { $ne: target._id } });
    if (otherAdmins === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot delete the last remaining administrator.');
    }
  }

  const deleted = await User.findByIdAndDelete(userId);
  await purgeUserData(userId);
  return deleted || target;
}

async function getStats() {
  const [users, translations, predictionLogs, feedback, pendingFeedback, unreadNotifications] =
    await Promise.all([
      User.countDocuments(),
      Translation.countDocuments(),
      PredictionLog.countDocuments(),
      Feedback.countDocuments(),
      Feedback.countDocuments({ resolved: false }),
      Notification.countDocuments({ readAt: null }),
    ]);
  return { users, translations, predictionLogs, feedback, pendingFeedback, unreadNotifications };
}

async function getAnalytics() {
  const DAY = 24 * 60 * 60 * 1000;
  const today = new Date(Date.now() - DAY);
  const weekAgo = new Date(Date.now() - 7 * DAY);
  const monthAgo = new Date(Date.now() - 30 * DAY);

  const [
    counts, activity, quality, byType, engineMix, statusCounts,
    topGestures, engagement,
  ] = await Promise.all([
    Promise.all([
      User.countDocuments(),
      Translation.countDocuments(),
      PredictionLog.countDocuments(),
      Feedback.countDocuments(),
    ]),
    Promise.all([
      Translation.countDocuments({ createdAt: { $gte: today } }),
      Translation.countDocuments({ createdAt: { $gte: monthAgo } }),
      Translation.aggregate([
        { $match: { createdAt: { $gte: weekAgo } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
    ]),
    Promise.all([
      Translation.aggregate([
        { $match: { confidence: { $ne: null } } },
        { $group: { _id: null, avg: { $avg: '$confidence' }, max: { $max: '$confidence' } } },
      ]),
      Translation.aggregate([
        { $match: { latencyMs: { $ne: null } } },
        { $group: { _id: null, avg: { $avg: '$latencyMs' } } },
      ]),
    ]),
    Translation.aggregate([{ $group: { _id: '$type', count: { $sum: 1 } } }]),
    Translation.aggregate([{ $group: { _id: '$engine', count: { $sum: 1 } } }]),
    Translation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Translation.aggregate([
      { $match: { gesture: { $ne: '' } } },
      { $group: { _id: '$gesture', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    Promise.all([
      Translation.aggregate([
        { $match: { createdAt: { $gte: monthAgo } } },
        { $group: { _id: '$userId' } },
        { $count: 'n' },
      ]).then((res) => res[0]?.n ?? 0),
      Translation.countDocuments({ userSpeech: { $ne: '' } }),
    ]),
  ]);

  return {
    counts: { users: counts[0], translations: counts[1], predictions: counts[2], feedback: counts[3] },
    activity: {
      today: activity[0],
      last30Days: activity[1],
      last7Days: activity[2].map((d) => ({ date: d._id, count: d.count })),
    },
    quality: {
      avgConfidence: quality[0][0]?.avg ?? null,
      maxConfidence: quality[0][0]?.max ?? null,
      avgLatencyMs: quality[1][0]?.avg ?? null,
    },
    content: {
      byType: byType.map((t) => ({ type: t._id, count: t.count })),
      byEngine: engineMix.map((e) => ({ engine: e._id, count: e.count })),
      failed: statusCounts.find((s) => s._id === 'failed')?.count ?? 0,
      topGestures: topGestures.map((g) => ({ gesture: g._id, count: g.count })),
    },
    engagement: { activeUsers: engagement[0], withUserSpeech: engagement[1] },
  };
}

module.exports = { listUsers, getUser, setUserRole, deleteUser, getStats, getAnalytics };
