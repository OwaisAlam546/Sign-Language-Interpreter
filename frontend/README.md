# SignSpeak AI — Frontend

> **Breaking Communication Barriers Through AI** — Real-Time ASL Alphabet Translator (Final Year Project · BCA VI · Ramaiah College)

React + Vite frontend for real-time ASL fingerspelling translation. Live webcam recognition runs **entirely client-side** in the browser using MediaPipe `HandLandmarker` and ONNX Runtime Web (WASM), while optionally probing the Express Gateway / FastAPI backend for health status.

## Tech

- **Vite + React 18** — component-based SPA with lightweight client routing (`/`, `/analytics`, `/contact`)
- **MediaPipe (`@mediapipe/tasks-vision`)** — local single-hand 21-landmark detection (`numHands: 1`) + 1-Euro smoothing (`oneEuroLandmarks.js`)
- **ONNX Runtime Web (`onnxruntime-web/wasm`)** — browser inference on `alphabet_landmark_model.onnx` (`[1, 90] -> [1, 28]`)
- **Tailwind CSS, GSAP + ScrollTrigger, Lenis, Framer Motion** — styling and motion system

## Run & Verify

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle (dist/)
npm run test       # node scripts/smoke-test.mjs (28-class ONNX & asset verification)
npm run test:dev   # dev & preview browser ONNX runtime verification
```

## Pages & Sections

| Route / Section | Highlights |
|---|---|
| `/` → Hero | Editorial lockup, animated 21-landmark hand canvas, pipeline status chips |
| `/` → Live Demo | Webcam (`getUserMedia`), uploaded video test, and synthetic UI demo (`Try Demo`); client-side 90D ONNX inference across **28 classes (`A–Z`, `DEL`, `SPACE`)**, motion transition suppression, horizontal Left-Swipe Delete (`SwipeDeleteDetector`), browser speech synthesis, and toggleable Developer Diagnostics HUD |
| `/` → How It Works | 6-step pipeline walkthrough (camera → landmarks → 90D ONNX WASM → text/speech) |
| `/` → Supported Gestures | Searchable A–Z + common ASL reference library with hand-landmark previews |
| `/` → Model & Team & ContactCTA | Model card overview, team profiles, navigation CTA |
| `/analytics` | Model evaluation and analytics dashboard (`AnalyticsPage`) |
| `/contact` | Interactive 3D globe contact page (`ContactPage`) |

## Recognition Notes

- **Self-contained browser recognition:** Camera translation does **not** require a running backend gateway or Python service. Backend probing (`/api/v1/ai/health`) is asynchronous and informational only.
- **Active class scope:** Static recognition covers **28 classes (`A–Z`, `DEL`, `SPACE`)** via `alphabet_landmark_model.onnx`, with rule-based fallback (`handClassifier.js`) triggered only if ONNX inference throws. Static `DEL` commits are suppressed in `LiveDemo.jsx` in favor of intentional horizontal left-swipe gestures (`swipeDeleteDetector.js`) to prevent accidental deletions.
- **No word-sign model:** No word-level or dual-hand sequence model is active in the browser pipeline.

## Folder Structure

```text
src/
├── components/     # HandOverlay, HandSkeleton, Navbar, Background, Reveal, Cursor, etc.
├── context/        # RouterContext, ThemeContext
├── sections/       # Hero, LiveDemo, HowItWorks, SupportedGestures, Model, Team, ContactCTA,
│                   # AnalyticsPage, ContactPage (via analytics/SpinningGlobe.jsx), Footer
└── lib/            # alphabetLandmarkFeatures.js, onnxAlphabetLandmark.js, recognitionPolicy.js,
                    # swipeDeleteDetector.js, oneEuroLandmarks.js, handClassifier.js, data.js, analyticsData.js
```
