// ─────────────────────────────────────────────────────────────
//  routes/ai.routes.js — AI PROXY
//  Public: GET /health, GET /model-status.
//  Protected + Validated + Rate-limited: POST /predict, /predict-sequence,
//  /process-frame, and /tts.
// ─────────────────────────────────────────────────────────────
const { pipeline } = require('stream');
const express = require('express');
const Joi = require('joi');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const rateLimiter = require('../middleware/rateLimiter');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const ai = require('../services/ai.service');
const logger = require('../utils/logger');

const router = express.Router();

const landmarkPointSchema = Joi.array().items(Joi.number()).length(3);
const handLandmarksSchema = Joi.array().items(landmarkPointSchema).length(21);

const predictSchema = Joi.object({
  hand: Joi.array()
    .items(Joi.alternatives().try(Joi.number(), landmarkPointSchema))
    .min(1)
    .max(63)
    .required(),
});

const predictSequenceSchema = Joi.object({
  frames: Joi.array()
    .items(Joi.alternatives().try(Joi.number(), handLandmarksSchema))
    .min(1)
    .max(120)
    .required(),
  strategy: Joi.string().valid('majority', 'average').default('majority'),
});

const processFrameSchema = Joi.object({
  image: Joi.string().max(2_000_000),
  hands: Joi.array().items(handLandmarksSchema).max(4),
  mirror: Joi.boolean(),
}).or('image', 'hands');

const ttsSchema = Joi.object({
  text: Joi.string().trim().min(1).max(500).required(),
});

async function readBoundedStream(stream, maxBytes = 10 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new ApiError(502, 'AI_BAD_GATEWAY', 'AI TTS response exceeded maximum allowed size.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// GET /api/v1/ai/health — public readiness probe
router.get('/health', asyncHandler(async (req, res) => {
  const payload = await ai.health();
  res.json({ success: true, data: { ai: 'up', ...(payload.data || payload) } });
}));

// GET /api/v1/ai/model-status — public engine & labels metadata
router.get('/model-status', asyncHandler(async (req, res) => {
  res.json(await ai.modelStatus());
}));

// Compute endpoints require authentication + strict rate limit + validation
router.post('/predict', auth, rateLimiter.ai, validate(predictSchema), asyncHandler(async (req, res) => {
  res.json(await ai.predict(req.body.hand));
}));

router.post('/predict-sequence', auth, rateLimiter.ai, validate(predictSequenceSchema), asyncHandler(async (req, res) => {
  res.json(await ai.predictSequence(req.body.frames, req.body.strategy));
}));

router.post('/process-frame', auth, rateLimiter.ai, validate(processFrameSchema), asyncHandler(async (req, res) => {
  const { image, hands, mirror } = req.body;
  res.json(await ai.processFrame({ image, hands, mirror }));
}));

// POST /api/v1/ai/tts — Supports both FastAPI JSON { audioBase64, format }
// responses and raw streaming audio responses.
router.post('/tts', auth, rateLimiter.ai, validate(ttsSchema), asyncHandler(async (req, res) => {
  const { stream, headers } = await ai.speechStream(req.body.text);
  const contentType = String(headers['content-type'] || '').toLowerCase();

  if (contentType.includes('application/json')) {
    const raw = await readBoundedStream(stream);
    let parsed;
    try {
      parsed = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new ApiError(502, 'AI_BAD_GATEWAY', 'Invalid JSON response from AI TTS service.');
    }
    if (!parsed || parsed.success === false || !parsed.data?.audioBase64) {
      const code = parsed?.error?.code || 'AI_BAD_GATEWAY';
      const msg = parsed?.error?.message || 'AI TTS service returned an invalid audio payload.';
      throw new ApiError(502, code, msg);
    }
    const audioBuf = Buffer.from(parsed.data.audioBase64, 'base64');
    const audioType = parsed.data.format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
    res.status(200);
    res.set('Content-Type', audioType);
    res.set('Content-Length', String(audioBuf.length));
    return res.send(audioBuf);
  }

  res.status(200);
  const rawType = String(headers['content-type'] || '').split(';')[0].trim();
  const safeContentType = /^audio\/[a-z0-9.+-]+$/i.test(rawType) ? rawType : 'application/octet-stream';
  res.set('Content-Type', safeContentType);
  if (headers['content-length']) res.set('Content-Length', headers['content-length']);
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  pipeline(stream, res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      logger.error('TTS audio stream failed', err);
    }
  });
}));

module.exports = router;
