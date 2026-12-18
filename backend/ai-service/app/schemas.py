# ─────────────────────────────────────────────────────────────
#  schemas.py — Pydantic request/response models
#  FastAPI's validation layer. Shape rules (21×3 landmarks, min-length
#  sequences, text bounds) live here so the routers stay declarative;
#  structural deep-checks that need custom messages (e.g. INVALID_
#  LANDMARKS) live in the prediction service.
#  ─────────────────────────────────────────────────────────────
from __future__ import annotations

import math
from numbers import Real
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator


MAX_LANDMARK_ABS = 1_000_000.0


def _ensure_finite_point(pt: Any) -> None:
    if not isinstance(pt, (list, tuple)) or len(pt) != 3:
        raise ValueError('each point must be [x, y, z]')
    for v in pt:
        if isinstance(v, bool) or not isinstance(v, Real):
            raise ValueError('landmark coordinates must be finite numbers')
        fv = float(v)
        if not math.isfinite(fv) or abs(fv) > MAX_LANDMARK_ABS:
            raise ValueError('landmark coordinates must be finite bounded numbers')


def _contains_bool(obj: Any) -> bool:
    if isinstance(obj, bool):
        return True
    if isinstance(obj, (list, tuple)):
        return any(_contains_bool(item) for item in obj)
    return False


class PredictRequest(BaseModel):
    """POST /predict — one hand, either from the client or the server
    camera."""

    landmarks: Optional[list[list[float]]] = Field(default=None, max_length=63)   # 21 × [x, y, z]
    capture: bool = False                           # pull a camera frame instead
    sampleId: Optional[str] = Field(default=None, max_length=80)
    isLeftHand: bool = False
    sessionId: Optional[str] = Field(default=None, max_length=128)

    @field_validator('landmarks', mode='before')
    @classmethod
    def _reject_bool_landmarks(cls, value: Any) -> Any:
        if _contains_bool(value):
            raise ValueError('landmark coordinates must be finite numbers, not booleans')
        return value

    @field_validator('landmarks')
    @classmethod
    def _landmarks_finite(cls, value: Optional[list[list[float]]]) -> Optional[list[list[float]]]:
        if value is not None:
            for pt in value:
                if len(pt) > 3:
                    raise ValueError('each point cannot contain more than 3 coordinates')
                for v in pt:
                    fv = float(v)
                    if not math.isfinite(fv) or abs(fv) > MAX_LANDMARK_ABS:
                        raise ValueError('landmark coordinates must be finite bounded numbers')
        return value


class PredictSequenceRequest(BaseModel):
    """≥2 hand frames → one smoothed decision. Length is a DOMAIN rule
    (prediction service), shape is a schema rule."""
    frames: list[list[list[float]]] = Field(default_factory=list, max_length=120)
    strategy: Literal['majority', 'average'] = 'majority'
    sessionId: Optional[str] = Field(default=None, max_length=128)
    reset: bool = False

    @field_validator('frames', mode='before')
    @classmethod
    def _reject_bool_frames(cls, value: Any) -> Any:
        if _contains_bool(value):
            raise ValueError('landmark coordinates must be finite numbers, not booleans')
        return value

    @field_validator('frames')
    @classmethod
    def _frame_shape(cls, frames: list[list[list[float]]]) -> list[list[list[float]]]:
        if frames:
            for frame in frames:
                if len(frame) != 21:
                    raise ValueError('every frame must be 21 points of [x, y, z]')
                for pt in frame:
                    _ensure_finite_point(pt)
        return frames


class ProcessFrameRequest(BaseModel):
    """One pipeline frame → every hand in it. Two input modes:

    • image   — base64 JPEG/PNG → server-side MediaPipe Hands
                (needs the optional mediapipe + opencv deps)
    • hands   — client-sent 21×3 landmark sets (e.g. from the
                browser MediaPipe HandLandmarker) — always works.

    mirror=True flips the horizontal axis (selfie-style preview).
    """
    image: Optional[str] = Field(default=None, max_length=2_000_000)
    hands: Optional[list[list[list[float]]]] = Field(default=None, max_length=4)
    mirror: bool = False

    @field_validator('hands', mode='before')
    @classmethod
    def _reject_bool_hands(cls, value: Any) -> Any:
        if _contains_bool(value):
            raise ValueError('landmark coordinates must be finite numbers, not booleans')
        return value

    @field_validator('hands')
    @classmethod
    def _hands_finite(cls, hands: Optional[list[list[list[float]]]]) -> Optional[list[list[list[float]]]]:
        if hands is not None:
            for hand in hands:
                if len(hand) > 21:
                    raise ValueError('hand cannot contain more than 21 points')
                for pt in hand:
                    _ensure_finite_point(pt)
        return hands


class TTSRequest(BaseModel):
    """POST /text-to-speech — message → audio blob (base64)."""

    text: str = Field(min_length=1, max_length=500)
    lang: str = Field(
        default='en',
        min_length=2,
        max_length=8,
        pattern=r'^[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?$',
    )
