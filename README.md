# SignSpeak AI — Real-Time Sign Language Interpreter

A web application that translates static American Sign Language (ASL) fingerspelling and control signs into text and spoken output in real time, using browser-side MediaPipe hand tracking and client-side ONNX Runtime Web inference.

## Current Architecture

SignSpeak AI runs its live sign-recognition pipeline directly in the browser, paired with an optional two-service backend for authentication, history persistence, analytics, and fallback/server inference:

- **Frontend (`frontend/`, React + Vite):**
  - Tracks a single hand (`numHands: 1`) locally via `@mediapipe/tasks-vision` (`HandLandmarker`, 21 3D landmarks smoothed with a 1-Euro filter).
  - Extracts a **90-dimensional geometric feature vector** (`[1, 90]`) in `alphabetLandmarkFeatures.js`.
  - Runs inference locally in WebAssembly via `onnxruntime-web` using `/models/alphabet_landmark_model.onnx` and `/models/alphabet_landmark_labels.json` across **28 classes** (`A–Z`, `DEL`, `SPACE`), with rule-based fallback (`handClassifier.js`) only if ONNX execution errors.
  - Enforces confidence (`>= 0.65`), top-2 margin (`>= 0.15`), finger/wrist transition suppression, and temporal stability (`recognitionPolicy.js`), plus horizontal left-swipe deletion (`SwipeDeleteDetector`) while bypassing static `DEL` commits.
  - Speaks completed words through browser `window.speechSynthesis` after a hands-down pause.
- **API Gateway (`backend/gateway/`, Express on `:5000`, optional for live demo):**
  - JWT authentication with rotating refresh tokens, MongoDB persistence (with automatic in-memory MongoDB fallback in dev when `MONGO_URI` is empty), translation history, user/admin REST endpoints under `/api/v1`, and `/api/v1/ai/*` HTTP proxy routes.
- **AI Inference Service (`backend/ai-service/`, FastAPI on `:8000`, optional for live demo):**
  - Probed asynchronously by the frontend (`/api/v1/ai/health`) for status display only.
  - Serves `/health`, `/api/v1/model-status`, `/api/v1/predict`, `/api/v1/predict-sequence`, `/api/v1/process-frame`, and `/api/v1/text-to-speech`, explicitly loading `models/alphabet_landmark_model.keras` (28-class 90D frame model) with deterministic `RuleEngine` fallback.

## Project Structure

```text
frontend/              → React + Vite SPA, MediaPipe tracking, 90D browser ONNX inference
backend/gateway/       → Express REST API gateway (auth, MongoDB persistence, AI proxy)
backend/ai-service/    → FastAPI microservice (28-class 90D Keras model, rule fallback, TTS)
backend/docs/          → Backend architecture and AI-service documentation
deploy/                → Docker Compose, Nginx, and PM2 deployment configuration
```

## Recognition Scope & Status

- **Active Pipeline:** Single-hand ASL alphabet & control-sign recognition (**28 classes: `A–Z`, `DEL`, `SPACE`**) plus horizontal left-swipe character deletion.
- **Word Recognition:** **Not active.** No word-recognition model or dual-engine pipeline exists in the current working codebase; continuous sentence/word-sign translation is outside the active runtime scope.
- **Datasets:** Training datasets are gitignored due to size; see `backend/ai-service/data/README.md` for regeneration details.

## Team

- Mohammed Owais Alam
- Niranjan M
- Raman Bharadwaj

## Institution

M S Ramaiah College of Arts, Science and Commerce (MSRCASC), Bengaluru — BCA Final Year Project
