// MediaPipe detects landmarks; the trained server model supplies every label.
import { memo, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FiCamera, FiRepeat, FiSliders, FiX } from 'react-icons/fi';
import HandOverlay from '../components/HandOverlay.jsx';
import SectionHeading from '../components/SectionHeading.jsx';
import Reveal from '../components/Reveal.jsx';
import { Particles } from '../components/Background.jsx';
import { bboxOf, classifyHand, classifySequence } from '../lib/handClassifier.js';
import { WORDS } from '../lib/data.js';
import {
  computeWindowMotion,
  isAcceptedPrediction,
  MOTION_TRANSITION_THRESHOLD,
  MIN_RECOGNITION_CONFIDENCE,
  MIN_TOP2_MARGIN,
  STABLE_FRAMES_DYNAMIC,
  STABLE_FRAMES_STATIC,
} from '../lib/recognitionPolicy.js';
import { OneEuroLandmarkFilter } from '../lib/oneEuroLandmarks.js';
import { SwipeDeleteDetector } from '../lib/swipeDeleteDetector.js';
import { resolveAiApiBase } from '../lib/apiBase.js';

let onnxModPromise;
function getOnnxModule() {
  onnxModPromise ||= import('../lib/onnxAlphabetLandmark.js');
  return onnxModPromise;
}

const WASM_URL = '/models/mediapipe';
const MODEL_URL = '/models/mediapipe/hand_landmarker.task';

let visionTasksPromise;
async function createHandLandmarker() {
  visionTasksPromise ||= import('@mediapipe/tasks-vision');
  const { FilesetResolver, HandLandmarker } = await visionTasksPromise;
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODEL_URL },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}
const API_BASE = resolveAiApiBase();
const STATUS_TIMEOUT_MS = 2500;
const WINDOW = 12, SAMPLE_MS = 66, DETECT_INTERVAL_MS = 66, MIN_CONFIDENCE = 0.78, STABLE_PREDICTIONS = 5, NEUTRAL_PREDICTIONS = 3, WORD_PAUSE_MS = 2500;
const LOCAL_SCORE_WINDOW = 8, LOCAL_COMMIT_STREAK = 10, LOCAL_COMMIT_CONFIDENCE = 0.78;

const WORD_BY_SPELLING = new Map(WORDS.map((word) => [word.pose.filter((letter) => /^[A-Z]$/.test(letter)).join(''), word.name]));

function resolveSpelledText(value) {
  const raw = String(value || '').trim().toUpperCase();
  return WORD_BY_SPELLING.get(raw) || raw;
}

function getValidGesture(label, wordLabels = new Set()) {
  if (!label || typeof label !== 'string') return null;
  const trimmed = label.trim();
  const upper = trimmed.toUpperCase();
  if (/^[A-Z]$/.test(upper)) return upper;
  if (upper === 'DEL' || upper === 'SPACE') return upper;
  if (/^[A-Z]+$/.test(upper) && wordLabels.has(upper)) return upper;
  return null;
}

async function safeJson(res) {
  try {
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function ConfBar({ value }) {
  return (
    <motion.div
      className="h-full rounded-full bg-gradient-to-r from-[#00D9FF] via-[#83E8F5] to-[#168BFF]"
      initial={{ width: '0%' }}
      animate={{ width: `${Math.round(value * 100)}%` }}
      transition={{ duration: 0.25 }}
    />
  );
}

const toHand = (landmarks) => landmarks.map(({ x, y, z = 0 }) => [x, y, z]);

function speak(text) {
  if (window.speechSynthesis && text) {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.toLowerCase()));
  }
}

function logSessionPrediction(entry) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const raw = window.sessionStorage.getItem('signspeak_live_session');
    const records = raw ? JSON.parse(raw) : [];
    records.push({
      ts: Date.now(),
      label: String(entry?.label || '').toUpperCase(),
      confidence: Number(entry?.confidence || 0),
      latencyMs: Math.round(Number(entry?.latencyMs || 0)),
      handsCount: Number(entry?.handsCount || 1),
      status: entry?.status === 'committed' ? 'committed' : 'rejected',
    });
    if (records.length > 200) records.splice(0, records.length - 200);
    window.sessionStorage.setItem('signspeak_live_session', JSON.stringify(records));
  } catch {
    /* ignore session logging errors */
  }
}

