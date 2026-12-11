# ─────────────────────────────────────────────────────────────
#  logging.py — Logging setup + request logging
#  Console logging only (the process supervisor / Docker captures stdout).
#  A small ASGI middleware logs every request with its latency,
#  mirroring the gateway's morgan-style access log.
#  ─────────────────────────────────────────────────────────────
import logging
import time

_REQUEST_LOGGER = logging.getLogger('access')


def setup_logging(level: str = 'INFO') -> None:
    """Idempotent console logging config: ONE handler on the root logger,
    children propagate into it (no double prints)."""
    fmt = logging.Formatter(
        fmt='%(asctime)s %(levelname)-7s %(name)s — %(message)s',
        datefmt='%Y-%m-%dT%H:%M:%S',
    )
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(fmt)
        root.addHandler(handler)
    root.setLevel(level)
    for noisy in ('uvicorn.access', 'httpx'):
        logging.getLogger(noisy).setLevel(logging.WARNING)


class RequestLogMiddleware:
    """Pure ASGI middleware logging `METHOD /path -> status (duration_ms)`."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope.get('type') != 'http':
            await self.app(scope, receive, send)
            return

        start = time.perf_counter()
        status_code = 500
        method = scope.get('method', '?')
        path = scope.get('path', '')

        async def send_wrapper(message):
            nonlocal status_code
            if message.get('type') == 'http.response.start':
                status_code = int(message.get('status', 500))
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            duration_ms = round((time.perf_counter() - start) * 1000, 1)
            _REQUEST_LOGGER.info(
                '%s %s -> %s (%sms)',
                method,
                path,
                status_code,
                duration_ms,
            )