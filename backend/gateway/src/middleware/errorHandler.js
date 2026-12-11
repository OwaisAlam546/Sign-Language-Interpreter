// ─────────────────────────────────────────────────────────────
//  middleware/errorHandler.js — CENTRAL ERROR HANDLER
// ─────────────────────────────────────────────────────────────
const logger = require('../utils/logger');
const ApiError = require('../utils/ApiError');

// eslint-disable-next-line no-unused-vars -- Express needs the 4-arg signature
function errorHandler(err, req, res, next) {
  let apiErr;

  if (err instanceof ApiError) {
    apiErr = err;
  } else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    apiErr = new ApiError(400, 'INVALID_JSON', 'Malformed JSON request body.');
  } else if (err.type === 'entity.too.large' || err.status === 413) {
    apiErr = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds maximum allowed size.');
  } else if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    apiErr = new ApiError(422, 'VALIDATION_ERROR', 'Invalid data.', details);
  } else if (err.name === 'CastError') {
    apiErr = new ApiError(400, 'INVALID_ID', 'Invalid identifier in the request.');
  } else if (err.code === 11000) {
    apiErr = new ApiError(409, 'DUPLICATE_ENTRY', 'This record already exists.');
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    apiErr = new ApiError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.');
  } else {
    logger.error(`Unhandled error on ${req.method} ${req.originalUrl}`, err);
    apiErr = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on our side.');
  }

  if (apiErr.status >= 500) {
    logger.error(`Request failed: ${req.method} ${req.originalUrl} → ${apiErr.code}`);
  }

  if (res.headersSent) {
    return next(err);
  }

  const body = { success: false, error: { code: apiErr.code, message: apiErr.message } };
  if (apiErr.details) body.error.details = apiErr.details;
  res.status(apiErr.status).json(body);
}

module.exports = errorHandler;