export default function LiveDemo() {
  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const videoUrlRef = useRef(null);
  const fileInputRef = useRef(null);
  const lastDetectRef = useRef(0);
  const handsRef = useRef(0);
  const landmarkFilterRef = useRef(new OneEuroLandmarkFilter());

  const framesRef = useRef([]);
  const secFramesRef = useRef([]);
  const frameTimesRef = useRef([]);
  const lastSampleRef = useRef(0);
  const busyRef = useRef(false);
  const versionRef = useRef(0);
  const primaryRef = useRef(null);
  const idleTimerRef = useRef(null);
  const recRef = useRef('');
  const lastUiLabelRef = useRef('');
  const recognizedLabelRef = useRef('');
  const recognizedConfidenceRef = useRef(0);
  const localPredictionHistoryRef = useRef([]);
  const localModelFailedRef = useRef(false);
  const demoTimerRef = useRef(null);
  const probeControllerRef = useRef(null);
  const speakingTimerRef = useRef(null);
  const wordLabelsRef = useRef(new Set());

  const stateRef = useRef({ candidate: '', count: 0, neutral: 0, armed: true, last: '' });
  const swipeDetectorRef = useRef(new SwipeDeleteDetector());
  const swipeSuppressionRef = useRef(0);

  const [run, setRun] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [camError, setCamError] = useState(false);
  const [trackerReady, setTrackerReady] = useState(false);
  const [serviceState, setServiceState] = useState('idle');
  const [serviceError, setServiceError] = useState('');
  const [mirror, setMirror] = useState(true);
  const mirrorRef = useRef(mirror);
  useEffect(() => { mirrorRef.current = mirror; }, [mirror]);

  const [rec, setRec] = useState('');
  const [words, setWords] = useState([]);
  const [gesture, setGesture] = useState('');
  const [recognitionState, setRecognitionState] = useState('standby');
  const [statusMessage, setStatusMessage] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const showDiagnosticsRef = useRef(showDiagnostics);
  const diagLastUpdateRef = useRef(0);
  useEffect(() => {
    showDiagnosticsRef.current = showDiagnostics;
  }, [showDiagnostics]);
  const [diagInfo, setDiagInfo] = useState({
    engine: 'ONNX Runtime Web (WASM)',
    modelName: 'alphabet_landmark_model.onnx',
    topLetter: '–',
    confidence: 0,
    top2Conf: 0,
    margin: 0,
    delProb: 0,
    mProb: 0,
    nProb: 0,
    stableCount: 0,
    isAccepted: false,
    state: 'Standby',
    rejectionReason: 'None',
    top5: [],
    landmarkQuality: 'No Hand Detected',
    fingerMotion: 0,
    swipeInfo: {
      status: 'IDLE',
      wristPosition: { x: 0, y: 0, userX: 0 },
      normDeltaX: 0,
      normDeltaY: 0,
      velocity: 0,
      direction: 'NONE',
      reason: 'Awaiting hand',
      inCooldown: false,
      consumed: false,
      candidate: false,
      palmScale: 0.04,
    },
  });
  const [hands, setHands] = useState(0);
  const [fps, setFps] = useState(0);
  const [conf, setConf] = useState(0);
  const [latency, setLatency] = useState('–');
  const [speaking, setSpeaking] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [videoMode, setVideoMode] = useState(false);
  const [videoSize, setVideoSize] = useState({ width: 640, height: 480 });
  const [backendStatus, setBackendStatus] = useState('checking');
  const [onnxStatus, setOnnxStatus] = useState('standby');

  const probeBackend = async () => {
    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS);
    try {
      const statusResponse = await fetch(`${API_BASE}/model-status`, { signal: controller.signal });
      const data = await statusResponse.json().catch(() => null);
      if (statusResponse.ok && Boolean(data?.success && data?.data)) {
        setBackendStatus('available');
      } else {
        setBackendStatus('offline');
      }
    } catch {
      if (!controller.signal.aborted) {
        setBackendStatus('offline');
      }
    } finally {
      clearTimeout(timeout);
    }
  };

  const clearIdle = () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
  };

  const finishWord = () => {
    if (idleTimerRef.current) return;
    idleTimerRef.current = setTimeout(() => {
      const spelled = recRef.current;
      const trimmed = spelled.trim();
      if (trimmed) {
        const word = resolveSpelledText(trimmed);
        setWords((items) => [...items, word]);
        speak(word);
        setSpeaking(true);
        if (speakingTimerRef.current) clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = setTimeout(() => setSpeaking(false), 1200);
        recRef.current = '';
        setRec('');
      }
      stateRef.current.last = '';
      idleTimerRef.current = null;
    }, WORD_PAUSE_MS);
  };

  const resetPrediction = (noHand = false) => {
    recognizedLabelRef.current = '';
    recognizedConfidenceRef.current = 0;
    if (noHand) {
      swipeDetectorRef.current?.reset();
      setGesture('');
      setConf(0);
      setStatusMessage('');
      setRecognitionState('standby');
      lastUiLabelRef.current = '';
      localPredictionHistoryRef.current = [];
      stateRef.current.localCandidate = '';
      stateRef.current.localStreak = 0;
      stateRef.current.last = '';
      setDiagInfo((prev) => ({
        ...prev,
        state: 'Standby',
        rejectionReason: 'No Hand Detected',
        landmarkQuality: 'No Hand in View',
        swipeInfo: swipeDetectorRef.current?.getDiagnostics(),
      }));
    }
    const state = stateRef.current;
    state.candidate = '';
    state.count = 0;
    state.neutral += 1;
    if (state.neutral >= 4 || noHand) {
      state.armed = true;
      state.last = '';
      if (!noHand && state.neutral >= 4) {
        setGesture('');
        lastUiLabelRef.current = '';
      }
    }
    if (noHand) finishWord();
  };

  const acceptPrediction = (data) => {
    const wordLabels = wordLabelsRef.current;
    const label = getValidGesture(data?.gesture, wordLabels);
    const valid = isAcceptedPrediction({
      gesture: label,
      confidence: data?.confidence,
      margin: data?.margin ?? 1.0,
      displayed: data?.displayed,
      serviceState,
      wordLabels,
    });
    if (!valid) {
      logSessionPrediction({
        label: data?.gesture || 'UNKNOWN',
        confidence: data?.confidence,
        latencyMs: data?.latencyMs,
        handsCount: handsRef.current || 1,
        status: 'rejected',
      });
      setStatusMessage('Uncertain – Adjust your hand position');
      setRecognitionState('uncertain');
      setGesture('');
      lastUiLabelRef.current = '';
      resetPrediction();
      return;
    }
    clearIdle();

    recognizedLabelRef.current = label;
    recognizedConfidenceRef.current = data.confidence;
    setConf(data.confidence);
    setLatency(`${Math.round(data.latencyMs || 0)}ms`);

    const isWord = wordLabels.has(label);
    const isDynamic = label === 'J' || label === 'Z';
    const isMoving = Boolean(data?.isMoving);

    // Maintain recent predictions rolling window history
    const history = localPredictionHistoryRef.current;
    history.push({ label, confidence: data.confidence, isMoving, time: performance.now() });
    if (history.length > 8) history.shift();

    const isTransitioning = !isDynamic && (isMoving || (history.length >= 3 && history.slice(-3).some((h) => h.isMoving)));

    const state = stateRef.current;
    state.neutral = 0;

    if (isTransitioning) {
      state.count = 0;
      state.candidate = '';
      setStatusMessage('Transitioning – Hold sign steady');
      setRecognitionState('transitioning');
      setGesture('');
      lastUiLabelRef.current = '';
      return;
    }

    if (state.candidate === label) {
      state.count += 1;
    } else {
      state.candidate = label;
      state.count = 1;
      if (label !== state.last) state.armed = true;
    }

    // Display smoothing: update visible gesture preview only when candidate has held for >= 2 frames
    if (state.count >= 2 || label === state.last) {
      setStatusMessage('');
      setRecognitionState('stable');
      if (lastUiLabelRef.current !== label) {
        lastUiLabelRef.current = label;
        setGesture(label);
      }
    }

    const requiredStable = isDynamic ? STABLE_FRAMES_DYNAMIC : isWord ? 2 : STABLE_FRAMES_STATIC;
    const now = performance.now();
    const canRepeatStaticLetter =
      !state.armed &&
      label === state.last &&
      /^[A-Z]$/.test(label) &&
      state.lastCommittedAt > 0 &&
      now - state.lastCommittedAt >= 1500;

    // Commit if armed & stable for a new gesture, or after holding the same static letter for >= 1.5s
    if ((state.armed && state.count >= requiredStable && label !== state.last) || canRepeatStaticLetter) {
      logSessionPrediction({
        label,
        confidence: data?.confidence,
        latencyMs: data?.latencyMs,
        handsCount: handsRef.current || 1,
        status: 'committed',
      });
      setRecognitionState('committed');
      if (isWord) {
        const flushed = recRef.current;
        recRef.current = '';
        setRec('');
        setWords((items) => (flushed ? [...items, flushed, label] : [...items, label]));
        speak(label);
        setSpeaking(true);
        if (speakingTimerRef.current) clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = setTimeout(() => setSpeaking(false), 1200);
      } else if (label === 'SPACE') {
        if (recRef.current.length > 0 && !recRef.current.endsWith(' ')) {
          recRef.current += ' ';
          setRec(recRef.current);
        }
      } else if (label === 'DEL') {
        // Disabled: Deletion is handled exclusively by the real-time left-swipe gesture detector.
        // Static DEL pose commits are bypassed to eliminate false-positive deletions.
      } else if (/^[A-Z]$/.test(label)) {
        recRef.current += label;
        setRec(recRef.current);
      }
      state.last = label;
      state.lastCommittedAt = now;
      state.armed = false;
      state.count = 0;
      stateRef.current.localStreak = 0;
    }
  };

  const predict = async (frames, secondaryFrames, version, frameTimes) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const startTime = performance.now();
    try {
      if (performance.now() < swipeSuppressionRef.current) {
        setRecognitionState('transitioning');
        setStatusMessage('Swipe Delete – Resuming recognition');
        return;
      }

      const motion = computeWindowMotion(frames);
      const lastFrame = frames[frames.length - 1];
      if (!lastFrame || lastFrame.length < 21) {
        resetPrediction();
        return;
      }

      const isLeftHand = Boolean(primaryRef.current?.isLeftHand);

      // Evaluate sequence for dynamic signs (J, Z)
      const seqResult = classifySequence(frames, secondaryFrames);
      let result = null;
      let onnxResult = null;

      if (seqResult && ['J', 'Z'].includes(seqResult.gesture) && seqResult.displayed) {
        result = {
          ...seqResult,
          margin: 0.85,
          rawWinner: seqResult.gesture,
          rawConfidence: seqResult.confidence || 0.94,
          top5: [{ label: seqResult.gesture, score: seqResult.confidence || 0.94 }],
          isAccepted: true,
          source: 'sequence-engine',
        };
      } else {
        // PRIMARY CLIENT PATH: 90-feature ONNX model (alphabet_landmark_model.onnx)
        try {
          const { inferAlphabetLandmark } = await getOnnxModule();
          onnxResult = await inferAlphabetLandmark(lastFrame, isLeftHand);
          if (onnxResult) {
            result = {
              gesture: onnxResult.gesture,
              confidence: onnxResult.confidence,
              margin: onnxResult.margin,
              rawWinner: onnxResult.rawWinner,
              rawConfidence: onnxResult.rawConfidence,
              top5: onnxResult.top5,
              scores: onnxResult.scores,
              isAccepted: onnxResult.isAccepted,
              source: 'onnx-90d',
              type: 'letter',
            };
          }
        } catch (onnxErr) {
          console.warn('Local ONNX inference error, checking fallback:', onnxErr);
          const lms = lastFrame.map(([x, y, z]) => ({ x, y, z }));
          const staticResult = classifyHand(lms);
          if (staticResult && staticResult.gesture !== 'UNKNOWN') {
            const fallbackAccepted = isAcceptedPrediction({
              gesture: staticResult.gesture,
              confidence: staticResult.confidence,
              margin: 0.5,
              serviceState: 'local',
            });
            result = {
              gesture: fallbackAccepted ? staticResult.gesture : 'UNKNOWN',
              confidence: staticResult.confidence,
              margin: 0.5,
              rawWinner: staticResult.gesture,
              rawConfidence: staticResult.confidence,
              top5: [{ label: staticResult.gesture, score: staticResult.confidence }],
              isAccepted: fallbackAccepted,
              source: 'rule-fallback',
              type: staticResult.type,
            };
          } else if (seqResult && seqResult.gesture !== 'UNKNOWN' && seqResult.displayed) {
            result = {
              ...seqResult,
              margin: 0.5,
              rawWinner: seqResult.gesture,
              rawConfidence: seqResult.confidence || 0.8,
              top5: [{ label: seqResult.gesture, score: seqResult.confidence || 0.8 }],
              isAccepted: true,
              source: 'sequence-engine',
            };
          }
        }
      }

      if (version !== versionRef.current) return;

      const latencyMs = performance.now() - startTime;
      const topCand = result?.rawWinner || result?.gesture || '–';
      const candConf = result?.rawConfidence ?? result?.confidence ?? 0;
      const candMargin = result?.margin ?? 0;
      const isMoving = motion.isMoving;

      let currentSubState = 'Detecting';
      let rejectionReason = 'None (Accepted)';

      if (isMoving) {
        currentSubState = 'Transitioning';
        rejectionReason = `Hand in Motion (${motion.fingerMotion.toFixed(3)} > ${MOTION_TRANSITION_THRESHOLD})`;
      } else if (!result || result.gesture === 'UNKNOWN' || result.isAccepted === false) {
        currentSubState = 'Uncertain';
        rejectionReason = candConf < MIN_RECOGNITION_CONFIDENCE
          ? `Low Confidence (${(candConf * 100).toFixed(1)}% < ${(MIN_RECOGNITION_CONFIDENCE * 100).toFixed(0)}%)`
          : `Ambiguous Margin (${(candMargin * 100).toFixed(1)}% < ${(MIN_TOP2_MARGIN * 100).toFixed(0)}%)`;
      } else if (stateRef.current.count >= 2) {
        currentSubState = 'Stable';
      }

      const delProb = result?.scores?.['DEL'] ?? 0;
      const mProb = result?.scores?.['M'] ?? 0;
      const nProb = result?.scores?.['N'] ?? 0;
      const top2Conf = result?.top5?.[1]?.score ?? 0;
      const stableCount = stateRef.current.count;
      const isAccepted = Boolean(result?.isAccepted && !isMoving);

      const perfNow = performance.now();
      if (showDiagnosticsRef.current && perfNow - diagLastUpdateRef.current >= 120) {
        diagLastUpdateRef.current = perfNow;
        setDiagInfo({
          engine: result?.source === 'onnx-90d' ? 'ONNX Runtime Web (WASM)' : (result?.source || 'Standby'),
          modelName: result?.source === 'onnx-90d' ? 'alphabet_landmark_model.onnx' : (result?.source === 'sequence-engine' ? 'Dynamic J/Z Engine' : (result ? 'Fallback Classifier' : 'alphabet_landmark_model.onnx')),
          topLetter: topCand,
          confidence: candConf,
          top2Conf,
          margin: candMargin,
          delProb,
          mProb,
          nProb,
          stableCount,
          isAccepted,
          state: currentSubState,
          rejectionReason,
          top5: result?.top5 || [],
          landmarkQuality: `OK (Hand: ${isLeftHand ? 'Left' : 'Right'})`,
          fingerMotion: motion.fingerMotion,
          swipeInfo: swipeDetectorRef.current?.getDiagnostics(),
        });
      }

      // 1. Transition Handling: actively moving hand
      if (isMoving) {
        setRecognitionState('transitioning');
        setStatusMessage('Transitioning – Hold sign steady');
        setGesture('');
        lastUiLabelRef.current = '';
        stateRef.current.candidate = '';
        stateRef.current.count = 0;
        return;
      }

      // 2. Uncertainty Handling: low confidence or ambiguous margin
      if (!result || result.gesture === 'UNKNOWN' || result.isAccepted === false) {
        setRecognitionState('uncertain');
        setStatusMessage('Uncertain – Adjust your hand position');
        setGesture('');
        lastUiLabelRef.current = '';
        stateRef.current.candidate = '';
        stateRef.current.count = 0;
        return;
      }

      // 3. Accepted Prediction
      acceptPrediction({
        gesture: result.gesture,
        confidence: result.confidence,
        margin: result.margin,
        latencyMs,
        source: result.source,
        displayed: true,
        isMoving: false,
        fingerMotion: motion.fingerMotion,
      });
      return;
    } catch (error) {
      if (version === versionRef.current) {
        localModelFailedRef.current = true;
        setServiceState('error');
        setOnnxStatus('error');
        const detail = error?.message ? ` (${error.message.slice(0, 160)})` : '';
        setServiceError(`The local alphabet model could not be loaded. Hand tracking is active, but translation is paused.${detail}`);
        resetPrediction();
      }
    } finally {
      busyRef.current = false;
    }
  };

  const stopRun = () => {
    if (demoTimerRef.current) clearInterval(demoTimerRef.current);
    demoTimerRef.current = null;
    localModelFailedRef.current = false;
    versionRef.current += 1;
    clearIdle();
    recognizedLabelRef.current = '';
    recognizedConfidenceRef.current = 0;
    setDemoMode(false);
    setVideoMode(false);
    setRun(false);
    setCamOn(false);
    setTrackerReady(false);
    setServiceState('idle');
    setGesture('');
    lastUiLabelRef.current = '';
    setConf(0);
    handsRef.current = 0;
    setHands(0);
    setLatency('–');
    setRec('');
    setWords([]);
    setSpeaking(false);
    recRef.current = '';
    framesRef.current = [];
    secFramesRef.current = [];
    frameTimesRef.current = [];
    localPredictionHistoryRef.current = [];
    landmarkFilterRef.current.reset();
    swipeDetectorRef.current?.reset();
    swipeSuppressionRef.current = 0;
    primaryRef.current = null;
    stateRef.current = { candidate: '', count: 0, neutral: 0, armed: true, last: '' };
    window.speechSynthesis?.cancel();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.onloadeddata = null;
      videoRef.current.onerror = null;
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    videoUrlRef.current = null;
    try {
      landmarkerRef.current?.close();
    } catch {
      /* already closed */
    }
    landmarkerRef.current = null;
  };

  const startDemo = () => {
    stopRun();
    setDemoMode(true);
    setCamError(false);
    setRun(true);
    setServiceState('local');
    setOnnxStatus('ready');
    setServiceError('');
    setHands(1);
    setFps(30);
    setLatency('0ms');
    const letters = ['A', 'B', 'C', 'L', 'O'];
    let index = 0;
    const show = () => {
      const next = letters[index % letters.length];
      index += 1;
      setGesture(next);
      setConf(0.99);
      setRec(next);
      logSessionPrediction({
        label: next,
        confidence: 0.99,
        latencyMs: 12,
        handsCount: 1,
        status: 'committed',
      });
    };
    show();
    demoTimerRef.current = setInterval(show, 1600);
  };

  const startVideoTest = async (file) => {
    if (!file) return;
    stopRun();
    const version = versionRef.current + 1;
    versionRef.current = version;
    wordLabelsRef.current = new Set();
    setVideoMode(true);
    setRun(true);
    setCamError(false);
    setServiceError('');
    setServiceState('local');
    setOnnxStatus('ready');
    try {
      const url = URL.createObjectURL(file);
      videoUrlRef.current = url;
      const video = videoRef.current;
      video.srcObject = null;
      video.src = url;
      video.load();
      await new Promise((resolve, reject) => {
        video.onloadeddata = () => {
          video.onloadeddata = null;
          video.onerror = null;
          resolve();
        };
        video.onerror = () => {
          video.onloadeddata = null;
          video.onerror = null;
          reject(new Error('The selected video could not be decoded.'));
        };
      });
      setVideoSize({ width: video.videoWidth || 640, height: video.videoHeight || 480 });
      await video.play();
      const landmarker = await createHandLandmarker();
      if (version !== versionRef.current) {
        landmarker.close();
        return;
      }
      landmarkerRef.current = landmarker;
      setCamOn(true);
      setTrackerReady(true);
    } catch (error) {
      if (version !== versionRef.current) return;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) {
        videoRef.current.onloadeddata = null;
        videoRef.current.onerror = null;
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
      setVideoMode(false);
      setRun(false);
      setCamOn(false);
      setTrackerReady(false);
      setServiceState('local');
      setServiceError(error.message || 'Unable to process this video.');
      setCamError(true);
    }
  };

  const startPipeline = async () => {
    stopRun();
    const version = versionRef.current + 1;
    versionRef.current = version;
    setRun(true);
    setCamError(false);
    setServiceError('');
    setServiceState('local');
    wordLabelsRef.current = new Set();

    // 1. Asynchronously probe backend status (informational only; never blocks pipeline)
    probeBackend();

    // 2. Ensure local ONNX landmark engine is active
    if (onnxStatus !== 'ready') {
      setOnnxStatus('loading');
      getOnnxModule()
        .then(({ loadLandmarkSession }) => loadLandmarkSession())
        .then(() => setOnnxStatus('ready'))
        .catch((err) => {
          console.warn('Pre-warming local ONNX model error:', err);
          setOnnxStatus('error');
        });
    }

    // 3. Start Camera & MediaPipe
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam access requires a secure HTTPS context or supported browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (version !== versionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setVideoSize({ width: videoRef.current.videoWidth || 640, height: videoRef.current.videoHeight || 480 });
      }
      const landmarker = await createHandLandmarker();
      if (version !== versionRef.current) {
        landmarker.close();
        return;
      }
      landmarkerRef.current = landmarker;
      setCamOn(true);
      setTrackerReady(true);
    } catch (error) {
      if (version !== versionRef.current) return;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRun(false);
      setCamOn(false);
      setTrackerReady(false);
      setServiceError(error.message || 'Unable to start camera. Please ensure webcam permissions are enabled.');
      setCamError(true);
    }
  };

  useEffect(() => {
    if (!run || !trackerReady || !camOn || serviceState === 'idle' || localModelFailedRef.current) {
      return undefined;
    }
    let raf, frames = 0, elapsed = 0, previous = performance.now();
    const loop = (now) => {
      const video = videoRef.current, landmarker = landmarkerRef.current;
      if (!document.hidden && video?.readyState >= 2 && landmarker && now - lastDetectRef.current >= DETECT_INTERVAL_MS) {
        lastDetectRef.current = now;
        let result = null;
        try {
          result = landmarker.detectForVideo(video, now);
        } catch (err) {
          console.warn('Hand detection frame skipped:', err);
        }
        if (result) {
          const sourceWidth = video.videoWidth || 640;
          const sourceHeight = video.videoHeight || 480;
          const detected = (result.landmarks || []).map((rawLandmarks, index) => {
            const landmarks = landmarkFilterRef.current.filter(rawLandmarks, sourceWidth, sourceHeight, now);
            const handednessCategory = result.handedness?.[index]?.[0]?.categoryName || 'Right';
            return {
              landmarks,
              bbox: bboxOf(landmarks),
              score: result.handedness?.[index]?.[0]?.score || 0,
              name: handednessCategory,
              isLeftHand: handednessCategory.toLowerCase() === 'left',
              gesture: recognizedLabelRef.current || 'HAND',
              confidence: recognizedLabelRef.current ? recognizedConfidenceRef.current : (result.handedness?.[index]?.[0]?.score || 0),
            };
          });
          if (detected.length !== handsRef.current) {
            handsRef.current = detected.length;
            setHands(detected.length);
          }
          if (!detected.length) {
            overlayRef.current?.draw([]);
            primaryRef.current = null;
            framesRef.current = [];
            secFramesRef.current = [];
            frameTimesRef.current = [];
            landmarkFilterRef.current.reset();
            swipeDetectorRef.current?.reset();
            resetPrediction(true);
          } else {
            const primary = primaryRef.current
              ? detected.reduce((best, hand) =>
                ((hand.landmarks[0].x - primaryRef.current.x) ** 2 + (hand.landmarks[0].y - primaryRef.current.y) ** 2) <
                  ((best.landmarks[0].x - primaryRef.current.x) ** 2 + (best.landmarks[0].y - primaryRef.current.y) ** 2)
                  ? hand
                  : best
              )
              : detected.reduce((best, hand) => (hand.score > best.score ? hand : best));
            const secondary = detected.find((h) => h !== primary) || null;
            primaryRef.current = {
              ...primary.landmarks[0],
              isLeftHand: primary.isLeftHand,
            };
            overlayRef.current?.draw(detected);

            // Real-Time Horizontal Left-Swipe Gesture Detector
            const swipeResult = swipeDetectorRef.current.update(primary.landmarks, now, mirrorRef.current);
            if (swipeResult.triggered) {
              // Delete exactly one character from the active sentence buffer
              if (recRef.current.length > 0) {
                recRef.current = recRef.current.slice(0, -1);
                setRec(recRef.current);
              }
              // Suppress accidental alphabet predictions during/after the swipe
              stateRef.current.candidate = '';
              stateRef.current.count = 0;
              lastUiLabelRef.current = '';
              setGesture('⌫');
              setRecognitionState('committed');
              setStatusMessage('Deleted last character (Swipe Left)');
              swipeSuppressionRef.current = now + 450;
              if (showDiagnosticsRef.current) {
                setDiagInfo((prev) => ({
                  ...prev,
                  swipeInfo: swipeResult,
                }));
              }
            }

            if (now - lastSampleRef.current >= SAMPLE_MS) {
              lastSampleRef.current = now;
              framesRef.current = [...framesRef.current, toHand(primary.landmarks)].slice(-WINDOW);
              secFramesRef.current = secondary ? [...secFramesRef.current, toHand(secondary.landmarks)].slice(-WINDOW) : [];
              frameTimesRef.current = [...frameTimesRef.current, now].slice(-WINDOW);
              if (framesRef.current.length >= 8) {
                predict(framesRef.current, secFramesRef.current, versionRef.current, frameTimesRef.current);
              }
            }
          }
          frames += 1;
          elapsed += now - previous;
          previous = now;
          if (elapsed >= 500) {
            setFps(Math.round((frames * 1000) / elapsed));
            frames = 0;
            elapsed = 0;
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [run, trackerReady, camOn, serviceState]);

  useEffect(() => {
    let cancelled = false;
    const warmUp = () => {
      if (cancelled) return;
      probeBackend();
      setOnnxStatus('loading');
      getOnnxModule()
        .then(({ loadLandmarkSession }) => loadLandmarkSession())
        .then(() => {
          if (!cancelled) setOnnxStatus('ready');
        })
        .catch((err) => {
          console.warn('Initial ONNX preload:', err);
          if (!cancelled) setOnnxStatus('standby');
        });
    };

    const ric = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(warmUp, { timeout: 350 })
      : setTimeout(warmUp, 120);

    return () => {
      cancelled = true;
      if (typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(ric);
      } else {
        clearTimeout(ric);
      }
      if (demoTimerRef.current) clearInterval(demoTimerRef.current);
      demoTimerRef.current = null;
      versionRef.current += 1;
      probeControllerRef.current?.abort();
      if (speakingTimerRef.current) clearTimeout(speakingTimerRef.current);
      clearIdle();
      window.speechSynthesis?.cancel();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
      try {
        landmarkerRef.current?.close();
      } catch {
        /* already closed */
      }
      landmarkerRef.current = null;
    };
  }, []);

  const letter = gesture || '–', waveSeed = letter.charCodeAt(0) || 45;

  return (
    <section id="demo" className="relative z-10 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 md:py-12 overflow-hidden">
      <Particles className="pointer-events-none absolute inset-0 z-0 opacity-35 dark:opacity-25" count={18} />
      <div className={`relative z-10 mx-auto ${showDiagnostics ? 'max-w-[1640px]' : 'max-w-7xl'}`}>
        <SectionHeading
          eyebrow="Live Recognition"
          title="Sign Language to Text"
          sub="Real-time sign language alphabet recognition powered entirely in your browser by MediaPipe hand tracking and ONNX Runtime Web (WASM)."
        />

        {/* Controls Bar */}
        <Reveal>
          <div className="mb-4 sm:mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2.5">
              {/* Badge 1: Browser ONNX */}
              <span className="glass-frosted inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-200 border border-white/12 shadow-md">
                <span
                  className={`h-2 w-2 rounded-full ${onnxStatus === 'ready'
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                    : onnxStatus === 'loading'
                      ? 'bg-amber-400 animate-pulse'
                      : onnxStatus === 'error'
                        ? 'bg-rose-400'
                        : 'bg-slate-500'
                    }`}
                />
                {onnxStatus === 'ready'
                  ? 'Browser ONNX Active'
                  : onnxStatus === 'loading'
                    ? 'Browser ONNX Loading…'
                    : onnxStatus === 'error'
                      ? 'Browser ONNX Error'
                      : 'Browser ONNX Standby'}
              </span>

              {/* Badge 2: MediaPipe */}
              <span className="glass-frosted inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-200 border border-white/12 shadow-md">
                <span
                  className={`h-2 w-2 rounded-full ${trackerReady && run
                    ? 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]'
                    : 'bg-slate-500'
                    }`}
                />
                {trackerReady && run ? 'MediaPipe Active' : 'MediaPipe Standby'}
              </span>

              {/* Badge 3: Camera */}
              <span className="glass-frosted inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-200 border border-white/12 shadow-md">
                <span
                  className={`h-2 w-2 rounded-full ${camOn && run
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                    : 'bg-slate-500'
                    }`}
                />
                {camOn && run ? 'Camera Live' : 'Camera Standby'}
              </span>

              {/* Badge 4: Backend Status */}
              <span className="glass-frosted inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-200 border border-white/12 shadow-md">
                <span
                  className={`h-2 w-2 rounded-full ${backendStatus === 'available'
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                    : backendStatus === 'checking'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-slate-500'
                    }`}
                />
                {backendStatus === 'available'
                  ? 'Backend Available'
                  : backendStatus === 'checking'
                    ? 'Backend Checking…'
                    : 'Backend Offline'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                onClick={() => setMirror((value) => !value)}
                className="glass-card inline-flex items-center gap-2 rounded-full border border-white/12 bg-slate-950/80 px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-slate-200 hover:border-cyan-400/40 shadow-lg backdrop-blur-xl transition-all"
              >
                <FiRepeat /> Mirror {mirror ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                onClick={() => setShowDiagnostics((prev) => !prev)}
                className={`glass-card inline-flex items-center gap-2 rounded-full border px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest shadow-lg backdrop-blur-xl transition-all ${showDiagnostics
                  ? 'border-cyan-400 bg-cyan-400/20 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                  : 'border-white/12 bg-slate-950/80 text-slate-200 hover:border-cyan-400/40'
                  }`}
                aria-pressed={showDiagnostics}
              >
                <FiSliders /> Diagnostics {showDiagnostics ? 'On' : 'Off'}
              </button>
              {!run && (
                <button
                  type="button"
                  onClick={startDemo}
                  className="rounded-full border border-cyan-400/30 bg-slate-950/80 px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-cyan-200 hover:border-cyan-300 transition-colors shadow-md"
                >
                  Try Demo
                </button>
              )}
              {!run && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      startVideoTest(file);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-full border border-violet-400/30 bg-slate-950/80 px-4 py-2.5 font-mono text-[10px] uppercase tracking-widest text-violet-200 hover:border-violet-300 transition-colors shadow-md"
                  >
                    Test Video
                  </button>
                </>
              )}
              <button
                onClick={() => (run ? stopRun() : startPipeline())}
                className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#00D9FF] via-[#83E8F5] to-[#168BFF] px-5 py-2.5 font-display text-xs font-bold text-slate-950 shadow-glow transition-transform hover:scale-105"
              >
                {run ? <FiX /> : <FiCamera />} {run ? 'Stop' : 'Start Camera'}
              </button>
            </div>
          </div>
        </Reveal>

        {serviceError && (
          <p role="alert" className="mb-5 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-200">
            {serviceError}
          </p>
        )}

        <div
          className={`grid gap-5 xl:gap-6 items-stretch ${showDiagnostics
            ? 'lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1.05fr)]'
            : 'lg:grid-cols-[1.5fr_1fr]'
            }`}
        >
          {/* Left: Camera Viewport Card */}
          <Reveal delay={0.1} className="h-full min-w-0">
            <div className="camera-panel-card glass-glow relative flex h-full flex-col justify-center overflow-hidden rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl bg-slate-950/90 border border-white/12 backdrop-blur-2xl">
              <div className="scanline relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-950 ring-1 ring-white/12">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onEnded={() => {
                    if (videoMode) stopRun();
                  }}
                  className={`absolute inset-0 h-full w-full rounded-2xl object-cover ${mirror ? 'scale-x-[-1]' : ''}`}
                />
                <HandOverlay ref={overlayRef} mirror={mirror} sourceWidth={videoSize.width} sourceHeight={videoSize.height} />
                <div className="absolute left-5 top-5 z-10 flex gap-2">
                  <span className="rounded-full bg-slate-950/85 px-3 py-1 font-mono text-[10px] text-slate-200 border border-white/12 backdrop-blur-md">
                    {run ? `${fps || '--'} FPS` : '-- FPS'}
                  </span>
                  <span className="rounded-full bg-slate-950/85 px-3 py-1 font-mono text-[10px] text-cyan-300 border border-cyan-400/35 backdrop-blur-md">
                    {hands} hand{hands === 1 ? '' : 's'}
                  </span>
                </div>

                {!run && !camError && (
                  <div className="absolute inset-0 grid place-items-center bg-slate-950/80 backdrop-blur-md">
                    <button
                      onClick={startPipeline}
                      className="glass-card flex flex-col items-center gap-3 rounded-3xl px-10 py-8 shadow-2xl border border-white/12 bg-slate-950/90 hover:border-cyan-400/50 transition-all"
                    >
                      <span className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-[#00D9FF] via-[#83E8F5] to-[#168BFF] text-slate-950 shadow-glow">
                        <FiCamera className="h-6 w-6" />
                      </span>
                      <span className="font-display text-base font-bold text-white">Enable camera to begin</span>
                    </button>
                  </div>
                )}

                {camError && !demoMode && (
                  <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/90 p-6 text-center backdrop-blur-md">
                    <div>
                      <FiCamera className="mx-auto mb-4 h-10 w-10 text-rose-400" />
                      <p className="font-display text-lg font-bold text-white">Live recognition unavailable</p>
                      <p className="mt-1 max-w-sm text-sm text-slate-300">
                        Allow camera access in your browser, then retry. You can use Try Demo to verify the translation panel without a webcam.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={startPipeline}
                          className="rounded-full bg-cyan-400 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-300 transition-colors shadow-glow"
                        >
                          Retry camera
                        </button>
                        <button
                          type="button"
                          onClick={startDemo}
                          className="rounded-full border border-cyan-400/40 bg-slate-900 px-4 py-2 font-semibold text-cyan-200 hover:border-cyan-300 transition-colors"
                        >
                          Try Demo
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {demoMode && (
                  <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border border-cyan-400/40 bg-slate-950/85 px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-cyan-200">
                    Synthetic UI demo · not an accuracy test
                  </div>
                )}
              </div>
            </div>
          </Reveal>

          {/* Center / Right: Live Translation Output Card */}
          <Reveal delay={0.2} className="h-full min-w-0">
            <div className={`translation-panel-card glass-glow relative flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl sm:rounded-3xl p-4 sm:p-5 ${showDiagnostics ? '2xl:p-6' : 'md:p-6'} shadow-2xl bg-slate-950/90 border border-white/12 backdrop-blur-2xl`}>
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
                  <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-cyan-300 font-semibold">
                    Live Translation
                  </div>
                  <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
                </div>

                {/* Stream character chips */}
                <div aria-live="polite" className="flex min-h-[88px] min-w-0 flex-wrap content-center items-center gap-2 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-sm">
                  {rec ? (
                    [...rec].map((character, index) => (
                      <span
                        key={`${character}-${index}`}
                        aria-label={character === ' ' ? 'Space' : character}
                        title={character === ' ' ? 'Space' : undefined}
                        className={`inline-grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-cyan-400/40 bg-cyan-400/15 font-bold text-white shadow-[0_0_12px_rgba(34,211,238,0.3)] ${character === ' ' ? 'font-mono text-xs text-cyan-300/80' : 'font-display text-lg'
                          }`}
                      >
                        {character === ' ' ? '␣' : character}
                      </span>
                    ))
                  ) : (
                    <span className="font-mono text-xs text-slate-400">Awaiting a stable sign…</span>
                  )}
                </div>

                {/* Primary Recognized Gesture & Committed Words */}
                <div aria-live="polite" className="mt-4 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-sm">
                  {(() => {
                    const activeToken = gesture || (statusMessage ? (statusMessage.startsWith('Transitioning') ? '⋯' : '?') : '–');
                    const isCompactToken = activeToken.length > 1;
                    return (
                      <div className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#00D9FF]/20 via-[#168BFF]/15 to-[#83E8F5]/10 border border-cyan-400/30 px-1 shadow-inner">
                        <span
                          className={
                            isCompactToken
                              ? 'max-w-full truncate font-mono text-[11px] font-bold uppercase tracking-wider text-white leading-none text-center'
                              : 'font-display text-4xl font-bold text-white leading-none'
                          }
                        >
                          {activeToken}
                        </span>
                      </div>
                    );
                  })()}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">Committed Words</div>
                      {statusMessage && (
                        <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-wider ${recognitionState === 'transitioning'
                          ? 'border border-amber-400/40 bg-amber-400/10 text-amber-300 animate-pulse'
                          : 'border border-cyan-400/40 bg-cyan-400/10 text-cyan-300'
                          }`}>
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${recognitionState === 'transitioning' ? 'bg-amber-400' : 'bg-cyan-400'}`} />
                          <span className="truncate">{statusMessage}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex min-w-0 flex-wrap gap-2">
                      {words.length ? (
                        words.map((word, index) => (
                          <span
                            key={`${word}-${index}`}
                            className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-xl bg-cyan-400/15 border border-cyan-400/35 px-2.5 py-1 font-display text-base font-semibold text-white shadow-[0_0_8px_rgba(34,211,238,0.2)]"
                          >
                            {word}
                          </span>
                        ))
                      ) : (
                        <span className="font-display text-lg text-slate-400">Detection pending</span>
                      )}
                      {speaking && <span className="animate-blink text-cyan-300">▍</span>}
                    </div>
                  </div>
                </div>

                {/* Audio Waveform Stream */}
                <div className="mt-4 flex h-16 items-center justify-center gap-[3px] rounded-2xl border border-white/10 bg-white/[0.03] px-3">
                  {Array.from({ length: 40 }, (_, index) => (
                    <span
                      key={index}
                      className={`wave-bar w-[3px] rounded-full ${run ? 'bg-gradient-to-t from-cyan-400/70 to-violet-400/90' : 'bg-white/10'
                        }`}
                      style={{
                        height: `${run ? 8 + ((index * 7 + waveSeed) % 34) : 10}px`,
                        animationDelay: `${(index % 8) * 0.1}s`,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Telemetry Metrics Grid */}
              <div className="mt-5 grid grid-cols-3 gap-2 border-t border-white/10 pt-4 sm:gap-3">
                {[
                  ['Latency', run ? latency : '–'],
                  ['Confidence', run && gesture ? `${(conf * 100).toFixed(1)}%` : '–'],
                  ['Hands', run ? hands : '–'],
                ].map(([name, value]) => (
                  <div key={name} className="rounded-2xl border border-white/10 bg-white/[0.03] p-2.5 sm:p-3 text-center min-w-0">
                    <div className="font-mono text-[9px] sm:text-[10px] uppercase tracking-wider sm:tracking-widest text-cyan-300/80 truncate">{name}</div>
                    <div className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">{value}</div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          {/* Right Column (3-Col Desktop when ON): Developer Diagnostics HUD */}
          {showDiagnostics && (
            <div
              data-diagnostics-hud
              role="region"
              aria-label="Developer Diagnostics"
              className="diagnostics-panel-card glass-glow relative flex min-w-0 flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-cyan-500/30 bg-slate-950/90 p-4 sm:p-5 backdrop-blur-2xl shadow-2xl lg:h-0 lg:min-h-full"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-2.5 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400 animate-pulse" />
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#087F9B] dark:text-cyan-300 font-bold truncate">
                    Diagnostics HUD · Real-Time Telemetry
                  </span>
                </div>
                <span className="font-mono text-[9px] text-slate-600 dark:text-slate-400 shrink-0">
                  {diagInfo.engine}
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto pr-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-2 text-left">
                  <div className="rounded-xl border border-[#C5D0DC] dark:border-white/10 bg-[#F0F3F7] dark:bg-white/[0.02] p-2.5 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400">Model</div>
                    <div className="font-mono text-xs font-semibold text-[#087F9B] dark:text-cyan-200 truncate" title={diagInfo.modelName}>
                      {diagInfo.modelName}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#C5D0DC] dark:border-white/10 bg-[#F0F3F7] dark:bg-white/[0.02] p-2.5 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400">State / Streak</div>
                    <div className={`font-mono text-xs font-semibold truncate ${diagInfo.state === 'Stable'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : diagInfo.state === 'Transitioning'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-700 dark:text-slate-300'
                      }`}>
                      {diagInfo.state} ({diagInfo.stableCount || 0}f)
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#C5D0DC] dark:border-white/10 bg-[#F0F3F7] dark:bg-white/[0.02] p-2.5 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400">Top-1 / Top-2</div>
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {diagInfo.topLetter} ({(diagInfo.confidence * 100).toFixed(1)}%) / {((diagInfo.top2Conf || 0) * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#C5D0DC] dark:border-white/10 bg-[#F0F3F7] dark:bg-white/[0.02] p-2.5 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400">Top-2 Margin</div>
                    <div className="font-mono text-xs font-semibold text-[#087F9B] dark:text-cyan-300">
                      {(diagInfo.margin * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* Target Sign Telemetry: DEL / M / N */}
                <div className="grid grid-cols-3 gap-2 text-left">
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] dark:bg-rose-500/[0.04] p-2 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-rose-700 dark:text-rose-300 truncate">DEL Prob</div>
                    <div className="font-mono text-xs font-bold text-rose-800 dark:text-rose-200">
                      {((diagInfo.delProb || 0) * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] dark:bg-amber-500/[0.04] p-2 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-amber-700 dark:text-amber-300 truncate">M Prob</div>
                    <div className="font-mono text-xs font-bold text-amber-800 dark:text-amber-200">
                      {((diagInfo.mProb || 0) * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.06] dark:bg-sky-500/[0.04] p-2 min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-wider text-sky-700 dark:text-sky-300 truncate">N Prob</div>
                    <div className="font-mono text-xs font-bold text-sky-800 dark:text-sky-200">
                      {((diagInfo.nProb || 0) * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* Motion Swipe-to-Delete Telemetry */}
                <div className="rounded-xl border border-cyan-500/25 bg-[#F0F3F7] dark:bg-cyan-950/20 p-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-cyan-500/20 pb-1.5 mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${diagInfo.swipeInfo?.status === 'TRIGGERED'
                        ? 'bg-rose-400 animate-ping'
                        : diagInfo.swipeInfo?.status === 'ARMED'
                          ? 'bg-emerald-400'
                          : 'bg-amber-400'
                        }`} />
                      <span className="font-mono text-[9px] uppercase tracking-wider text-[#087F9B] dark:text-cyan-300 font-bold truncate">
                        Motion · Swipe-to-Delete
                      </span>
                    </div>
                    <span className={`font-mono text-[9px] px-2 py-0.5 rounded-full font-bold uppercase shrink-0 ${diagInfo.swipeInfo?.status === 'TRIGGERED'
                      ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40 animate-pulse'
                      : diagInfo.swipeInfo?.status === 'COOLDOWN' || diagInfo.swipeInfo?.status === 'SETTLING'
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                        : diagInfo.swipeInfo?.status === 'ARMED'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-200 dark:bg-slate-700/30 text-slate-700 dark:text-slate-400'
                      }`}>
                      {diagInfo.swipeInfo?.status || 'IDLE'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-left mb-1.5">
                    <div className="font-mono text-[9px] text-slate-700 dark:text-slate-300 truncate">
                      <span className="text-slate-500 dark:text-slate-400">Dir: </span>
                      <span className="font-bold text-[#087F9B] dark:text-cyan-200">{diagInfo.swipeInfo?.direction || 'NONE'}</span>
                    </div>
                    <div className="font-mono text-[9px] text-slate-700 dark:text-slate-300 truncate">
                      <span className="text-slate-500 dark:text-slate-400">Disp: </span>
                      <span className="whitespace-nowrap font-bold text-[#087F9B] dark:text-cyan-200">
                        {typeof diagInfo.swipeInfo?.normDeltaX === 'number'
                          ? `${diagInfo.swipeInfo.normDeltaX.toFixed(2)} p`
                          : '0.00 p'}
                      </span>
                    </div>
                    <div className="font-mono text-[9px] text-slate-700 dark:text-slate-300 truncate">
                      <span className="text-slate-500 dark:text-slate-400">Vel: </span>
                      <span className="whitespace-nowrap font-bold text-[#087F9B] dark:text-cyan-200">
                        {typeof diagInfo.swipeInfo?.velocity === 'number'
                          ? `${diagInfo.swipeInfo.velocity.toFixed(2)} p/s`
                          : '0.00 p/s'}
                      </span>
                    </div>
                    <div className="font-mono text-[9px] text-slate-700 dark:text-slate-300 truncate">
                      <span className="text-slate-500 dark:text-slate-400">Cool: </span>
                      <span className="font-bold text-[#087F9B] dark:text-cyan-200">{diagInfo.swipeInfo?.inCooldown ? 'ACTIVE' : 'READY'}</span>
                    </div>
                  </div>

                  <div className="font-mono text-[9px] text-slate-600 dark:text-slate-400 truncate">
                    <span className="text-slate-500">Reason: </span>
                    <span className="text-[#087F9B] dark:text-cyan-200/90">{diagInfo.swipeInfo?.reason || 'Awaiting gesture'}</span>
                  </div>
                </div>

                {/* Policy Status & Reason */}
                <div className="rounded-xl border border-[#C5D0DC] dark:border-white/10 bg-[#F0F3F7] dark:bg-white/[0.02] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      Policy Status
                    </span>
                    <span className={`font-mono text-[9px] px-2 py-0.5 rounded-full font-bold uppercase shrink-0 ${diagInfo.isAccepted ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'}`}>
                      {diagInfo.isAccepted ? 'Accepted by Policy' : 'Rejected / Suppressed'}
                    </span>
                  </div>

                  {diagInfo.rejectionReason && diagInfo.rejectionReason !== 'None (Accepted)' && (
                    <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-left font-mono text-[10px] text-amber-800 dark:text-amber-200 break-words">
                      <span className="font-bold text-amber-700 dark:text-amber-300">Filtered: </span>{diagInfo.rejectionReason}
                    </div>
                  )}

                  {diagInfo.top5 && diagInfo.top5.length > 0 && (
                    <div>
                      <div className="font-mono text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5 text-left">
                        Top Predictions Distribution
                      </div>
                      <div className="space-y-1">
                        {diagInfo.top5.slice(0, 4).map((item, idx) => (
                          <div key={idx} className="flex items-center gap-2 font-mono text-[10px]">
                            <span className="w-8 truncate font-bold text-[#087F9B] dark:text-cyan-300 text-left">{item.label}</span>
                            <div className="h-1.5 flex-1 rounded-full bg-slate-300 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#087F9B] dark:bg-cyan-400"
                                style={{ width: `${Math.min(100, Math.max(0, item.score * 100))}%` }}
                              />
                            </div>
                            <span className="w-10 text-right text-slate-700 dark:text-slate-300">{(item.score * 100).toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#C5D0DC] dark:border-white/10 flex justify-between items-center font-mono text-[9px] text-slate-600 dark:text-slate-400">
                    <span>{diagInfo.landmarkQuality}</span>
                    <span>Motion: {typeof diagInfo.fingerMotion === 'number' ? diagInfo.fingerMotion.toFixed(3) : '–'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <Reveal delay={0.3}>
          <p className="mt-8 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Client-Side Architecture · MediaPipe Hand Tracking + ONNX Runtime Web (WASM) · alphabet_landmark_model.onnx
          </p>
        </Reveal>
      </div>
    </section>
  );
}
