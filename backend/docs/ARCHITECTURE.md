# SignSpeak AI — System & Backend Architecture

> Real-Time ASL Interpreter · BCA Final Year Project · M S Ramaiah College of Arts, Science and Commerce (MSRCASC), Bengaluru
> Authors: Mohammed Owais Alam · Niranjan M · Raman Bharadwaj

---

## 1. Executive Summary

SignSpeak AI combines a **client-side browser recognition SPA** with a **two-service backend** (Express API Gateway + FastAPI AI Microservice):

```text
┌─────────────────────────────────────────────┐
│  React + Vite SPA (frontend)                │
│  • MediaPipe HandLandmarker (21×3, 1 hand)  │
│  • 90D geometric features                   │
│  • ONNX Runtime Web (WASM):                 │
│    alphabet_landmark_model.onnx (28 classes)│
└──────────────┬──────────────────────────────┘
               │ HTTP / JSON (REST + optional /api/v1/ai/* probe/proxy)
               ▼
┌──────────────────────────┐    HTTP / JSON    ┌─────────────────────────────┐
│   API Gateway            │ ────────────────► │   AI Service (FastAPI)      │
│   Express · Node (:5000) │ ◄──────────────── │   Python (:8000)            │
└──────────────┬───────────┘                   └──────────────┬──────────────┘
               ▼                                              ▼
        ┌────────────┐                         ┌─────────────────────────────┐
        │  MongoDB   │                         │ alphabet_landmark_model     │
        │ (or in-mem)│                         │ .keras (28-class 90D MLP)   │
        └────────────┘                         └─────────────────────────────┘
```

