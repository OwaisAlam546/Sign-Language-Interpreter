# SignSpeak AI — FastAPI Inference Microservice

> `backend/ai-service` — the Python AI service in the optional two-service backend
> (`gateway` = Express `:5000`, `ai-service` = FastAPI `:8000`). See
> `backend/docs/ARCHITECTURE.md` for the full system architecture.

> **Note:** In the primary live demo (`frontend/`), landmark tracking and **28-class 90D ONNX inference** run directly in the browser (`alphabet_landmark_model.onnx`). The frontend probes this service asynchronously as an informational status check and does not require it for client-side A–Z translation.

## Why a Separate Python Service?

TensorFlow/Keras inference runs natively in Python, model weights are loaded **once** at startup in FastAPI's lifespan (`ModelManager`), and the Node gateway stays focused on auth, REST CRUD, and database work.

## Run

```bash
cd backend/ai-service
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Health gate: `curl http://localhost:8000/health` → `{"success":true,...}`.

## Endpoints (under `/api/v1`, except `/health` and `/`)

| Method | Route | Body | Returns |
|---|---|---|---|
| GET | `/health` | — | liveness, engine, uptime |
| GET | `/api/v1/model-status` | — | engine, loaded, fallback, `inputMode`, `featureDim`, `labelCount` |
| POST | `/api/v1/predict` | `{landmarks: [[x,y,z]×21], sampleId?, isLeftHand?}` or `{capture: true}` | gesture, confidence, engine, `latencyMs` |
| POST | `/api/v1/process-frame` | `{hands: [[[x,y,z]×21], ...], mirror?}` | per-hand bbox, label, confidence, connections |
| POST | `/api/v1/predict-sequence` | `{frames: [[21×3], …≥2], strategy?: majority\|average, sessionId?, reset?}` | smoothed gesture, `windowSize`, `scoresTop3`, votes |
| POST | `/api/v1/text-to-speech` | `{text, lang?}` | base64 WAV/MP3 blob |

## Active Model & Design Notes

- **Explicit 28-class 90D model (`config.py` + `model_loader.py`):** Defaults to `AI_MODEL_NAME=alphabet_landmark_model.keras` with `alphabet_landmark_labels.json` (**28 classes: `A–Z`, `DEL`, `SPACE`**). `feature_extractor.py` computes the same 90-dimensional landmark feature vector used by the browser ONNX model.
- **No word-recognition model:** Only the static 28-class alphabet/control model is active (`models/archive/signspeak_toy.keras` is retired and filtered out from auto-selection). Word-sign and dual-engine recognition are not present.
- **Graceful degradation:** Missing weights or runtime → deterministic `RuleEngine` (`utils/landmarks.py`); no OpenCV → `SimulatedCamera`; no `gTTS` → synthesized tone WAV.
- **Response envelope:** Mirrors the gateway `{success, data}` / `{success, error: {code, message}}` contract.

## Verified With

```bash
npm test                     # runs scripts/run_smoke.js → python scripts/smoke_test.py (25 checks)
```

`scripts/smoke_test.py` uses self-contained `21×3` reference landmark fixtures (`A`, `B`, `D`) and boots the FastAPI app in-process via `TestClient`, so it passes without requiring gitignored datasets under `data/`.
