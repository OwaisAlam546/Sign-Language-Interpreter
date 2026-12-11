// ─────────────────────────────────────────────────────────────
//  seed/admin.seed.js — DEFAULT ADMIN ACCOUNT
//  Idempotent upsert of an admin login. Never logs plaintext passwords
//  and requires explicit ADMIN_PASSWORD when seeding in production.
// ─────────────────────────────────────────────────────────────
const { connectDB, disconnectDB } = require('../config/db');
const env = require('../config/env');
const User = require('../models/user.model');
const logger = require('../utils/logger');

function getSeedAdminConfig() {
  const email = env.adminEmail || 'admin@signspeak.ai';
  const password = env.adminPassword || (env.isProd ? '' : 'Admin123456');
  return {
    name: 'SignSpeak Admin',
    email,
    password,
    role: 'admin',
    isEmailVerified: true,
  };
}

async function seedAdmin() {
  const adminCfg = getSeedAdminConfig();
  if (!adminCfg.password) {
    throw new Error('ADMIN_PASSWORD is required when SEED_ADMIN=true in production');
  }
  const existing = await User.findOne({ email: adminCfg.email });
  if (existing) return 'exists';
  await User.create(adminCfg);
  return 'created';
}

async function main() {
  if (env.isProd && !env.seedAdmin) {
    logger.warn('Prod: skipping default admin seed. Set SEED_ADMIN=true + ADMIN_PASSWORD to bootstrap admin.');
    return;
  }
  await connectDB();
  const result = await seedAdmin();
  const { email } = getSeedAdminConfig();
  logger.info(`Admin seeded (${result}) for ${email}`);
  await disconnectDB();
}

if (require.main === module) {
  main().catch((err) => {
    logger.error('Admin seed failed', err);
    process.exit(1);
  });
}

module.exports = { seedAdmin };