- **Live camera inference runs in the browser:** [LiveDemo.jsx](file:///c:/Users/csc/OneDrive/Desktop/Sign-Project/frontend/src/sections/LiveDemo.jsx) tracks one hand via MediaPipe and runs `alphabet_landmark_model.onnx` locally over WASM across **28 static classes (`A–Z`, `DEL`, `SPACE`)**, paired with horizontal left-swipe deletion (`SwipeDeleteDetector`). It does **not** send webcam frames over WebSocket or `/predict-sequence`.
- **Two backend services:** The Express Gateway (`backend/gateway`) handles auth, persistence, analytics, and `/api/v1/ai/*` HTTP proxying; FastAPI (`backend/ai-service`) serves optional server-side 90D Keras inference (with `RuleEngine` fallback) and TTS synthesis, and is probed asynchronously (`/api/v1/ai/health`) as an informational status indicator.
- **No word-recognition model is active:** The restored architecture is strictly single-hand static ASL alphabet + control-sign recognition (`A–Z`, `DEL`, `SPACE`).

---

## 2. Top-Level Repository Structure

```text
Sign-Project/
├── frontend/              # React + Vite SPA (:5173) — MediaPipe + browser ONNX (90D, 28 classes)
├── backend/
│   ├── gateway/           # Express API Gateway (:5000) — auth, REST CRUD, analytics, MongoDB, AI proxy
│   ├── ai-service/        # FastAPI (:8000) — optional 90D Keras inference, rule fallback, TTS
│   └── docs/              # Architecture and AI-service contracts
├── deploy/                # Docker Compose, Nginx, PM2, deployment scripts
└── docs/                  # Recognition audits & reference guides
```

---

## 3. Clean Architecture (Layers)

Both backend services separate HTTP routing, business logic, domain state, and infrastructure:

```text
┌─────────────────────────────────────────────────────────┐
│  PRESENTATION LAYER  (routes / routers / schemas)       │
│  • parse request  • validate input  • format envelope   │
├─────────────────────────────────────────────────────────┤
│  APPLICATION LAYER  (controllers / services)            │
│  • orchestration  • auth / business logic               │
├─────────────────────────────────────────────────────────┤
│  DOMAIN LAYER  (models / ML pipeline & policies)        │
│  • Mongoose schemas / 90D features & gating             │
├─────────────────────────────────────────────────────────┤
│  INFRASTRUCTURE LAYER  (db.js, ai.client, config, load) │
│  • MongoDB / HTTP client / explicit Keras model loader  │
└─────────────────────────────────────────────────────────┘
```

---

## 4. Express Gateway — Folder Structure (`backend/gateway/`)

Code is organized by feature slice under `backend/gateway/src/`:

```text
backend/gateway/
├── src/
│   ├── server.js                      # Bootstraps DB, seeds (if configured), starts HTTP server
│   ├── app.js                         # Exported Express app factory (testable via supertest)
│   ├── config/
│   │   ├── env.js                     # Fails fast on missing required env vars
│   │   └── db.js                      # Mongoose connection (in-memory dev fallback if MONGO_URI empty)
│   ├── middleware/
│   │   ├── errorHandler.js            # Maps errors to {success:false, error:{code,message}}
│   │   ├── notFound.js                # 404 JSON envelope
│   │   ├── auth.js / authorize.js     # JWT auth + role guard
│   │   ├── validate.js                # Joi request validation
│   │   ├── rateLimiter.js             # Global + auth rate limits
│   │   └── cors.js                    # Configured frontend origin allowlist
│   ├── routes/
│   │   ├── index.js                   # Mounts feature routers under /api/v1
│   │   ├── auth.routes.js             # register / login / refresh / logout / password reset
│   │   ├── user.routes.js             # me / update-me / change-password / delete-me
│   │   ├── admin.routes.js            # admin user, feedback, prediction-log, and setting routes
│   │   ├── gesture.routes.js          # public seeded gesture dictionary
│   │   ├── translation.routes.js      # save / list / edit / delete / stats
│   │   ├── feedback.routes.js         # submit / list / edit / delete feedback
│   │   ├── notification.routes.js     # user notifications
│   │   ├── setting.routes.js          # public + per-user preferences
│   │   ├── analytics.routes.js        # user analytics aggregates
│   │   ├── ai.routes.js               # HTTP proxy to FastAPI (/health, /model-status, /predict*, /tts)
│   │   ├── contact.routes.js          # POST /contact (rate-limited inquiry submission)
│   │   └── health.routes.js           # GET /health & /health/ai
│   ├── controllers/                   # Thin HTTP handlers
│   ├── services/                      # Business logic + ai.client.js (HTTP client to FastAPI)
│   ├── models/                        # Mongoose schemas (User, RefreshToken, Gesture, Translation,
│   │                                  #   Feedback, Notification, PredictionLog, Setting)
│   ├── seed/                          # admin.seed.js (env-gated in prod) + gestures.seed.js
│   ├── constants/                     # Roles, TTLs, limits
│   └── utils/                         # ApiError, ApiResponse, asyncHandler, logger, listQuery
├── scripts/verify.js                  # Automated gateway integration suite
├── .env.example
├── package.json
└── Dockerfile
```

*(There is no WebSocket / `sockets/` subsystem active in `backend/gateway/src/`.)*

---

## 5. FastAPI AI Service — Folder Structure (`backend/ai-service/`)

```text
backend/ai-service/
├── app/
│   ├── main.py                        # FastAPI app + lifespan loading ModelManager, Camera, TTS, Pipeline
│   ├── config.py                      # Env config (defaults AI_MODEL_NAME=alphabet_landmark_model.keras)
│   ├── logging.py                     # Console + request access logging
│   ├── schemas.py                     # Pydantic request validation schemas
│   ├── routers/
│   │   ├── health.py                  # GET /health, GET /
│   │   ├── model_status.py            # GET /api/v1/model-status
│   │   ├── predict.py                 # POST /api/v1/predict
│   │   ├── predict_sequence.py        # POST /api/v1/predict-sequence
│   │   ├── process_frame.py           # POST /api/v1/process-frame
│   │   └── tts.py                     # POST /api/v1/text-to-speech
│   ├── services/
│   │   ├── feature_extractor.py       # 90D landmark feature extractor (matches frontend)
│   │   ├── model_loader.py            # Explicit KerasEngine loader + deterministic RuleEngine fallback
│   │   ├── prediction_pipeline.py     # Sequence/stream confidence, margin, EMA smoothing, gating
│   │   ├── prediction_service.py      # Facade for single-frame, sequence, and session management
│   │   ├── sequence_buffer.py         # FrameBuffer, SequenceBuffer, SequenceSessionManager
│   │   ├── camera_manager.py          # OpenCV webcam with SimulatedCamera fallback
│   │   ├── pipeline.py                # HandPipeline for /api/v1/process-frame
│   │   └── tts_service.py             # Offline WAV tone synthesis or gTTS MP3
│   └── utils/
│       ├── envelope.py                # ApiError & response helpers
│       ├── landmarks.py               # 21-point geometry classifier + synthetic test hands
│       └── vocabulary.py              # Letter classification helper
├── models/
│   ├── alphabet_landmark_model.keras  # Active 28-class 90D frame model
│   ├── alphabet_landmark_labels.json  # ["A".."Z", "DEL", "SPACE"]
│   ├── alphabet_landmark_model.onnx   # ONNX export copied to frontend/public/models/
│   ├── archive/                       # Retired early prototype (signspeak_toy.keras)
│   └── backup_26class/                # Earlier 26-class checkpoint
├── scripts/
│   ├── smoke_test.py                  # 25-check dataset-independent ASGI TestClient suite
│   ├── run_smoke.js                   # Cross-platform launcher (`npm test`)
│   └── prepare_* / train_* / export_* / evaluate_*  # Offline model scripts
├── requirements.txt
├── .env.example
└── Dockerfile
```

---

## 6. MongoDB Collections (Gateway)

| Collection | Key Fields | Purpose |
|---|---|---|
| `users` | name, email, passwordHash, role (`user`/`admin`), isEmailVerified | Authentication + profile |
| `refreshTokens` | userId, tokenHash, expiresAt, revokedAt | Rotating refresh sessions |
| `translations` | userId, type, text, confidence, fps, latencyMs | Saved translation history + stats |
| `gestures` | label, category, description, difficulty | Seeded reference dictionary |
| `feedbacks` | userId, message, rating, resolved | User feedback + moderation |
| `notifications` | userId, title, message, read | User notifications |
| `predictionLogs` | userId, label, engine, confidence, latencyMs | Telemetry & analytics |
| `settings` | key / userId, value | Public + user preferences |

---

## 7. Runtime & Critical Flows

### 7.1 Browser Recognition Flow (Primary Live Path)
1. **Capture & Track:** `getUserMedia` video (or uploaded video) → MediaPipe `HandLandmarker` (`numHands: 1`, confidence `0.5`) → 21 3D landmarks → `OneEuroLandmarkFilter`.
2. **Feature Extraction & Inference:** `extractAlphabetFeatures()` produces a `[1, 90]` tensor → `onnxruntime-web` WASM evaluates `alphabet_landmark_model.onnx` across **28 classes (`A–Z`, `DEL`, `SPACE`)**. If ONNX inference throws, `classifyHand()` runs as a fallback.
3. **Policy & Deletion:** `recognitionPolicy.js` checks `confidence >= 0.65`, `margin >= 0.15`, and finger/wrist motion (`MOTION_TRANSITION_THRESHOLD = 0.075`) before advancing the stability counter (`STABLE_FRAMES_STATIC = 4`, `STABLE_FRAMES_DYNAMIC = 2`). `SPACE` appends whitespace; static `DEL` commits are suppressed in `LiveDemo.jsx`, and intentional leftward wrist swipes (`SwipeDeleteDetector`) delete the last character.
4. **Speech Output:** When hands leave the frame for `1200 ms`, the accumulated word is finalized and spoken via browser `window.speechSynthesis`.

### 7.2 Optional Gateway + AI-Service HTTP Flow
1. **Health Probe:** On camera startup, the frontend sends a non-blocking `GET /api/v1/ai/health` probe to display `Backend Ready` vs `Local ONNX Mode`.
2. **AI Proxy (`ai.routes.js`):** Calls to `/api/v1/ai/model-status`, `/predict`, `/predict-sequence`, `/process-frame`, and `/tts` are forwarded over HTTP via `ai.client.js` to FastAPI, preserving the `{success, data}` / `{success, error}` JSON envelope.
3. **Gateway Auth & Error Path:** Request → CORS → rate limiter → validation → JWT `auth` (when protected) → controller → service → Mongoose/HTTP → `ApiResponse` or `errorHandler` (no stack traces exposed to clients).

---

## 8. Deployment & Technology Summary

- **Frontend:** React 18, Vite, Tailwind CSS, MediaPipe Tasks Vision, ONNX Runtime Web (WASM).
- **Gateway:** Node.js, Express, Mongoose (MongoDB Atlas in production; `mongodb-memory-server` fallback in dev), JWT + bcrypt.
- **AI Service:** Python 3.11, FastAPI, Pydantic, TensorFlow/Keras CPU (`alphabet_landmark_model.keras` 90D model + `RuleEngine` fallback).
- **Deploy Artifacts:** `deploy/compose.yaml`, `deploy/deploy.sh`, `deploy/ecosystem.config.js`, `deploy/nginx/`, and GitHub Actions CI (`.github/workflows/ci.yml`).
