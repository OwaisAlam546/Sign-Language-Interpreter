// ─────────────────────────────────────────────────────────────
//  services/ai.client.js — THE ONLY BRIDGE TO THE AI SERVICE
// ─────────────────────────────────────────────────────────────
const axios = require('axios');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const isLocalAi = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(env.aiServiceUrl);
const http = axios.create({
  baseURL: env.aiServiceUrl,
  timeout: env.aiTimeoutMs,
  ...(isLocalAi ? { proxy: false } : {}),
});

const MAX_RETRIES = 2;
const BACKOFF_MS = 25;
const NETWORK_CODES = ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EPIPE'];
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 15000;

let consecutiveFailures = 0;
let circuitOpenUntil = 0;

function recordSuccess() {
  consecutiveFailures = 0;
  circuitOpenUntil = 0;
}

function recordFailure(err) {
  const status = err?.response?.status;
  if (!status || status >= 500 || err.code === 'ECONNABORTED' || NETWORK_CODES.includes(err.code)) {
    consecutiveFailures += 1;
    if (consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
    }
  }
}

const isRetryable = (method, err) => {
  const upper = String(method || '').toUpperCase();
  if (upper !== 'GET' && upper !== 'HEAD') return false;
  return NETWORK_CODES.includes(err.code) || (err.response && err.response.status >= 500);
};

async function parseErrorBody(rawData) {
  if (!rawData) return {};
  if (typeof rawData === 'object' && typeof rawData.on === 'function') {
    const chunks = [];
    let total = 0;
    for await (const chunk of rawData) {
      total += chunk.length;
      if (total > 65536) {
        if (typeof rawData.destroy === 'function') rawData.destroy();
        break;
      }
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return {};
    }
  }
  return typeof rawData === 'object' ? rawData : {};
}

async function fail(err) {
  const status = err.response && err.response.status;
  const body = await parseErrorBody(err.response && err.response.data);
  if (body && body.success === false && body.error && typeof body.error === 'object') {
    return new ApiError(
      status || 400,
      body.error.code || 'AI_ERROR',
      body.error.message || 'AI rejected the request',
      body.error.details || null
    );
  }
  if (err.code === 'ECONNABORTED') {
    return new ApiError(504, 'AI_GATEWAY_TIMEOUT', `AI service did not answer within ${env.aiTimeoutMs}ms`);
  }
  if (status >= 500) {
    return new ApiError(502, 'AI_BAD_GATEWAY', `AI service error (${status})`);
  }
  return new ApiError(503, 'AI_SERVICE_UNAVAILABLE', 'AI inference service is currently unavailable.');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, path, body = {}, { stream = false } = {}) {
  if (!env.isTest && circuitOpenUntil > Date.now()) {
    throw new ApiError(503, 'AI_SERVICE_UNAVAILABLE', 'AI inference service is temporarily circuit-broken.');
  }

  let retries = MAX_RETRIES;
  const headers = env.aiInternalSecret ? { 'X-Internal-Token': env.aiInternalSecret } : undefined;

  for (;;) {
    try {
      const { data, headers: respHeaders } = await http.request({
        method,
        url: path,
        data: body,
        headers,
        responseType: stream ? 'stream' : 'json',
      });
      recordSuccess();
      if (!stream) return data;
      return { stream: data, headers: respHeaders };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (isRetryable(method, err) && retries > 0) {
        retries -= 1;
        await sleep(BACKOFF_MS * (MAX_RETRIES - retries));
        continue;
      }
      recordFailure(err);
      throw await fail(err);
    }
  }
}

module.exports = { call };
