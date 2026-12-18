// ─────────────────────────────────────────────────────────────
//  config/db.js — MONGODB CONNECTION
//  Uses MONGO_URI from env. Non-production convenience fallback to
//  mongodb-memory-server, cleanly stopped on disconnectDB().
// ─────────────────────────────────────────────────────────────
const mongoose = require('mongoose');
const logger = require('../utils/logger');
const env = require('./env');

let memoryServer = null;

async function connectDB() {
  let uri = env.mongoUri;

  if (!uri) {
    if (env.isProd) {
      throw new Error(
        'MONGO_URI is required in production — set it in .env (see deploy/.env.production)'
      );
    }
    logger.warn('MONGO_URI not set — starting in-memory MongoDB (dev fallback). Set MONGO_URI in .env for a real database.');
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const safeUri = uri.replace(/\/\/([^/@]+)@/, '//[REDACTED]@').split('?')[0];
  logger.info(`MongoDB connected: ${safeUri}`);
}

async function disconnectDB() {
  try {
    await mongoose.disconnect();
  } finally {
    if (memoryServer) {
      await memoryServer.stop();
      memoryServer = null;
    }
  }
}

module.exports = { connectDB, disconnectDB };
