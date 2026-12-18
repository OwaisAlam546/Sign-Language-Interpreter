import { useState, useEffect, useMemo, useId } from 'react';
import { ANALYTICS_DATA } from '../lib/analyticsData.js';
import { CONTROL_SIGNS } from '../lib/data.js';
import { useRouter } from '../context/RouterContext';
import { resolveAiApiBase } from '../lib/apiBase.js';
import {
  FiActivity,
  FiAlertTriangle,
  FiArrowLeft,
  FiArrowRight,
  FiAward,
  FiBarChart2,
  FiCheckCircle,
  FiClock,
  FiCpu,
  FiDatabase,
  FiFilter,
  FiHelpCircle,
  FiLayers,
  FiPlay,
  FiRefreshCw,
  FiShield,
  FiTarget,
  FiTrash2,
  FiTrendingUp,
  FiZap,
} from 'react-icons/fi';

const API_BASE = resolveAiApiBase();
const ALPHABET_26 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const SESSION_TOKENS_ALL = [...ALPHABET_26, 'DEL', 'SPACE'];

export default function AnalyticsPage() {
  const { navigate } = useRouter();
  const uid = useId().replace(/:/g, '');
  const confRingGradId = `conf-ring-${uid}`;
  const valRingGradId = `val-ring-${uid}`;
  const areaGradId = `timeline-area-${uid}`;
  const sparkGradId = `latency-spark-${uid}`;

  // ─────────────────────────────────────────────────────────────
  // 1. Live Session Storage Telemetry (signspeak_live_session)
  // ─────────────────────────────────────────────────────────────
  const [sessionRecords, setSessionRecords] = useState([]);

  useEffect(() => {
    const loadSession = () => {
      try {
        const raw = sessionStorage.getItem('signspeak_live_session');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setSessionRecords(parsed);
          }
        } else {
          setSessionRecords([]);
        }
      } catch {
        setSessionRecords([]);
      }
    };

    loadSession();
    const interval = setInterval(loadSession, 1200);
    window.addEventListener('storage', loadSession);
    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', loadSession);
    };
  }, []);

  const handleClearSession = () => {
    try {
      sessionStorage.removeItem('signspeak_live_session');
    } catch {
      // Ignore storage failures in restricted contexts
    }
    setSessionRecords([]);
  };

  const hasSession = sessionRecords.length > 0;

  // Live session computed KPI metrics
  const sessionStats = useMemo(() => {
    if (!hasSession) {
      return {
        totalPredictions: 0,
        committedCount: 0,
        rejectedCount: 0,
        commitRate: 0,
        avgConfidence: null,
        peakConfidence: null,
        avgLatencyMs: null,
        minLatencyMs: null,
        maxLatencyMs: null,
        latestHands: 0,
        latestPrediction: null,
        letterCounts: {},
        tokenCounts: {},
        topTokens: [],
      };
    }

    let sumConf = 0;
    let peakConf = 0;
    let sumLatency = 0;
    let minLat = Infinity;
    let maxLat = 0;
    const letterCounts = {};
    const tokenCounts = {};
    let committedCount = 0;
    let rejectedCount = 0;

    sessionRecords.forEach((item) => {
      const conf = Number(item.confidence) || 0;
      const lat = Number(item.latencyMs) || 0;
      sumConf += conf;
      if (conf > peakConf) peakConf = conf;
      sumLatency += lat;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;

      if (item.status === 'committed') committedCount++;
      else rejectedCount++;

      const l = (item.label || '').toUpperCase();
      if (/^[A-Z]$/.test(l)) {
        letterCounts[l] = (letterCounts[l] || 0) + 1;
      }
      if (l) {
        tokenCounts[l] = (tokenCounts[l] || 0) + 1;
      }
    });

    const topTokens = Object.entries(tokenCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const latest = sessionRecords[sessionRecords.length - 1];

    return {
      totalPredictions: sessionRecords.length,
      committedCount,
      rejectedCount,
      commitRate: Math.round((committedCount / sessionRecords.length) * 100),
      avgConfidence: (sumConf / sessionRecords.length) * 100,
      peakConfidence: peakConf * 100,
      avgLatencyMs: Math.round(sumLatency / sessionRecords.length),
      minLatencyMs: minLat === Infinity ? 0 : Math.round(minLat),
      maxLatencyMs: Math.round(maxLat),
      latestHands: latest?.handsCount || 1,
      latestPrediction: latest,
      letterCounts,
      tokenCounts,
      topTokens,
    };
  }, [sessionRecords, hasSession]);

  // ─────────────────────────────────────────────────────────────
  // 2. Model Status API (/api/v1/ai/model-status)
  // ─────────────────────────────────────────────────────────────
  const [modelStatus, setModelStatus] = useState({
    loading: true,
    online: false,
    engine: null,
    labelsCount: null,
    windowSize: 1,
    error: null,
  });

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    async function fetchModelStatus() {
      try {
        const res = await fetch(`${API_BASE}/model-status`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (isMounted) {
          if (data?.success && data?.data) {
            setModelStatus({
              loading: false,
              online: true,
              engine: data.data.engine || 'tensorflow',
              labelsCount: Array.isArray(data.data.labels) ? data.data.labels.length : (data.data.labelCount || 28),
              windowSize: data.data.windowSize ?? data.data.window_size ?? 1,
              error: null,
            });
          } else {
            setModelStatus({
              loading: false,
              online: false,
              engine: null,
              labelsCount: null,
              windowSize: 1,
              error: data?.error?.message || 'Model service offline',
            });
          }
        }
      } catch (err) {
        if (isMounted && !controller.signal.aborted) {
          setModelStatus({
            loading: false,
            online: false,
            engine: null,
            labelsCount: null,
            windowSize: 1,
            error: err.message || 'Unreachable',
          });
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    fetchModelStatus();
    return () => {
      isMounted = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  // ─────────────────────────────────────────────────────────────
  // 3. Benchmark & Active 28-Class Explorer Data (A–Z + DEL + SPACE)
  // ─────────────────────────────────────────────────────────────
  const benchmarkClasses = useMemo(() => {
    const letters = ANALYTICS_DATA.classPerformance.map((item) => ({
      ...item,
      kind: 'letter',
      isDynamic: item.label === 'J' || item.label === 'Z',
      isControl: false,
      hasAttention: item.accuracyRaw < 100,
    }));
    const controls = CONTROL_SIGNS.map(([name, description]) => ({
      label: name,
      accuracy: null,
      accuracyRaw: null,
      correct: null,
      support: null,
      precision: null,
      recall: null,
      f1: null,
      status: 'control',
      misclassifications: [],
      confusedWith: null,
      handshape: description,
      tip:
        name === 'DEL'
          ? 'In Live Demo, horizontal right-to-left hand swipe triggers deletion via SwipeDeleteDetector.'
          : 'Hold the palm-up open hand pose steadily to insert a space between words.',
      kind: 'control',
      isDynamic: name === 'DEL',
      isControl: true,
      hasAttention: false,
    }));
    return [...letters, ...controls];
  }, []);

  const attentionClasses = useMemo(
    () =>
      benchmarkClasses
        .filter((c) => c.hasAttention)
        .sort((a, b) => a.accuracyRaw - b.accuracyRaw || a.label.localeCompare(b.label)),
    [benchmarkClasses]
  );

  const benchmarkAccuracyPct = Number((ANALYTICS_DATA.raw.accuracy * 100).toFixed(2));
  const benchmarkAccuracyShort = Number((ANALYTICS_DATA.raw.accuracy * 100).toFixed(1));
  const benchmarkMacroF1Pct = Number((ANALYTICS_DATA.raw.macro_f1 * 100).toFixed(2));

  const [selectedClassLabel, setSelectedClassLabel] = useState('M');
  const [classSort, setClassSort] = useState('accuracy'); // 'accuracy' | 'alpha'
  const [classFilter, setClassFilter] = useState('all'); // 'all' | 'attention' | 'perfect' | 'special'
  const [timelineMetric, setTimelineMetric] = useState('confidence'); // 'confidence' | 'latency'

  const selectedClassInfo = useMemo(() => {
    return (
      benchmarkClasses.find((c) => c.label === selectedClassLabel) ||
      benchmarkClasses[0]
    );
  }, [benchmarkClasses, selectedClassLabel]);

  const selectedClassConfusions = useMemo(() => {
    return ANALYTICS_DATA.confusions.testMisclassifications.filter(
      (c) => c.expected === selectedClassInfo.label || c.predicted === selectedClassInfo.label
    );
  }, [selectedClassInfo.label]);

  const filteredPerClass = useMemo(() => {
    let items = [...benchmarkClasses];
    if (classFilter === 'attention') {
      items = items.filter((item) => item.hasAttention);
    } else if (classFilter === 'perfect') {
      items = items.filter((item) => item.accuracy === 100);
    } else if (classFilter === 'special') {
      items = items.filter((item) => item.isControl || item.isDynamic);
    }

    if (classSort === 'alpha') {
      items.sort((a, b) => {
        if (a.isControl !== b.isControl) return a.isControl ? 1 : -1;
        return a.label.localeCompare(b.label);
      });
    } else {
      items.sort((a, b) => {
        const accA = a.accuracyRaw ?? 101;
        const accB = b.accuracyRaw ?? 101;
        return accA - accB || a.label.localeCompare(b.label);
      });
    }
    return items;
  }, [benchmarkClasses, classSort, classFilter]);

  const maxTokenCount = useMemo(() => {
    const counts = Object.values(sessionStats.tokenCounts);
    return counts.length > 0 ? Math.max(...counts) : 1;
  }, [sessionStats.tokenCounts]);

  const recentLatencySlice = sessionRecords.slice(-25);
  const recentConfSlice = sessionRecords.slice(-30);

  return (
    <div
      id="analytics-dashboard"
      className="min-h-screen bg-transparent text-[var(--text-main)] pt-24 sm:pt-28 pb-16 px-4 sm:px-6 lg:px-8 relative overflow-hidden"
    >
      {/* Ambient Cyber Neon Glow (matches Home & ContactPage atmospheric depth) */}
      <div
        className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 h-[380px] w-[760px] max-w-full rounded-full bg-gradient-to-b from-[#00D9FF]/14 via-[#168BFF]/8 to-transparent blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-[45%] -right-32 h-[340px] w-[340px] rounded-full bg-[#168BFF]/8 blur-[120px]"
        aria-hidden="true"
      />

      <div className="max-w-7xl mx-auto relative flex flex-col gap-6 sm:gap-7">
        {/* ============================================================= */}
        {/* 1. HERO DASHBOARD HEADER & NAVIGATION BAR                      */}
        {/* ============================================================= */}
        <header className="flex flex-col gap-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-3">
              {/* Top Breadcrumb + Eyebrow Pill */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="glass-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-mono text-[var(--text-sub)] hover:text-[var(--accent-cyan)] hover:border-[var(--accent-cyan)] transition-all"
                >
                  <FiArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Home</span>
                </button>

                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/85 px-3 py-1.5 backdrop-blur-xl shadow-sm">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-cyan)] animate-pulse" />
                  <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-cyan)]">
                    TELEMETRY &amp; MODEL ANALYST
                  </span>
                </div>
              </div>

              <div>
                <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight text-[var(--text-main)] leading-[1.12]">
                  SignSpeak{' '}
                  <span className="grad-text">Analyst Dashboard</span>
                </h1>
                <p className="mt-2 font-sans text-xs sm:text-sm lg:text-[15px] text-[var(--text-sub)] max-w-2xl leading-relaxed">
                  Real-time browser ONNX telemetry across 28 classes (A–Z, DEL, SPACE) paired cleanly with our held-out A–Z benchmark report.
                </p>
              </div>
            </div>

            {/* Action Cluster */}
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {hasSession && (
                <button
                  type="button"
                  onClick={handleClearSession}
                  className="glass-card inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-display font-semibold text-[var(--text-sub)] hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 transition-all"
                  title="Clear live recognition telemetry stored in this browser tab"
                >
                  <FiTrash2 className="h-4 w-4" />
                  <span>Clear Session</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/', 'demo')}
                className="btn-shimmer inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#168BFF] px-5 py-2.5 text-sm font-display font-bold text-slate-950 shadow-[0_0_24px_rgba(0,217,255,0.28)] hover:scale-[1.02] active:scale-[0.98] transition-all"
              >
                <FiPlay className="h-4 w-4 fill-current" />
                <span>Launch Live Demo</span>
              </button>
            </div>
          </div>

          {/* Unified Telemetry & Provenance Control Strip */}
          <div className="glass-card rounded-2xl px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-3 relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[var(--accent-cyan)] to-transparent opacity-60" />

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Model Service Status Pill */}
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 px-3 py-1 text-xs font-mono">
                <span
                  className={`h-2 w-2 rounded-full ${
                    modelStatus.loading
                      ? 'bg-amber-400 animate-pulse'
                      : modelStatus.online
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : 'bg-[var(--accent-cyan)]'
                  }`}
                />
                <span className="text-[var(--text-sub)]">Pipeline:</span>
                <span className="font-semibold text-[var(--text-main)]">
                  {modelStatus.loading
                    ? 'Probing AI service...'
                    : modelStatus.online
                    ? `Browser ONNX + API (${modelStatus.labelsCount} classes)`
                    : 'Browser ONNX (28 classes)'}
                </span>
              </div>

              {/* Session Stream Status Pill */}
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 px-3 py-1 text-xs font-mono">
                <span
                  className={`h-2 w-2 rounded-full ${
                    hasSession
                      ? 'bg-[var(--accent-cyan)] animate-ping'
                      : 'bg-[var(--text-muted)]'
                  }`}
                />
                <span className="text-[var(--text-sub)]">Session:</span>
                <span
                  className={`font-semibold ${
                    hasSession ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-sub)]'
                  }`}
                >
                  {hasSession ? `Streaming (${sessionStats.totalPredictions} events)` : 'Idle'}
                </span>
              </div>

              {/* Active Vector Badge */}
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 px-3 py-1 text-xs font-mono text-[var(--text-sub)]">
                <FiCpu className="h-3.5 w-3.5 text-[var(--accent-blue)]" />
                <span>90D Landmarks · A–Z, DEL, SPACE</span>
              </div>
            </div>

            {/* Strict Source Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/12 dark:bg-[#00D9FF]/12 text-[#087F9B] dark:text-[#00D9FF] border border-[#087F9B]/30 dark:border-[#00D9FF]/30 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-cyan)]" />
                Live Browser Telemetry
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-purple-500/30 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-purple-500 dark:bg-purple-400" />
                26-Class A–Z Held-Out Benchmark
              </span>
            </div>
          </div>
        </header>

        {/* ============================================================= */}
        {/* 2. KPI METRIC DECK (4 Unified Glass Stat Cards)                */}
        {/* ============================================================= */}
        <section
          aria-label="Live Session Key Performance Indicators"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {/* KPI 1: Total Predictions + Commit Ratio */}
          <div className="glass-card card-border-glow rounded-2xl p-5 flex flex-col justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  Total Predictions
                </span>
                <div className="font-display text-3xl font-extrabold text-[var(--text-main)] mt-1 tabular-nums">
                  {hasSession ? sessionStats.totalPredictions : '—'}
                </div>
              </div>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-500/12 dark:bg-[#00D9FF]/12 text-[#087F9B] dark:text-[#00D9FF] border border-[#087F9B]/25 dark:border-[#00D9FF]/25 shrink-0">
                <FiActivity className="h-5 w-5" />
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[var(--accent-cyan)] to-[var(--accent-blue)] transition-all duration-500"
                  style={{ width: `${hasSession ? sessionStats.commitRate : 0}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-sub)]">
                <span>
                  {hasSession
                    ? `${sessionStats.committedCount} committed`
                    : 'No frames yet'}
                </span>
                <span>
                  {hasSession ? `${sessionStats.rejectedCount} filtered` : '0%'}
                </span>
              </div>
            </div>
          </div>

          {/* KPI 2: Average Confidence */}
          <div className="glass-card card-border-glow rounded-2xl p-5 flex flex-col justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  Avg Confidence
                </span>
                <div className="font-display text-3xl font-extrabold text-[var(--accent-cyan)] mt-1 tabular-nums">
                  {hasSession ? `${sessionStats.avgConfidence.toFixed(1)}%` : '—'}
                </div>
              </div>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 shrink-0">
                <FiTarget className="h-5 w-5" />
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-[var(--text-sub)]">
                {hasSession
                  ? `Peak ${sessionStats.peakConfidence.toFixed(1)}%`
                  : 'Run Live Demo to measure'}
              </span>
              {hasSession && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] border ${
                    sessionStats.avgConfidence >= 80
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {sessionStats.avgConfidence >= 80 ? 'Strong' : 'Moderate'}
                </span>
              )}
            </div>
          </div>

          {/* KPI 3: Average Latency */}
          <div className="glass-card card-border-glow rounded-2xl p-5 flex flex-col justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  Avg Latency
                </span>
                <div className="font-display text-3xl font-extrabold text-[var(--text-main)] mt-1 tabular-nums">
                  {hasSession ? `${sessionStats.avgLatencyMs} ms` : '—'}
                </div>
              </div>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-500/12 text-blue-700 dark:text-[#168BFF] border border-blue-500/25 shrink-0">
                <FiClock className="h-5 w-5" />
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-sub)]">
              <span>
                {hasSession
                  ? `Range ${sessionStats.minLatencyMs}–${sessionStats.maxLatencyMs} ms`
                  : 'Per-frame ONNX inference'}
              </span>
              {hasSession && (
                <span className="text-emerald-700 dark:text-emerald-300">Client CPU/WASM</span>
              )}
            </div>
          </div>

          {/* KPI 4: Hands Tracked & Stability */}
          <div className="glass-card card-border-glow rounded-2xl p-5 flex flex-col justify-between gap-4 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  Hands Tracked
                </span>
                <div className="font-display text-3xl font-extrabold text-[var(--text-main)] mt-1 tabular-nums">
                  {hasSession ? sessionStats.latestHands : '0'}
                </div>
              </div>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                <FiZap className="h-5 w-5" />
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-[var(--text-sub)]">
                {hasSession
                  ? `Last token: ${sessionStats.latestPrediction?.label || '—'}`
                  : 'MediaPipe HandLandmarker'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] border ${
                  hasSession
                    ? 'bg-cyan-500/12 dark:bg-[#00D9FF]/12 text-[#087F9B] dark:text-[#00D9FF] border-[#087F9B]/30 dark:border-[#00D9FF]/30'
                    : 'bg-[#F0F3F7] dark:bg-white/5 text-[var(--text-muted)] border-[var(--border-card)]'
                }`}
              >
                {hasSession ? '21 × 3 pts' : 'Standby'}
              </span>
            </div>
          </div>
        </section>

        {/* ============================================================= */}
        {/* 3. HERO TELEMETRY SPOTLIGHT CARD                               */}
        {/* ============================================================= */}
        <section
          aria-label="Live Session Telemetry Highlight"
          className="glass-card glass-glow rounded-3xl p-6 sm:p-8 relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[var(--accent-cyan)] to-transparent opacity-80" />

          {!hasSession ? (
            <div className="py-5 sm:py-7 flex flex-col lg:flex-row items-center justify-between gap-8">
              <div className="flex flex-col sm:flex-row items-center sm:items-start text-center sm:text-left gap-5 max-w-2xl">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-[#00D9FF]/20 to-[#168BFF]/20 border border-[var(--border-highlight)]/40 grid place-items-center text-[var(--accent-cyan)] shrink-0 shadow-[0_0_25px_var(--glow-cyan)]">
                  <FiBarChart2 className="h-8 w-8" />
                </div>
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--accent-cyan)]">
                    <FiRefreshCw className="h-3.5 w-3.5" />
                    <span>Live Stream Ready</span>
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-main)]">
                    No active live recognition session in this tab
                  </h2>
                  <p className="font-sans text-xs sm:text-sm text-[var(--text-sub)] leading-relaxed">
                    Open the Live Demo to recognize ASL fingerspelling directly in your browser. Confidence traces, token frequency heatmaps, and per-frame latency telemetry will appear here automatically.
                  </p>
                  <div className="pt-1 flex flex-wrap justify-center sm:justify-start gap-2 text-[11px] font-mono text-[var(--text-sub)]">
                    <span className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
                      Model: 28-class ONNX
                    </span>
                    <span className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
                      Features: 90D vector
                    </span>
                    <span className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
                      Offline benchmark intact below
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate('/', 'demo')}
                className="btn-shimmer shrink-0 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#168BFF] px-6 py-3 text-sm font-display font-bold text-slate-950 shadow-[0_0_24px_rgba(0,217,255,0.28)] hover:scale-[1.02] transition-all"
              >
                <FiPlay className="h-4 w-4 fill-current" />
                <span>Start Recognition Session</span>
                <FiArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
              {/* Left: Latest Recognized Sign Tile (4 cols) */}
              <div className="lg:col-span-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--text-sub)]">
                    Latest Recognized Token
                  </span>
                  <span className="text-[11px] font-mono text-[var(--accent-cyan)]">
                    {sessionStats.latestPrediction?.ts
                      ? new Date(sessionStats.latestPrediction.ts).toLocaleTimeString()
                      : ''}
                  </span>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/70 p-4 flex items-center gap-4">
                  <div className="min-w-[4.5rem] px-3 h-[4.5rem] rounded-2xl bg-gradient-to-br from-[#00D9FF] to-[#168BFF] flex items-center justify-center shadow-[0_0_25px_rgba(0,217,255,0.3)] shrink-0">
                    <span className="font-display text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
                      {sessionStats.latestPrediction?.label || '—'}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11px] font-mono uppercase px-2 py-0.5 rounded-full border font-semibold ${
                          sessionStats.latestPrediction?.status === 'committed'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {sessionStats.latestPrediction?.status || 'recognized'}
                      </span>
                      <span className="text-xs font-mono text-[var(--text-sub)]">
                        {sessionStats.latestPrediction?.latencyMs ?? 0} ms
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[var(--text-sub)] truncate">
                      {sessionStats.committedCount} committed · {sessionStats.rejectedCount} filtered
                    </p>
                  </div>
                </div>
              </div>

              {/* Center: Live Confidence Ring Gauge (4 cols) */}
              <div className="lg:col-span-4 flex flex-col items-center gap-3">
                <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--text-sub)]">
                  Latest Frame Confidence
                </span>
                <div className="relative h-32 w-32 flex items-center justify-center">
                  <svg className="h-32 w-32 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                    <defs>
                      <linearGradient id={confRingGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="var(--accent-cyan)" />
                        <stop offset="100%" stopColor="var(--accent-blue)" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="56"
                      cy="56"
                      r="46"
                      fill="transparent"
                      stroke="currentColor"
                      strokeWidth="9"
                      className="text-[#C5D0DC] dark:text-white/10"
                    />
                    <circle
                      cx="56"
                      cy="56"
                      r="46"
                      fill="transparent"
                      stroke={`url(#${confRingGradId})`}
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 46}
                      strokeDashoffset={
                        2 *
                        Math.PI *
                        46 *
                        (1 - Math.min(1, Math.max(0, sessionStats.latestPrediction?.confidence || 0)))
                      }
                      className="transition-all duration-500 ease-out"
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <span className="font-display text-2xl font-extrabold text-[var(--text-main)] tabular-nums">
                      {Math.round((sessionStats.latestPrediction?.confidence || 0) * 100)}%
                    </span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-sub)]">
                      avg {sessionStats.avgConfidence.toFixed(0)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Latency Sparkline Card (4 cols) */}
              <div className="lg:col-span-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="uppercase tracking-[0.16em] text-[var(--text-sub)]">
                    Latency (Last {recentLatencySlice.length})
                  </span>
                  <span className="font-bold text-[var(--accent-cyan)] tabular-nums">
                    avg {sessionStats.avgLatencyMs} ms
                  </span>
                </div>

                <div className="h-24 w-full rounded-2xl bg-[#F0F3F7] dark:bg-[#05080D]/70 border border-[var(--border-subtle)] p-2.5 flex items-end">
                  <svg
                    viewBox="0 0 260 68"
                    className="w-full h-full overflow-visible"
                    preserveAspectRatio="none"
                    aria-label="Live inference latency trend"
                  >
                    <defs>
                      <linearGradient id={sparkGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="var(--accent-cyan)" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="var(--accent-cyan)" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {recentLatencySlice.length > 1 && (() => {
                      const maxLat = Math.max(...recentLatencySlice.map((s) => s.latencyMs || 10), 40);
                      const pts = recentLatencySlice.map((item, idx) => {
                        const x = (idx / Math.max(1, recentLatencySlice.length - 1)) * 260;
                        const y = 62 - ((item.latencyMs || 0) / maxLat) * 52;
                        return { x, y };
                      });
                      const lineStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                      const areaStr = `0,64 ${lineStr} 260,64`;
                      return (
                        <>
                          <polygon points={areaStr} fill={`url(#${sparkGradId})`} />
                          <polyline
                            fill="none"
                            stroke="var(--accent-cyan)"
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={lineStr}
                          />
                          <circle
                            cx={pts[pts.length - 1].x}
                            cy={pts[pts.length - 1].y}
                            r="3.5"
                            fill="var(--accent-cyan)"
                          />
                        </>
                      );
                    })()}
                  </svg>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-sub)]">
                  <span>Min: {sessionStats.minLatencyMs} ms</span>
                  <span>Peak: {sessionStats.maxLatencyMs} ms</span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ============================================================= */}
        {/* 4. MAIN TWO-COLUMN ANALYST WORKSPACE                          */}
        {/* ============================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (7 cols): Live Session Telemetry & Token Heatmap */}
          <section
            aria-label="Session Timeline and Letter Frequency"
            className="lg:col-span-7 glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-6 relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[var(--accent-cyan)] to-transparent opacity-60" />

            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-card)]">
              <div>
                <div className="flex items-center gap-2">
                  <FiTrendingUp className="h-4 w-4 text-[var(--accent-cyan)]" />
                  <h2 className="font-display text-lg font-bold text-[var(--text-main)]">
                    Session Telemetry &amp; Token Mix
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-sub)] mt-0.5">
                  Per-frame inference stability and live recognized token counts across 28 ONNX classes.
                </p>
              </div>

              <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 p-1 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setTimelineMetric('confidence')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    timelineMetric === 'confidence'
                      ? 'bg-gradient-to-r from-[#00D9FF] to-[#168BFF] text-slate-950 font-bold shadow-sm'
                      : 'text-[var(--text-sub)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Confidence
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineMetric('latency')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    timelineMetric === 'latency'
                      ? 'bg-gradient-to-r from-[#00D9FF] to-[#168BFF] text-slate-950 font-bold shadow-sm'
                      : 'text-[var(--text-sub)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Latency
                </button>
              </div>
            </div>

            {/* Area Trend Chart */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  {timelineMetric === 'confidence'
                    ? 'Confidence Trajectory (Last 30 Events)'
                    : 'Inference Latency Trajectory (Last 30 Events)'}
                </span>
                <span className="text-[11px] font-mono text-[var(--accent-cyan)]">
                  {hasSession ? `${recentConfSlice.length} frames plotted` : 'Awaiting stream'}
                </span>
              </div>

              <div className="h-44 w-full rounded-2xl bg-[#F0F3F7] dark:bg-[#05080D]/65 border border-[var(--border-subtle)] p-4 flex items-center justify-center relative">
                {!hasSession ? (
                  <div className="text-center space-y-1.5">
                    <FiActivity className="h-6 w-6 text-[var(--text-muted)] mx-auto opacity-60" />
                    <p className="text-xs font-mono text-[var(--text-sub)]">
                      Start Live Recognition to populate real-time trajectory curves
                    </p>
                  </div>
                ) : (
                  <svg viewBox="0 0 460 130" className="w-full h-full overflow-visible">
                    <defs>
                      <linearGradient id={areaGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="var(--accent-cyan)" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="var(--accent-cyan)" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal guide lines */}
                    {[25, 65, 105].map((yPos) => (
                      <line
                        key={yPos}
                        x1="28"
                        y1={yPos}
                        x2="452"
                        y2={yPos}
                        stroke="currentColor"
                        strokeDasharray="3 4"
                        className="text-[#C5D0DC] dark:text-white/10"
                      />
                    ))}

                    {timelineMetric === 'confidence' ? (
                      <>
                        <text x="0" y="29" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                          100%
                        </text>
                        <text x="4" y="69" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                          50%
                        </text>
                        <text x="10" y="109" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                          0%
                        </text>
                      </>
                    ) : (
                      (() => {
                        const maxL = Math.max(...recentConfSlice.map((s) => s.latencyMs || 10), 40);
                        return (
                          <>
                            <text x="0" y="29" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                              {maxL}ms
                            </text>
                            <text x="4" y="69" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                              {Math.round(maxL / 2)}ms
                            </text>
                            <text x="10" y="109" fontSize="9" fill="currentColor" className="font-mono text-[var(--text-muted)]">
                              0ms
                            </text>
                          </>
                        );
                      })()
                    )}

                    {recentConfSlice.length > 0 && (() => {
                      const maxL = Math.max(...recentConfSlice.map((s) => s.latencyMs || 10), 40);
                      const pts = recentConfSlice.map((item, idx) => {
                        const x =
                          recentConfSlice.length === 1
                            ? 240
                            : 32 + (idx / (recentConfSlice.length - 1)) * 416;
                        const norm =
                          timelineMetric === 'confidence'
                            ? Math.min(1, Math.max(0, item.confidence || 0))
                            : Math.min(1, Math.max(0, (item.latencyMs || 0) / maxL));
                        const y = 110 - norm * 88;
                        return { x, y, item };
                      });

                      const polyLine = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                      const polyArea = `${pts[0].x.toFixed(1)},112 ${polyLine} ${pts[pts.length - 1].x.toFixed(1)},112`;

                      return (
                        <>
                          {pts.length > 1 && (
                            <>
                              <polygon points={polyArea} fill={`url(#${areaGradId})`} />
                              <polyline
                                fill="none"
                                stroke="var(--accent-cyan)"
                                strokeWidth="2.5"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                points={polyLine}
                              />
                            </>
                          )}
                          {pts.map((p, idx) => (
                            <circle
                              key={idx}
                              cx={p.x}
                              cy={p.y}
                              r="3.2"
                              fill={p.item.status === 'committed' ? 'var(--accent-cyan)' : '#F59E0B'}
                            />
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                )}
              </div>
            </div>

            {/* Live Token Heatmap (28 classes: A-Z, DEL, SPACE) */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  Live Token Frequency Heatmap (28 Classes)
                </span>
                <span className="text-[11px] font-mono text-[var(--text-sub)]">
                  Counts from current session
                </span>
              </div>

              <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                {SESSION_TOKENS_ALL.map((token) => {
                  const count = sessionStats.tokenCounts[token] || 0;
                  const intensity = count > 0 ? Math.max(0.22, count / maxTokenCount) : 0;
                  const isControl = token === 'DEL' || token === 'SPACE';
                  return (
                    <div
                      key={token}
                      className={`min-h-[3.1rem] rounded-xl border flex flex-col items-center justify-center px-1 py-1 text-center transition-all ${
                        isControl ? 'col-span-2' : ''
                      } ${
                        count > 0
                          ? 'border-[var(--accent-cyan)] shadow-sm'
                          : 'border-[var(--border-card)] bg-[#F0F3F7]/80 dark:bg-[#05080D]/55'
                      }`}
                      style={
                        count > 0
                          ? { backgroundColor: `rgba(0, 217, 255, ${(0.1 + intensity * 0.22).toFixed(2)})` }
                          : undefined
                      }
                      title={`${token}: ${count} predictions`}
                    >
                      <span className="font-mono text-[11px] font-bold text-[var(--text-main)]">
                        {token}
                      </span>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          count > 0 ? 'text-[var(--accent-cyan)] font-semibold' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top Session Signs Breakdown (only shown when session active) */}
            {hasSession && sessionStats.topTokens.length > 0 && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/55 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                  <span>Most Frequent Session Tokens</span>
                  <span>Share of {sessionStats.totalPredictions} predictions</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {sessionStats.topTokens.map(([label, count]) => {
                    const pct = Math.round((count / sessionStats.totalPredictions) * 100);
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span className="font-bold text-[var(--text-main)]">{label}</span>
                          <span className="text-[var(--text-sub)]">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[var(--accent-cyan)] to-[var(--accent-blue)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN (5 cols): Offline A–Z Held-Out Benchmark Reference */}
          <section
            aria-label="Offline Validation Summary"
            className="lg:col-span-5 glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-5 relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-purple-400 to-transparent opacity-60" />

            <div className="flex items-start justify-between gap-2 pb-4 border-b border-[var(--border-card)]">
              <div>
                <div className="flex items-center gap-2">
                  <FiAward className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                  <h2 className="font-display text-lg font-bold text-[var(--text-main)]">
                    A–Z Held-Out Benchmark
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-sub)] mt-0.5">
                  Kaggle ASL Alphabet A–Z · {ANALYTICS_DATA.raw.total_samples.toLocaleString()} test frames (26 A–Z classes)
                </p>
              </div>
              <span className="shrink-0 text-[10px] font-mono uppercase bg-purple-500/12 text-purple-700 dark:text-purple-300 px-2.5 py-1 rounded-full border border-purple-500/30 font-semibold">
                Static Split
              </span>
            </div>

            {/* Honest Scope Note */}
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] font-mono text-amber-800 dark:text-amber-200 flex items-start gap-2.5 leading-relaxed">
              <FiAlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Evaluated on 1,762 held-out A–Z stills (26-class split). Active runtime serves 28 classes (A–Z, DEL, SPACE); no word model is active.
              </span>
            </div>

            {/* Validation Gauge + Accuracy vs Macro F1 Progress Bars */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 p-4 flex flex-col sm:flex-row items-center gap-5">
              <div className="relative h-28 w-28 flex items-center justify-center shrink-0">
                <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                  <defs>
                    <linearGradient id={valRingGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--accent-cyan)" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="56"
                    cy="56"
                    r="46"
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth="9"
                    className="text-[#C5D0DC] dark:text-white/10"
                  />
                  <circle
                    cx="56"
                    cy="56"
                    r="46"
                    fill="transparent"
                    stroke={`url(#${valRingGradId})`}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 46}
                    strokeDashoffset={
                      2 * Math.PI * 46 * (1 - benchmarkAccuracyPct / 100)
                    }
                  />
                </svg>
                <div className="absolute flex flex-col items-center text-center">
                  <span className="font-display text-xl font-extrabold text-[var(--text-main)] tabular-nums">
                    {benchmarkAccuracyShort}%
                  </span>
                  <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-sub)]">
                    Held-out
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-3">
                <div>
                  <div className="flex justify-between text-xs font-mono mb-1">
                    <span className="text-[var(--text-sub)]">Test Accuracy</span>
                    <span className="font-bold text-[var(--text-main)]">
                      {benchmarkAccuracyPct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent-blue)] rounded-full"
                      style={{ width: `${benchmarkAccuracyPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-mono mb-1">
                    <span className="text-[var(--text-sub)]">Macro F1-Score</span>
                    <span className="font-bold text-[var(--accent-cyan)]">
                      {benchmarkMacroF1Pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[var(--accent-cyan)] to-emerald-500 rounded-full"
                      style={{ width: `${benchmarkMacroF1Pct}%` }}
                    />
                  </div>
                </div>

                <div className="text-[11px] font-mono text-[var(--text-sub)] flex items-center justify-between pt-0.5">
                  <span>{ANALYTICS_DATA.confusions.totalCorrect}/{ANALYTICS_DATA.raw.total_samples} exact</span>
                  <span>26 A–Z classes</span>
                </div>
              </div>
            </div>

            {/* Attention Letters (< 100%) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)]">
                <span>Classes With Test Confusions ({attentionClasses.length})</span>
                <span>Click to inspect</span>
              </div>

              <div className="space-y-2">
                {attentionClasses.map((item) => {
                  const isSelected = selectedClassLabel === item.label;
                  return (
                    <div
                      key={item.label}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedClassLabel(item.label)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedClassLabel(item.label);
                        }
                      }}
                      className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between text-xs font-mono focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] outline-none ${
                        isSelected
                          ? 'border-[var(--accent-cyan)] bg-cyan-500/12 dark:bg-[#00D9FF]/15 shadow-sm'
                          : 'border-[var(--border-card)] bg-[#F0F3F7] dark:bg-[#05080D]/55 hover:border-[var(--accent-cyan)]/60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="h-7 w-7 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold flex items-center justify-center">
                          {item.label}
                        </span>
                        <div>
                          <span className="font-bold text-[var(--text-main)]">
                            Class {item.label}
                          </span>
                          <span className="text-[var(--text-sub)] ml-2 text-[11px]">
                            ({item.correct}/{item.support})
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="w-16 h-1.5 rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden hidden sm:block">
                          <div
                            className="h-full rounded-full bg-amber-500 dark:bg-amber-400"
                            style={{ width: `${item.accuracyRaw}%` }}
                          />
                        </div>
                        <span className="font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                          {item.accuracy.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Observed Confusions Chips */}
            <div className="pt-1">
              <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-sub)] block mb-2">
                Observed Test Confusions ({ANALYTICS_DATA.confusions.totalErrors} total)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ANALYTICS_DATA.confusions.testMisclassifications.map((conf, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => setSelectedClassLabel(conf.expected)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-[#F0F3F7] dark:bg-[#05080D]/60 border border-[var(--border-card)] hover:border-[var(--accent-cyan)] text-[var(--text-sub)] hover:text-[var(--text-main)] transition-colors"
                  >
                    <span className="text-[var(--text-main)] font-bold">{conf.expected}</span>
                    <span className="text-[var(--accent-cyan)]">&rarr;</span>
                    <span className="text-[var(--text-main)] font-bold">{conf.predicted}</span>
                    <span className="text-amber-700 dark:text-amber-300 font-semibold ml-0.5">
                      ({conf.samples}x)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* ============================================================= */}
        {/* 5. INTERACTIVE PER-CLASS VALIDATION EXPLORER (28 CLASSES)     */}
        {/* ============================================================= */}
        <section
          aria-label="Per-Class Accuracy Matrix"
          className="glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-5 relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[var(--accent-blue)] to-transparent opacity-60" />

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[var(--border-card)]">
            <div>
              <div className="flex items-center gap-2">
                <FiLayers className="h-4 w-4 text-[var(--accent-cyan)]" />
                <h2 className="font-display text-lg font-bold text-[var(--text-main)]">
                  Per-Class Validation Matrix (28 Classes: A–Z, DEL, SPACE)
                </h2>
              </div>
              <p className="text-xs text-[var(--text-sub)] mt-0.5">
                Inspect held-out A–Z test scores across 1,762 frames alongside the DEL and SPACE runtime control classes.
              </p>
            </div>

            {/* Filter & Sort Toolbar */}
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 p-1">
                <FiFilter className="h-3.5 w-3.5 text-[var(--text-sub)] ml-1.5 mr-0.5" />
                {[
                  { id: 'all', label: `All (${benchmarkClasses.length})` },
                  { id: 'attention', label: `Attention (${attentionClasses.length})` },
                  { id: 'perfect', label: '100%' },
                  { id: 'special', label: 'Controls & Dynamic' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setClassFilter(opt.id)}
                    className={`px-2 py-1 rounded-lg transition-all ${
                      classFilter === opt.id
                        ? 'bg-[var(--accent-cyan)] text-slate-950 font-bold'
                        : 'text-[var(--text-sub)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setClassSort((s) => (s === 'accuracy' ? 'alpha' : 'accuracy'))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60 px-3 py-1.5 text-[var(--text-sub)] hover:text-[var(--text-main)] hover:border-[var(--accent-cyan)] transition-colors"
              >
                <span>Sort: {classSort === 'accuracy' ? 'Lowest First' : 'A–Z'}</span>
              </button>
            </div>
          </div>

          {/* Class Tiles Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-9 lg:grid-cols-10 gap-2">
            {filteredPerClass.map((item) => {
              const isSelected = selectedClassLabel === item.label;
              const isPerfect = item.accuracy === 100;
              const hasAttention = item.hasAttention;
              const isControl = item.isControl;

              return (
                <button
                  type="button"
                  key={item.label}
                  onClick={() => setSelectedClassLabel(item.label)}
                  className={`p-2.5 rounded-xl border flex flex-col items-center justify-center transition-all cursor-pointer text-center relative focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] outline-none ${
                    isSelected
                      ? 'border-[var(--accent-cyan)] bg-cyan-500/15 dark:bg-[#00D9FF]/20 shadow-md scale-[1.03]'
                      : isControl
                      ? 'border-[var(--accent-blue)]/40 bg-blue-500/10 hover:border-[var(--accent-blue)]'
                      : hasAttention
                      ? 'border-amber-500/40 bg-amber-500/10 hover:border-amber-500'
                      : isPerfect
                      ? 'border-emerald-500/35 bg-emerald-500/8 hover:border-emerald-500'
                      : 'border-[var(--accent-cyan)]/35 bg-cyan-500/8 dark:bg-[#00D9FF]/8 hover:border-[var(--accent-cyan)]'
                  }`}
                >
                  <span className="font-mono text-sm font-bold text-[var(--text-main)]">
                    {item.label}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-sub)] mt-0.5 tabular-nums">
                    {isControl ? 'Control' : `${item.accuracy.toFixed(1)}%`}
                  </span>

                  {isControl && (
                    <span className="mt-1 text-[8px] font-mono uppercase bg-cyan-500/15 text-[#087F9B] dark:text-[#00D9FF] border border-cyan-500/30 px-1 rounded">
                      runtime
                    </span>
                  )}
                  {item.isDynamic && !isControl && (
                    <span className="mt-1 text-[8px] font-mono uppercase bg-[#FFFFFF] dark:bg-[#05080D]/80 text-[var(--text-sub)] border border-[var(--border-card)] px-1 rounded">
                      dynamic
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Band Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-[var(--text-sub)]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500/60" />
                100% Exact A–Z
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/35 border border-amber-500/60" />
                &lt; 100% Attention A–Z
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-500/35 border border-[var(--accent-blue)]/60" />
                Control (DEL / SPACE)
              </span>
            </div>
            <span>Showing {filteredPerClass.length} of {benchmarkClasses.length} classes</span>
          </div>

          {/* Selected Class Detail Inspector Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <span className="min-w-[3rem] px-2 h-12 rounded-2xl bg-gradient-to-br from-[#00D9FF] to-[#168BFF] text-slate-950 font-display font-extrabold text-base sm:text-lg flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(0,217,255,0.25)]">
                {selectedClassInfo.label}
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-[var(--text-main)] text-base">
                    Class {selectedClassInfo.label} {selectedClassInfo.isControl ? 'Control Spec' : 'Benchmark Detail'}
                  </span>
                  {selectedClassInfo.isControl && (
                    <span className="text-[10px] font-mono uppercase bg-cyan-500/15 text-[#087F9B] dark:text-[#00D9FF] border border-cyan-500/30 px-2 py-0.5 rounded-full">
                      Active 28-class runtime
                    </span>
                  )}
                  {selectedClassInfo.isDynamic && !selectedClassInfo.isControl && (
                    <span className="text-[10px] font-mono uppercase bg-[#FFFFFF] dark:bg-[#081522] text-[var(--text-sub)] border border-[var(--border-card)] px-2 py-0.5 rounded-full">
                      Dynamic ASL letter
                    </span>
                  )}
                  {selectedClassInfo.hasAttention && (
                    <span className="text-[10px] font-mono uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full">
                      Benchmark confusion
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-sub)] font-mono">
                  {selectedClassInfo.isControl
                    ? selectedClassInfo.handshape
                    : `${selectedClassInfo.correct} correct out of ${selectedClassInfo.support} held-out A–Z test frames · ${selectedClassInfo.handshape}`}
                </p>
                {selectedClassInfo.tip && (
                  <p className="text-[11px] font-mono text-[var(--text-sub)]">
                    Tip: {selectedClassInfo.tip}
                  </p>
                )}
                {selectedClassConfusions.length > 0 && (
                  <p className="text-[11px] font-mono text-amber-700 dark:text-amber-300">
                    Confusions:{' '}
                    {selectedClassConfusions
                      .map((c) => `${c.expected} → ${c.predicted} (${c.samples}x): ${c.explanation}`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-6 font-mono text-xs shrink-0 sm:justify-end">
              <div>
                <span className="text-[var(--text-sub)] block text-[11px]">
                  {selectedClassInfo.isControl ? 'Split Status' : 'Test Accuracy'}
                </span>
                <span className="text-lg font-bold text-[var(--accent-cyan)] tabular-nums">
                  {selectedClassInfo.isControl ? '28-Class Only' : `${selectedClassInfo.accuracy}%`}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-sub)] block text-[11px]">
                  {selectedClassInfo.isControl ? 'Live Role' : 'Correct / Total'}
                </span>
                <span className="text-lg font-bold text-[var(--text-main)] tabular-nums">
                  {selectedClassInfo.isControl
                    ? selectedClassInfo.label === 'DEL'
                      ? 'Backspace / Swipe'
                      : 'Word Space'
                    : `${selectedClassInfo.correct}/${selectedClassInfo.support}`}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================= */}
        {/* 6. RECENT SESSION PREDICTIONS TABLE                           */}
        {/* ============================================================= */}
        <section
          aria-label="Recent Predictions Table"
          className="glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-4 relative overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-card)]">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text-main)]">
                Recent Session Predictions (Last 20)
              </h2>
              <p className="text-xs text-[var(--text-sub)] mt-0.5">
                Per-frame timestamps, tokens, confidence scores, and debouncer commit state.
              </p>
            </div>
            <span className="text-[10px] font-mono uppercase bg-cyan-500/12 dark:bg-[#00D9FF]/12 text-[#087F9B] dark:text-[#00D9FF] px-2.5 py-1 rounded-full border border-[#087F9B]/30 dark:border-[#00D9FF]/30 font-semibold">
              Live session log
            </span>
          </div>

          {!hasSession ? (
            <div className="py-8 text-center text-xs font-mono text-[var(--text-sub)]">
              No live predictions recorded yet. Launch the Live Demo to stream recognition events.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-[var(--border-card)] text-[11px] uppercase tracking-wider text-[var(--text-sub)]">
                    <th className="py-2.5 px-3 font-semibold">Time</th>
                    <th className="py-2.5 px-3 font-semibold">Token</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Confidence</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Latency</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-card)]">
                  {sessionRecords
                    .slice(-20)
                    .reverse()
                    .map((item, idx) => {
                      const pct = Math.round((item.confidence || 0) * 100);
                      return (
                        <tr
                          key={`${item.ts || 't'}-${idx}`}
                          className="hover:bg-[var(--bg-card-hover)] transition-colors text-[var(--text-main)]"
                        >
                          <td className="py-2.5 px-3 text-[var(--text-sub)] whitespace-nowrap">
                            {new Date(item.ts).toLocaleTimeString()}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-[var(--accent-cyan)]">
                            {item.label}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center justify-end gap-2.5">
                              <span className="hidden sm:inline-block w-16 h-1.5 rounded-full bg-[#DCE4ED] dark:bg-white/10 overflow-hidden">
                                <span
                                  className="block h-full rounded-full bg-gradient-to-r from-[var(--accent-cyan)] to-[var(--accent-blue)]"
                                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                />
                              </span>
                              <span className="tabular-nums w-9 text-right">{pct}%</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right text-[var(--text-sub)] tabular-nums">
                            {item.latencyMs || 0} ms
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] border font-semibold ${
                                item.status === 'committed'
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {item.status === 'committed' && (
                                <FiCheckCircle className="h-3 w-3" />
                              )}
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ============================================================= */}
        {/* 7. MODEL ARCHITECTURE & RUNTIME STATUS CARD                   */}
        {/* ============================================================= */}
        <section
          aria-label="Model Status Information"
          className="glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-4 relative overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-card)]">
            <div>
              <div className="flex items-center gap-2">
                <FiDatabase className="h-4 w-4 text-[var(--accent-cyan)]" />
                <h2 className="font-display text-lg font-bold text-[var(--text-main)]">
                  Model Status &amp; Active Architecture
                </h2>
              </div>
              <p className="text-xs text-[var(--text-sub)] mt-0.5">
                Runtime telemetry reported by <code className="font-mono text-[var(--accent-cyan)]">/api/v1/ai/model-status</code> and local ONNX runtime.
              </p>
            </div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--text-sub)] bg-[#F0F3F7] dark:bg-[#05080D]/60 px-2.5 py-1 rounded-full border border-[var(--border-card)]">
              <FiShield className="h-3 w-3 text-[var(--accent-cyan)]" />
              28-Class Alphabet Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs font-mono">
            <div className="p-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
              <span className="text-[var(--text-sub)] block text-[11px]">Inference Engine</span>
              <span className="text-sm font-bold text-[var(--text-main)] mt-1 block">
                {modelStatus.loading
                  ? 'Checking...'
                  : modelStatus.online
                  ? `Browser ONNX + API (${modelStatus.engine})`
                  : 'Browser ONNX Runtime Web'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
              <span className="text-[var(--text-sub)] block text-[11px]">Active Vocabulary</span>
              <span className="text-sm font-bold text-[var(--text-main)] mt-1 block">
                {modelStatus.online
                  ? `${modelStatus.labelsCount} classes (A–Z, DEL, SPACE)`
                  : '28 classes (A–Z, DEL, SPACE)'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
              <span className="text-[var(--text-sub)] block text-[11px]">Input Vector Mode</span>
              <span className="text-sm font-bold text-[var(--text-main)] mt-1 block">
                {modelStatus.windowSize > 1
                  ? `${modelStatus.windowSize} frames`
                  : 'Single-frame (90D vector)'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[#F0F3F7] dark:bg-[#05080D]/60">
              <span className="text-[var(--text-sub)] block text-[11px]">Vocabulary Scope</span>
              <span className="text-sm font-bold text-amber-700 dark:text-amber-300 mt-1 block">
                Alphabet &amp; Control Only (Words inactive)
              </span>
            </div>
          </div>
        </section>

        {/* ============================================================= */}
        {/* 8. EVALUATION NOTES & DISCLAIMERS FOOTER                      */}
        {/* ============================================================= */}
        <aside
          aria-label="Evaluation Notes and Disclaimers"
          className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-2 text-xs font-mono text-[var(--text-sub)]"
        >
          <div className="flex items-center gap-1.5 font-bold text-[var(--text-main)] mb-0.5">
            <FiHelpCircle className="h-4 w-4 text-[var(--accent-cyan)]" />
            <span>Evaluation Notes &amp; Disclaimers</span>
          </div>
          <ul className="list-disc list-inside space-y-1">
            <li className="leading-relaxed">
              Held-out benchmark covers {ANALYTICS_DATA.raw.total_samples.toLocaleString()} un-augmented Kaggle ASL A–Z test frames (26 classes, {benchmarkAccuracyPct}% accuracy).
            </li>
            <li className="leading-relaxed">
              Active browser model runs 28 classes (A–Z plus DEL and SPACE controls) via 90D ONNX Runtime Web; the held-out benchmark covers the 26 A–Z alphabet classes.
            </li>
            <li className="leading-relaxed">
              DEL and SPACE runtime controls were added after the 26-class A–Z benchmark snapshot; in Live Demo, deletion is triggered via horizontal left-swipe detection.
            </li>
            <li className="leading-relaxed">
              Live webcam accuracy varies with lighting, camera framing, hand orientation, and signer distance.
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
