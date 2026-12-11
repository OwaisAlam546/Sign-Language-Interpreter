// ─────────────────────────────────────────────────────────────
//  server.js — ENTRY POINT
//  Boot order matters: env → MongoDB → app → listen.
// ─────────────────────────────────────────────────────────────
const env = require('./config/env');
const logger = require('./utils/logger');
const { connectDB, disconnectDB } = require('./config/db');

let server;
let shuttingDown = false;

async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    logger.error('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    if (server) {
      server.closeIdleConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  } catch (err) {
    logger.error('Error closing HTTP server', err);
    exitCode = 1;
  }

  try {
    await disconnectDB();
  } catch (err) {
    logger.error('Error disconnecting MongoDB', err);
    exitCode = 1;
  }

  clearTimeout(forceTimer);
  process.exit(exitCode);
}

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', reason instanceof Error ? reason : new Error(String(reason)));
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception', err);
  shutdown('uncaughtException', 1);
});

async function start() {
  try {
    await connectDB();
    const app = require('./app');
    server = app.listen(env.port, () => {
      logger.info(`SignSpeak API Gateway listening on http://localhost:${env.port} (${env.nodeEnv})`);
    });
    process.on('SIGINT', () => shutdown('SIGINT', 0));
    process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  } catch (err) {
    logger.error('Failed to start server', err);
    process.exit(1);
  }
}

start();
