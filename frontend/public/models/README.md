# Browser Model & Runtime Assets (`frontend/public/models`)

- `alphabet_landmark_model.onnx` & `alphabet_landmark_labels.json` — Active 28-class (`A–Z`, `DEL`, `SPACE`) 90-feature MLP classifier executed client-side via ONNX Runtime Web (`onnxAlphabetLandmark.js`).
- `mediapipe/` — Pinned local MediaPipe `hand_landmarker.task` and WASM runtime (`vision_wasm_internal.js`, `vision_wasm_internal.wasm`) used by the browser hand-tracking pipeline (`LiveDemo.jsx`).
- `onnxruntime/` — Self-hosted single-threaded ONNX Runtime Web WASM runtime (`ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm`) referenced via `ort.env.wasm.wasmPaths`.

All active inference recognizes static ASL alphabet letters (`A–Z`) plus `DEL` and `SPACE` control signs; no word-level model is bundled here.
