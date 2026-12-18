# ─────────────────────────────────────────────────────────────
#  services/prediction_service.py — Prediction service (facade)
#  Orchestrates model → result for one frame and for sequences:
#    • predict()          : single-frame classification
#    • predict_sequence() : many frames → one decision
#  Sequence requests now flow through the Phase-8 InferencePipeline
#  (window buffer → LSTM / rule vote → threshold → unknown →
#  smoothing), which keeps the old response keys (votes, perFrame,
#  strategy) for client parity and adds the pipeline fields
#  (type, windowSize, threshold, smoothed, scoresTop3).
#  Latency is measured here, outside the engine, so the client sees
#  true end-to-end cost.
#  ─────────────────────────────────────────────────────────────
from __future__ import annotations

import time
import math
from numbers import Real
from collections import Counter
from typing import Any, Optional

from app.services.camera_manager import CameraManager
from app.services.model_loader import ModelManager
from app.services.prediction_pipeline import InferencePipeline
from app.services.sequence_buffer import SequenceSessionManager
from app.utils.envelope import ApiError

_HAND_POINTS = 21
_POINT_N = 3  # x, y, z


def _validate_hand(hand: Any) -> list[list[float]]:
    """Structural guard: a hand is exactly 21 points × 3 floats."""
    ok = (
        isinstance(hand, list)
        and len(hand) == _HAND_POINTS
        and all(isinstance(p, list) and len(p) == _POINT_N
                and all(not isinstance(v, bool) and isinstance(v, Real) and math.isfinite(float(v)) for v in p)
                for p in hand)
    )
    if not ok:
        raise ApiError(400, 'INVALID_LANDMARKS',
                       'hand landmarks must be 21 finite numeric points of [x, y, z]')
    return hand


class PredictionService:
    def __init__(self, model: ModelManager, camera: CameraManager,
                 window: int = 12, threshold: float = 0.55,
                 alpha: float = 0.6):
        self._model = model
        self._camera = camera
        self.session_manager = SequenceSessionManager(
            model=model, window=window, threshold=threshold, alpha=alpha
        )

    @property
    def pipeline(self) -> InferencePipeline:
        return self.session_manager.get_or_create('default').pipeline

    @pipeline.setter
    def pipeline(self, p: InferencePipeline) -> None:
        self.session_manager.get_or_create('default').pipeline = p

    # ── single frame ───────────────────────────────────────────
    def predict(self, landmarks: Optional[list], capture: bool,
                sample_id: Optional[str], is_left_hand: bool = False) -> dict:
        source = 'client'
        if landmarks is None:
            if not capture:
                raise ApiError(400, 'NO_FRAMES',
                               'send "landmarks" or set capture=true')
            landmarks = self._camera.read_frame()
            source = 'camera'
            if landmarks is None:
                raise ApiError(503, 'CAMERA_UNAVAILABLE',
                               'camera produced no frame')
        hand = _validate_hand(landmarks)

        start = time.perf_counter()
        result = self._model.classify(hand, is_left_hand=is_left_hand)      # frame path (rule fallback for LSTMs)
        latency_ms = round((time.perf_counter() - start) * 1000, 2)

        engine_id = result.get('engine', self._model.engine.id)
        return {
            'gesture': result['gesture'],
            'confidence': result['confidence'],
            'type': self._model.vocabulary.type_of(result['gesture']),
            'engine': engine_id,                 # what ACTUALLY classified this frame
            'loadedModel': self._model.engine.id,  # what the service is running
            'fallbackUsed': engine_id == 'rule',
            'latencyMs': latency_ms,
            'source': source,
            'sampleId': sample_id,
        }

    # ── sequence (Phase-8 pipeline) ────────────────────────────
    def predict_sequence(self, frames: list, strategy: str = 'majority', session_id: Optional[str] = None) -> dict:
        if not isinstance(frames, list) or len(frames) < 2:
            raise ApiError(400, 'SEQUENCE_TOO_SHORT',
                           'send at least 2 frames for a sequence prediction')
        hands = [_validate_hand(f) for f in frames]

        if session_id is not None and not session_id.strip():
            raise ApiError(400, 'INVALID_SESSION_ID', 'sessionId cannot be blank')

        start = time.perf_counter()
        pipe = self.session_manager.create_ephemeral().pipeline

        if self._model.is_frame_model:
            votes = self._model.classify_batch(hands)
            engine_id = votes[0].get('engine', self._model.engine.id) if votes else self._model.engine.id
            counts = Counter(v['gesture'] for v in votes)
            if strategy == 'average':
                score: Counter = Counter()
                agg_probs: dict[str, float] = {}
                for v in votes:
                    score[v['gesture']] += v['confidence']
                    frame_probs = v.get('probs') or {v['gesture']: v['confidence']}
                    for lbl, prob in frame_probs.items():
                        agg_probs[lbl] = agg_probs.get(lbl, 0.0) + float(prob)
                avg_probs = {lbl: total / len(votes) for lbl, total in agg_probs.items()}
                result = pipe.decide_from_probs(avg_probs, engine_id, window_size=pipe.window)
                result['votes'] = dict(score)
            else:
                winner, winner_count = counts.most_common(1)[0]
                winner_confs = [float(v['confidence']) for v in votes if v['gesture'] == winner]
                winner_conf = sum(winner_confs) / len(winner_confs) if winner_confs else 0.0
                maj_probs: dict[str, float] = {winner: winner_conf}
                remaining = max(0.0, 1.0 - winner_conf)
                other_total = len(votes) - winner_count
                if other_total > 0 and remaining > 0.0:
                    for lbl, cnt in counts.items():
                        if lbl != winner:
                            maj_probs[lbl] = remaining * (cnt / other_total)
                result = pipe.decide_from_probs(maj_probs, engine_id, window_size=pipe.window)
                result['votes'] = dict(counts)
        else:
            result = pipe.predict_frames(hands)
            votes = [self._model.classify(h) for h in hands]
            if strategy == 'average':
                score = Counter()
                for v in votes:
                    score[v['gesture']] += v['confidence']
                result['votes'] = dict(score)
            else:
                result['votes'] = dict(Counter(v['gesture'] for v in votes))

        result['strategy'] = strategy
        result['frameCount'] = len(frames)
        result['perFrame'] = [
            {'frame': i, 'gesture': v['gesture'], 'confidence': v['confidence']}
            for i, v in enumerate(votes)
        ]
        if session_id:
            result['sessionId'] = session_id
        # True end-to-end cost — votes included, as the facade promises.
        result['latencyMs'] = round((time.perf_counter() - start) * 1000, 2)
        return result

    # ── streaming (per-frame, session-aware) ────────────────────
    def stream(self, hand: list[list[float]], session_id: Optional[str] = None, ts: Optional[float] = None) -> dict:
        validated = _validate_hand(hand)
        if session_id is not None and not session_id.strip():
            raise ApiError(400, 'INVALID_SESSION_ID', 'sessionId cannot be blank')
        session = self.session_manager.get_or_create(session_id)
        with session.lock:
            res = session.pipeline.stream(validated, ts=ts)
        if session_id:
            res['sessionId'] = session_id
        return res

    def reset_session(self, session_id: Optional[str] = None) -> bool:
        if session_id is not None and not session_id.strip():
            raise ApiError(400, 'INVALID_SESSION_ID', 'sessionId cannot be blank')
        sid = (session_id or 'default').strip() or 'default'
        return self.session_manager.reset(sid)
