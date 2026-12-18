# ─────────────────────────────────────────────────────────────
#  config.py — AI service configuration
#  Single source of truth for everything environment-specific.
#  Values come from .env (never committed) or validated defaults.
# ─────────────────────────────────────────────────────────────
import os
import math
from pathlib import Path
from dataclasses import dataclass, field

from dotenv import load_dotenv

# .env lives next to this file (app/../.env → ai-service/.env)
_BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(_BASE_DIR / '.env')


def _cors_list(raw: str) -> list[str]:
    """'*' or a comma-separated origin list."""
    if raw.strip() == '*':
        return ['*']
    return [o.strip().rstrip('/') for o in raw.split(',') if o.strip()]


def _resolve_dir(raw: str | None, base: Path) -> Path:
    """Resolve directory path; relative paths are anchored to the service base dir."""
    if not raw or not raw.strip():
        return (base / 'models').resolve()
    p = Path(raw.strip())
    return (p if p.is_absolute() else (base / p)).resolve()


def _env_int(name: str, default: int, lo: int, hi: int) -> int:
    raw = os.getenv(name, str(default)).strip()
    try:
        val = int(raw)
    except ValueError as exc:
        raise ValueError(f'Invalid integer env var {name}={raw!r}') from exc
    if not (lo <= val <= hi):
        raise ValueError(f'Env var {name}={val} out of range [{lo}, {hi}]')
    return val


def _env_float(name: str, default: float, lo: float, hi: float) -> float:
    raw = os.getenv(name, str(default)).strip()
    try:
        val = float(raw)
    except ValueError as exc:
        raise ValueError(f'Invalid float env var {name}={raw!r}') from exc
    if not math.isfinite(val) or not (lo <= val <= hi):
        raise ValueError(f'Env var {name}={val} out of range [{lo}, {hi}]')
    return val


def _env_log_level(default: str = 'INFO') -> str:
    level = os.getenv('LOG_LEVEL', default).strip().upper()
    if level not in ('DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'):
        return default
    return level


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ('1', 'true', 'yes', 'on')


def _is_placeholder_secret(secret: str | None) -> bool:
    s = (secret or '').strip()
    return (
        not s
        or (s.startswith('<') and s.endswith('>'))
        or s.lower().startswith('change-me')
        or s.upper().startswith('CHANGE_ME')
    )


@dataclass
class Settings:
    host: str = field(default_factory=lambda: os.getenv('AI_HOST', '0.0.0.0'))
    port: int = field(default_factory=lambda: _env_int('AI_PORT', 8000, 1, 65535))
    # Where trained weights live — anchored to _BASE_DIR so it works from any CWD
    model_dir: Path = field(
        default_factory=lambda: _resolve_dir(os.getenv('AI_MODEL_DIR'), _BASE_DIR)
    )
    # Explicit model selection: AI_MODEL_NAME or AI_MODEL_PATH (confined to model_dir)
    model_name: str | None = field(
        default_factory=lambda: os.getenv('AI_MODEL_NAME', 'alphabet_landmark_model.keras').strip() or None
    )
    model_path: Path | None = field(
        default_factory=lambda: Path(os.getenv('AI_MODEL_PATH').strip()) if os.getenv('AI_MODEL_PATH', '').strip() else None
    )
    # tone = offline synthesized WAV fallback (zero dependencies)
    # gtts = real neural TTS (needs `pip install gTTS` + internet)
    tts_engine: str = field(default_factory=lambda: os.getenv('TTS_ENGINE', 'tone').strip().lower())
    tts_lang: str = field(default_factory=lambda: os.getenv('TTS_LANG', 'en').strip())
    cors_origins: list[str] = field(
        default_factory=lambda: _cors_list(os.getenv('CORS_ORIGINS', '*'))
    )
    log_level: str = field(default_factory=_env_log_level)
    # Camera index used by the optional OpenCV capture path
    camera_index: int = field(default_factory=lambda: _env_int('CAMERA_INDEX', 0, 0, 16))
    # ── Inference tuning ───────────────────────────────────────
    model_window: int = field(default_factory=lambda: _env_int('AI_MODEL_WINDOW', 12, 2, 120))
    confidence_threshold: float = field(
        default_factory=lambda: _env_float('AI_CONFIDENCE_THRESHOLD', 0.55, 0.0, 1.0)
    )
    smoothing_alpha: float = field(
        default_factory=lambda: _env_float('AI_SMOOTHING_ALPHA', 0.6, 0.0, 1.0)
    )
    version: str = '0.1.0'
    service_name: str = 'signspeak-ai'
    internal_secret: str | None = field(
        default_factory=lambda: os.getenv('AI_INTERNAL_SECRET', '').strip() or None
    )
    require_internal_auth: bool = field(
        default_factory=lambda: _env_bool('AI_REQUIRE_INTERNAL_AUTH', False)
    )
    require_model: bool = field(
        default_factory=lambda: _env_bool('AI_REQUIRE_MODEL', False)
    )
    max_body_bytes: int = field(
        default_factory=lambda: _env_int('AI_MAX_BODY_BYTES', 2_500_000, 65_536, 10_000_000)
    )

    def __post_init__(self) -> None:
        if self.require_internal_auth:
            if _is_placeholder_secret(self.internal_secret) or len(self.internal_secret or '') < 16:
                raise ValueError(
                    'Unsafe AI_INTERNAL_SECRET with AI_REQUIRE_INTERNAL_AUTH=true: '
                    'must be a non-placeholder secret >= 16 characters'
                )

    @classmethod
    def reload(cls) -> 'Settings':
        """Re-read .env and refresh module settings."""
        global settings
        load_dotenv(_BASE_DIR / '.env', override=True)
        settings = cls()
        return settings


settings = Settings()
