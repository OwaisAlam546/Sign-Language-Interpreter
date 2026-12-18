// ── SignSpeak AI · PM2 process file (bare-metal path) ─────────
// Start:   pm2 startOrReload deploy/ecosystem.config.js --update-env
// Save:    pm2 save
// The frontend is NOT here: nginx serves the static build and
// proxies /api — PM2 runs the two Node/Python backends only.
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const aiHost = process.env.AI_HOST || '127.0.0.1';
const aiPort = process.env.AI_PORT || '8000';

module.exports = {
  apps: [
    {
      name: 'signspeak-gateway',
      cwd: path.join(ROOT, 'backend', 'gateway'),
      script: 'src/server.js',
      // Single fork instance preserves in-memory per-IP rate limiting without
      // N-worker bypass. Switch to cluster only after configuring a shared Redis store.
      instances: Number(process.env.GATEWAY_INSTANCES || 1),
      exec_mode: Number(process.env.GATEWAY_INSTANCES || 1) > 1 ? 'cluster' : 'fork',
      env: {
        NODE_ENV: 'production',
        ...(process.env.PORT ? { PORT: Number(process.env.PORT) } : {}),
      },
      max_memory_restart: '512M',
      merge_logs: true,
      time: true,
    },
    {
      name: 'signspeak-ai',
      cwd: path.join(ROOT, 'backend', 'ai-service'),
      script: './.venv/bin/uvicorn',
      interpreter: 'none',
      args: `app.main:app --host ${aiHost} --port ${aiPort}`,
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '2G',
      time: true,
    },
  ],
};
