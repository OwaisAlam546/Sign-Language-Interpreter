// ─────────────────────────────────────────────────────────────
//  services/translation.service.js — HISTORY & DASHBOARD LOGIC
// ─────────────────────────────────────────────────────────────
const Translation = require('../models/translation.model');
const { Types: { ObjectId } } = require('mongoose');
const ApiError = require('../utils/ApiError');
const { requireObjectId } = require('../utils/objectId');
const { buildListQuery, paginate } = require('../utils/listQuery');

const EDITABLE_FIELDS = ['text', 'prediction', 'gesture', 'userSpeech', 'confidence', 'engine', 'status', 'inputMode'];
const MAX_EXPORT_ROWS = 10000;

async function saveTranslation(userId, data) {
  return Translation.create({ ...data, userId });
}

async function listTranslations(userId, query) {
  const opts = buildListQuery(query, {
    searchFields: ['text', 'gesture', 'prediction', 'userSpeech'],
    filterFields: { type: 'type', engine: 'engine', status: 'status' },
    sortMap: {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      confidence: { confidence: -1, createdAt: -1 },
    },
  });
  opts.conditions.userId = userId;
  return paginate(Translation, opts.conditions, opts);
}

async function getTranslationById(userId, id) {
  requireObjectId(id);
  const translation = await Translation.findOne({ _id: id, userId }).lean();
  if (!translation) throw new ApiError(404, 'TRANSLATION_NOT_FOUND', 'Translation not found.');
  return translation;
}

async function updateTranslation(userId, id, updates) {
  requireObjectId(id);
  const patch = {};
  for (const field of EDITABLE_FIELDS) {
    if (updates[field] !== undefined) patch[field] = updates[field];
  }
  const translation = await Translation.findOneAndUpdate(
    { _id: id, userId },
    patch,
    { new: true, runValidators: true }
  );
  if (!translation) throw new ApiError(404, 'TRANSLATION_NOT_FOUND', 'Translation not found.');
  return translation;
}

async function deleteTranslation(userId, id) {
  requireObjectId(id);
  const translation = await Translation.findOneAndDelete({ _id: id, userId });
  if (!translation) throw new ApiError(404, 'TRANSLATION_NOT_FOUND', 'Translation not found.');
  return translation;
}

async function clearHistory(userId) {
  const { deletedCount } = await Translation.deleteMany({ userId });
  return { deletedCount };
}

async function getStats(userId) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const uid = new ObjectId(userId);

  const [total, byType, confidence, last7days] = await Promise.all([
    Translation.countDocuments({ userId: uid }),
    Translation.aggregate([
      { $match: { userId: uid } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
    ]),
    Translation.aggregate([
      { $match: { userId: uid, confidence: { $ne: null } } },
      { $group: { _id: null, avg: { $avg: '$confidence' } } },
    ]),
    Translation.aggregate([
      { $match: { userId: uid, createdAt: { $gte: weekAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  return {
    total,
    byType,
    avgConfidence: confidence[0]?.avg ?? null,
    last7days: last7days.map((day) => ({ date: day._id, count: day.count })),
  };
}

// ── EXPORT ─────────────────────────────────────────────────
const CSV_HEADERS = [
  'id', 'type', 'prediction', 'text', 'gesture', 'confidence',
  'engine', 'status', 'userSpeech', 'inputMode', 'latencyMs', 'createdAt',
];

function safeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function serializeExportRow(doc) {
  return {
    ...doc,
    id: String(doc._id),
    confidence: doc.confidence ?? '',
    latencyMs: doc.latencyMs ?? '',
    createdAt: doc.createdAt.toISOString(),
  };
}

function formatCsvRow(row) {
  return CSV_HEADERS.map((h) => safeCsvCell(row[h])).join(',');
}

// Streams user history via cursor capped at MAX_EXPORT_ROWS to avoid unbounded RAM spikes.
async function streamTranslationExport(userId, format, res) {
  const fmt = format === 'json' ? 'json' : 'csv';
  const cursor = Translation.find({ userId })
    .sort({ createdAt: -1 })
    .limit(MAX_EXPORT_ROWS)
    .lean()
    .cursor();

  try {
    if (fmt === 'json') {
      res.write('[\n');
      let first = true;
      for await (const doc of cursor) {
        if (res.destroyed) break;
        const prefix = first ? '' : ',\n';
        first = false;
        res.write(prefix + JSON.stringify(serializeExportRow(doc)));
      }
      if (!res.destroyed) res.write('\n]');
      return;
    }

    res.write('\ufeff' + CSV_HEADERS.map((h) => `"${h}"`).join(',') + '\n');
    for await (const doc of cursor) {
      if (res.destroyed) break;
      res.write(formatCsvRow(serializeExportRow(doc)) + '\n');
    }
  } finally {
    await cursor.close().catch(() => {});
  }
}

module.exports = {
  saveTranslation,
  listTranslations,
  getTranslationById,
  updateTranslation,
  deleteTranslation,
  clearHistory,
  getStats,
  streamTranslationExport,
  safeCsvCell,
};
