// ─────────────────────────────────────────────────────────────
//  services/gesture.service.js — DICTIONARY BUSINESS LOGIC
// ─────────────────────────────────────────────────────────────
const Gesture = require('../models/gesture.model');
const ApiError = require('../utils/ApiError');
const { escapeRegex } = require('../utils/listQuery');
const { GESTURE_CATEGORIES } = require('../constants');

async function listGestures({ category, q } = {}) {
  const filter = {};
  if (typeof category === 'string' && GESTURE_CATEGORIES.includes(category)) {
    filter.category = category;
  }
  if (typeof q === 'string' && q.trim()) {
    const safeRe = new RegExp(escapeRegex(q.trim().slice(0, 100)), 'i');
    filter.$or = [
      { label: safeRe },
      { description: safeRe },
    ];
  }
  return Gesture.find(filter).sort({ category: 1, label: 1 }).lean();
}

async function getGestureByLabel(label) {
  const gesture = await Gesture.findOne({ label: String(label).trim().toUpperCase() }).lean();
  if (!gesture) {
    throw new ApiError(404, 'GESTURE_NOT_FOUND', `No gesture "${label}" in the dictionary.`);
  }
  return gesture;
}

module.exports = { listGestures, getGestureByLabel };
