# Model Artifacts (`backend/ai-service/models`)

`ModelManager` (`app/services/model_loader.py`) loads one explicitly configured Keras model (`.keras` or `.h5`) at startup rather than blindly picking arbitrary files:

1. `AI_MODEL_PATH` (if set in environment / `.env`)
2. `AI_MODEL_NAME` inside `AI_MODEL_DIR` (defaults to `alphabet_landmark_model.keras`)
3. Fallback default: `models/alphabet_landmark_model.keras`, or the first valid non-toy/non-LSTM `.keras`/`.h5` candidate in `models/`

## Current Active Artifacts

- `alphabet_landmark_model.keras` — **28-class 90-feature frame classifier** (`A–Z`, `DEL`, `SPACE`), paired with `alphabet_landmark_labels.json` (and `alphabet_landmark_model_labels.json`).
- `alphabet_landmark_model.onnx` — Matching ONNX export synchronized to `frontend/public/models/alphabet_landmark_model.onnx` for browser WASM inference.
- `hand_landmarker.task` — MediaPipe HandLandmarker model asset.

## Archived / Historical Artifacts

- `archive/signspeak_toy.keras` & `archive/signspeak_toy_labels.json` — Retired early 27-class sequence LSTM prototype (explicitly excluded from active serving).
- `backup_26class/` — Earlier 26-class (`A–Z`) landmark model checkpoint kept for reference.

## Fallback Behavior

If the configured `.keras`/`.h5` file is missing, fails input/label contract validation, or TensorFlow/Keras is unavailable, `ModelManager` falls back cleanly to the deterministic 21-landmark geometric `RuleEngine` (`app/utils/landmarks.py`), reporting `engine: "rule"` and `fallback: true` on `/api/v1/model-status`.
