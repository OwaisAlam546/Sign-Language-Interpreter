import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const ONNX_RUNTIME_DIR = path.resolve(
  fileURLToPath(new URL('./public/models/onnxruntime', import.meta.url))
);
const ONNX_MJS_FILENAME = 'ort-wasm-simd-threaded.mjs';
const ONNX_MJS_URL = `/models/onnxruntime/${ONNX_MJS_FILENAME}`;

function serveOnnxRuntimeDevMjs() {
  return {
    name: 'serve-onnxruntime-dev-mjs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          return next();
        }
        const pathname = (req.url || '').split('?')[0];
        if (pathname !== ONNX_MJS_URL) {
          return next();
        }

        const resolvedPath = path.resolve(ONNX_RUNTIME_DIR, ONNX_MJS_FILENAME);
        const rel = path.relative(ONNX_RUNTIME_DIR, resolvedPath);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel !== ONNX_MJS_FILENAME) {
          return next();
        }
        if (!fs.existsSync(resolvedPath)) {
          return next();
        }

        const body = fs.readFileSync(resolvedPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Length', String(body.length));
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(body);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveOnnxRuntimeDevMjs()],
  resolve: {
    alias: {
      'onnxruntime-web/wasm': fileURLToPath(
        new URL('./node_modules/onnxruntime-web/dist/ort.wasm.min.mjs', import.meta.url)
      ),
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          mediapipe: ['@mediapipe/tasks-vision'],
          onnx: ['onnxruntime-web/wasm'],
          motion: ['framer-motion', 'gsap', 'lenis'],
          icons: ['react-icons'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
