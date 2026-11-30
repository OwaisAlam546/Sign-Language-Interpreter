# Changelog

This file records the sign-recognition engineering history and current state of this repository. Dates refer to local project dates.

---

## Current Restored State (Option B Baseline & Repository Remediation)

- **Active recognition scope:** Single-hand static ASL Alphabet + control-sign pipeline (**28 classes: `A–Z`, `DEL`, `SPACE`**) powered client-side in the browser by MediaPipe `HandLandmarker` (`numHands: 1`), 90D geometric feature extraction (`alphabetLandmarkFeatures.js`), and `onnxruntime-web` WASM (`alphabet_landmark_model.onnx`).
- **Removed experimental extensions:** Removed all WLASL word-recognition model artifacts (`wlasl100_gru_25class.onnx`), dual-hand word buffering, `PoseLandmarker` integration, animated word dictionary assets, and the 3-mode `"Live Dual-Engine Recognition"` UI, restoring the pre-WLASL single-Alphabet `"Live Recognition"` interface in `frontend/src/sections/LiveDemo.jsx` and `HandOverlay.jsx`.
- **Repository remediation (Phases 1–2):**
  - **Phase 1:** Removed `project-report/` and `scratch/` from Git tracking (`git rm -r --cached`) and ignored `project-report/` alongside `scratch/` in `.gitignore`, preserving all local files.
  - **Phase 2:** Updated `backend/ai-service/scripts/smoke_test.py` to use self-contained `21×3` reference landmark fixtures (`A`, `B`, `D`) instead of gitignored `data/asl_X.npy` / `asl_y.npy`, enabling the 25-check FastAPI smoke suite to pass in CI without local training datasets.

---

## Pre-WLASL Alphabet & Backend Hardening (Preserved Milestones)

- **Browser 90D ONNX Primary Inference & Server LSTM Archival:**
  - Replaced live server `/predict-sequence` inference calls with client-side 90D ONNX Runtime Web inference (`alphabet_landmark_model.onnx`), leaving backend health probing asynchronous and informational only.
  - Archived the early 27-class sequence LSTM prototype (`signspeak_toy.keras`) under `backend/ai-service/models/archive/` and updated FastAPI (`model_loader.py`, `config.py`, `feature_extractor.py`) to explicitly load `alphabet_landmark_model.keras` (90D frame model) with `RuleEngine` fallback.
  - Added 1-Euro landmark smoothing (`oneEuroLandmarks.js`), confidence (`>= 0.65`) and top-2 margin (`>= 0.15`) gates, finger/wrist transition suppression (`recognitionPolicy.js`), and Developer Diagnostics HUD telemetry.
- **Expansion to 28 Classes (`A–Z + DEL + SPACE`) & Real-Time Left-Swipe Delete:**
  - Expanded the 90D Alphabet model and label maps to 28 classes (`A–Z`, `DEL`, `SPACE`) with DEL orientation augmentation and `M`/`N` disambiguation samples.
  - Integrated `SwipeDeleteDetector` (`frontend/src/lib/swipeDeleteDetector.js`) for horizontal leftward-swipe character deletion while suppressing static `DEL` pose commits to prevent accidental deletions.

---

## Historical — 2026-08-30 — Server-LSTM Remediation (Superseded)

- Replaced the original 9-rule browser geometry classifier (`A`, `B`, `D`, `L`, `O`, `V`, `U`, `3`, `4`) with 12-frame requests to the gateway's server TensorFlow sequence-model endpoint (`signspeak_toy.keras`, 27 labels), added the Vite dev proxy, stability/neutral-pose gates, wrapping output chips, label collision avoidance, and NaN/Inf input validation. *(Browser live inference was later migrated to client-side 90D ONNX Runtime Web, and `signspeak_toy.keras` was archived.)*

## Historical — 2026-08-30 — Initial Baseline Audit (Superseded)

- Documented limitations of the initial prototype: nine-rule browser classification decoupled from the 27-label toy LSTM (`A–Z` + synthetic `HELLO`), rapid 3-frame commits without neutral re-arming, stale UI prediction display after tracking loss, overlapping overlay chips, and unverified static frontend metrics.
