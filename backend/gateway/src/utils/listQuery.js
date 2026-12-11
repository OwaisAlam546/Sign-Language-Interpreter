// ─────────────────────────────────────────────────────────────
//  utils/listQuery.js — REUSABLE PAGINATION · SEARCH · FILTERING
//  Strict scalar guards prevent NoSQL operator injection and ReDoS.
// ─────────────────────────────────────────────────────────────
const { PAGINATION } = require('../constants');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MAX_SEARCH_LENGTH = 100;

function buildListQuery(query = {}, { searchFields = [], filterFields = {}, sortMap = {} } = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || PAGINATION.DEFAULT_PAGE);
  const limit = Math.min(
    PAGINATION.MAX_LIMIT,
    Math.max(1, parseInt(query.limit, 10) || PAGINATION.DEFAULT_LIMIT)
  );

  const conditions = {};
  if (typeof query.search === 'string' && query.search.trim() && searchFields.length) {
    const term = query.search.trim().slice(0, MAX_SEARCH_LENGTH);
    const re = new RegExp(escapeRegex(term), 'i');
    conditions.$or = searchFields.map((field) => ({ [field]: re }));
  }

  for (const [param, field] of Object.entries(filterFields)) {
    const val = query[param];
    if (
      val === undefined ||
      val === '' ||
      (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean')
    ) {
      continue;
    }
    conditions[field] = val;
  }

  const firstSort = Object.values(sortMap)[0] || { createdAt: -1 };
  const sort =
    typeof query.sort === 'string' && Object.hasOwn(sortMap, query.sort)
      ? sortMap[query.sort]
      : firstSort;

  return {
    conditions,
    sort,
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

async function paginate(model, conditions, { sort, page, limit, skip }) {
  const [total, items] = await Promise.all([
    model.countDocuments(conditions),
    model.find(conditions).sort(sort).skip(skip).limit(limit).lean(),
  ]);

  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
    },
  };
}

module.exports = { buildListQuery, paginate, escapeRegex };
