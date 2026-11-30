# SignSpeak AI — FastAPI Inference Microservice

> `backend/ai-service` — the Python AI service in the two-service backend.
> Gateway = Express `:5000` (auth + CRUD + Mongo), this = FastAPI `:8000`
> (optional server-side gesture inference + TTS). The frontend probes
> `/api/v1/ai/health` asynchronously as an informational status check, while
> primary live webcam recognition runs client-side via `alphabet_landmark_model.onnx`.

## Run It

```bash
cd backend/ai-service
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt        # Windows (git-bash: .venv/Scripts/pip)
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Open http://localhost:8000/api/docs for the interactive Swagger UI,
or hit the endpoints directly (see table below).

Verify: `npm test` (cross-platform launcher `scripts/run_smoke.js`) or
`python scripts/smoke_test.py` directly (**25 checks**, self-contained fixtures).

---

## Endpoints

| Method | Path                       | Purpose                                                      |
| ------ | -------------------------- | ------------------------------------------------------------ |
| GET    | `/health`                  | liveness + engine info                                       |
| POST   | `/api/v1/predict`          | one hand (`21×3` landmarks, `isLeftHand?`) → one gesture     |
| POST   | `/api/v1/process-frame`    | full hand pipeline: landmarks → skeleton, bbox, predictions  |
| POST   | `/api/v1/predict-sequence` | `N` frames (`2..120`) → smoothed vote (`majority`/`average`) |
| GET    | `/api/v1/model-status`     | active model metadata, input/output shapes, or fallback state|
| POST   | `/api/v1/text-to-speech`   | text → base64 audio (WAV tone / gTTS MP3)                    |

**Request shapes**

- `POST /api/v1/predict` — `{"landmarks": [[x,y,z] × 21], "capture": false, "sampleId": "...", "isLeftHand": false}`
  (send `{"capture": true}` instead to pull a frame from `CameraManager` —
  falls back to `SimulatedCamera` when OpenCV is absent).
- `POST /api/v1/predict-sequence` — `{"frames": [[[x,y,z] × 21] × 2..120], "strategy": "majority|average", "sessionId": "...", "reset": false}`
- `POST /api/v1/text-to-speech` — `{"text": "hello", "lang": "en"}`

Every response uses the same envelope as the gateway:
`{"success": true, "data": …}` / `{"success": false, "error": {"code", "message"}}`.
Error codes: `INVALID_LANDMARKS`, `NO_FRAMES`, `SEQUENCE_TOO_SHORT`,
`EMPTY_TEXT`, `MODEL_LOAD_FAILED`, `VALIDATION_ERROR`, `NOT_FOUND`.

---

## Package Layout

```text
ai-service/
├─ app/
│  ├─ main.py                  # app factory: middleware, exception handlers,
│  │                           # lifespan (model/camera/TTS singletons), routes
│  ├─ config.py                # Settings from .env (default AI_MODEL_NAME=alphabet_landmark_model.keras)
│  ├─ logging.py               # console logging + per-request access log
│  ├─ schemas.py               # Pydantic request models (shape validation)
│  ├─ routers/
│  │  ├─ health.py             # GET /health, GET /
│  │  ├─ predict.py            # POST /api/v1/predict
│  │  ├─ predict_sequence.py   # POST /api/v1/predict-sequence
│  │  ├─ process_frame.py      # POST /api/v1/process-frame
│  │  ├─ model_status.py       # GET /api/v1/model-status
│  │  └─ tts.py                # POST /api/v1/text-to-speech
│  ├─ services/
│  │  ├─ feature_extractor.py  # 90-feature landmark extractor (parity with browser ONNX)
│  │  ├─ model_loader.py       # Explicit KerasEngine loader (90D/63D) + RuleEngine fallback
│  │  ├─ prediction_pipeline.py# threshold, unknown detection, EMA smoothing, buffering
│  │  ├─ prediction_service.py # single-frame, sequence-vote, and session orchestration
│  │  ├─ sequence_buffer.py    # FrameBuffer, SequenceBuffer, SequenceSessionManager
│  │  ├─ camera_manager.py     # OpenCV webcam ⇄ simulated camera
│  │  └─ tts_service.py        # tone WAV (offline) ⇄ gTTS MP3
│  └─ utils/
│     ├─ envelope.py           # ApiError + {success, error} builders
│     ├─ landmarks.py          # 21-point geometry: classify() + generate_hand()
│     └─ vocabulary.py         # A–Z letter typing + optional vocabulary metadata
├─ models/
│  ├─ alphabet_landmark_model.keras   # Active 28-class 90D frame model
│  ├─ alphabet_landmark_labels.json   # A–Z, DEL, SPACE
│  ├─ alphabet_landmark_model.onnx    # Matching ONNX export
│  ├─ archive/                        # Retired 27-class toy LSTM (signspeak_toy.keras)
│  └─ backup_26class/                 # Earlier 26-class checkpoint
├─ scripts/
│  ├─ smoke_test.py                   # 25-check dataset-independent endpoint suite
│  └─ evaluate_alphabet_landmark_model.py / prepare_* / train_* / export_*
├─ requirements.txt
└─ .env.example
```

**Graceful degradation:** no camera → `SimulatedCamera`, no trained weights / runtime → deterministic `RuleEngine`, no `gTTS` → offline WAV tone synthesis.

## Active Inference Pipeline (`prediction_pipeline.py` & `model_loader.py`)

With default settings (`AI_MODEL_NAME=alphabet_landmark_model.keras`), `ModelManager` loads the **28-class 90D frame model** (`inputMode: "frame"`, `featureDim: 90`, labels `A–Z`, `DEL`, `SPACE`):

1. **Single-frame (`/api/v1/predict`):** `21×3` landmarks → `extract_alphabet_features()` (`[1, 90]`) → `KerasEngine.classify()` → softmax class + confidence (`RuleEngine` fallback when no weights are loaded).
2. **Sequence (`/api/v1/predict-sequence`):** Frames → `SequenceBuffer` (`window=12`) → `KerasEngine.predict_window()` soft-votes per-frame 90D probabilities across the clip → `_decide()` (`AI_CONFIDENCE_THRESHOLD = 0.55`, `margin_threshold = 0.12`) → `_apply_gates()` (`display_threshold = 0.75`), returning `gesture` or `UNKNOWN`/`NONE`.

**Alphabet-only scope:** No word-recognition model is active in `models/` (`signspeak_toy.keras` is archived in `models/archive/` and skipped by `ModelManager`).
