// ─────────────────────────────────────────────────────────────
//  app.js — EXPRESS FACTORY
// ─────────────────────────────────────────────────────────────
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const corsMiddleware = require('./middleware/cors');
const rateLimiter = require('./middleware/rateLimiter');
const routes = require('./routes');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
if (env.trustProxy !== false && env.trustProxy !== 0) {
  app.set('trust proxy', env.trustProxy);
}

// Redact sensitive tokens from request access logs
morgan.token('safe-url', (req) => {
  const url = req.originalUrl || req.url || '';
  return url.replace(/([?&](?:token|code|secret)=)[^&]+/gi, '$1[REDACTED]');
});

const logFormat = env.isProd
  ? ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"'
  : ':method :safe-url :status :response-time ms';

// ── Global middleware ────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(corsMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(morgan(logFormat, { skip: () => env.isTest }));

// ── Health probes (before global rate limiter) ───────────────
app.get('/', (req, res) =>
  res.json({ service: 'SignSpeak AI — API Gateway', version: '1.0.0', api: '/api/v1' })
);
app.use('/health', routes.health);

// ── API routes (rate-limited) ────────────────────────────────
app.use('/api/v1', rateLimiter.api, routes.api);

// ── Error handling (must be LAST) ────────────────────────────
app.use(notFound);
app.use(errorHandler);

module.exports = app;
