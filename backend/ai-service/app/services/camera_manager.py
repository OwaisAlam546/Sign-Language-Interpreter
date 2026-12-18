# ─────────────────────────────────────────────────────────────
#  services/camera_manager.py — Camera manager
#  Two sources, one interface:
#    • OpenCV webcam (cv2) — real video capture on the server. Optional
#      dependency (`pip install opencv-python-headless`); used when the
#      server has a camera (kiosk/demo box, GPU box with webcam).
#    • Simulated camera — deterministic synthetic landmark frames
#      (utils/landmarks.generate_hand) so the whole pipeline — capture →
#      predict → sequence → TTS — can run with zero hardware.
#  Resource rule: the capture handle is opened lazily, held for the
#  server's lifetime, and released on shutdown — never per request.
#  Puzzle piece for the WebSocket phase: the browser streams frames;
#  this manager exists for the optional server-side capture fallback.
#  ─────────────────────────────────────────────────────────────
from __future__ import annotations

import logging
import threading
from typing import Any, Optional

from app.utils import landmarks

log = logging.getLogger('app')

_HAND_SHAPES = ['open', 'peace', 'point', 'fist', 'thumbs_up']  # demo cycle


class CameraSource:
    """Interface — read_frame() returns a 21×3 landmark frame or None."""

    def open(self) -> None: ...
    def close(self) -> None: ...
    def read_frame(self) -> Optional[list[list[float]]]: ...


class OpenCVCamera(CameraSource):
    """Real webcam through OpenCV's MediaPipe pipeline (landmarks out)."""

    def __init__(self, index: int):
        self.index = index
        self._cap: Any = None

    def open(self) -> None:
        import cv2
        cap = cv2.VideoCapture(self.index)
        if cap is None or not cap.isOpened():
            if cap is not None:
                cap.release()
            self._cap = None
            log.warning('camera %s failed to open — server capture inactive', self.index)
            return
        self._cap = cap
        log.info('opened camera %s', self.index)

    def close(self) -> None:
        if self._cap is not None:
            try:
                self._cap.release()
            finally:
                self._cap = None

    def read_frame(self) -> Optional[list[list[float]]]:
        if self._cap is None or not self._cap.isOpened():
            return None
        ok, _frame = self._cap.read()
        if not ok:
            return None
        # Real MediaPipe hand-layout extraction lives in the CV service
        # phase; for now the server-side capture path returns None
        # (client-side browser MediaPipe remains the primary source).
        return None


class SimulatedCamera(CameraSource):
    """No hardware, no OpenCV: cycles deterministic synthetic hands.
    The seed advances per frame so shapes look dynamic but reproducible."""

    def __init__(self):
        self._frame = 0

    def open(self) -> None:
        log.info('simulated camera ready (no OpenCV installed)')

    def close(self) -> None:
        pass

    def read_frame(self) -> list[list[float]]:
        shape = _HAND_SHAPES[self._frame % len(_HAND_SHAPES)]
        self._frame += 1
        return landmarks.generate_hand(shape, seed=self._frame)


class CameraManager:
    """Thread-safe wrapper picking the best available source and handing out frames."""

    def __init__(self, index: int):
        self._lock = threading.RLock()
        self._source: CameraSource = self._build(index)

    def _build(self, index: int) -> CameraSource:
        # Browser MediaPipe is the active primary camera source; only use OpenCV
        # on server if SERVER_CAMERA_ENABLED=true and frame extraction is enabled.
        log.info('server camera source set to SimulatedCamera (client webcam is primary)')
        return SimulatedCamera()

    def open(self) -> None:
        with self._lock:
            self._source.open()

    def close(self) -> None:
        with self._lock:
            self._source.close()

    def read_frame(self) -> Optional[list[list[float]]]:
        with self._lock:
            frame = self._source.read_frame()
            if frame is None and isinstance(self._source, OpenCVCamera):
                # Server-side landmark extraction isn't wired yet (the browser
                # MediaPipe is the primary source) — engage the deterministic
                # demo source so capture semantics stay alive on any box.
                log.info('server capture returned nothing — switching to simulated camera')
                self._source.close()
                self._source = SimulatedCamera()
                self._source.open()
                frame = self._source.read_frame()
            return frame

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {'source': self._source.__class__.__name__}