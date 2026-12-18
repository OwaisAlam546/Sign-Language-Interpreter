# ─────────────────────────────────────────────────────────────
#  main.py — FastAPI app factory + lifecycle
#  Wire order matters:
#    1. logging    — before anything logs
#    2. services   — model (loaded ONCE), camera, prediction, TTS
#    3. error maps — envelope-consistent responses for every failure
#    4. routers    — /health at root (gateway probes this), the rest
#                    under /api/v1
#  Run:  uvicorn app.main:app --port 8000   (or `python -m app`)
#  ─────────────────────────────────────────────────────────────
from __future__ import annotations

import hmac
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import settings
from app.logging import RequestLogMiddleware, setup_logging
from app.routers import health, model_status, predict, predict_sequence, process_frame, tts
from app.services.camera_manager import CameraManager
from app.services.model_loader import ModelManager
from app.services.pipeline import HandPipeline
from app.services.prediction_service import PredictionService
from app.services.tts_service import TTSManager
from app.utils.envelope import ApiError

log = logging.getLogger('app')


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: build the heavy singletons once. Shutdown: release the
    camera and let the loop wind down (model lives in the process)."""
    model = ModelManager(
        settings.model_dir,
        model_name=settings.model_name,
        model_path=settings.model_path,
    )
    if settings.require_model and not model.engine.loaded:
        raise RuntimeError('AI_REQUIRE_MODEL=true but active Keras model failed to load')
    camera = CameraManager(settings.camera_index)
    camera.open()
    app.state.model = model
    app.state.camera = camera
    app.state.prediction = PredictionService(
        model, camera,
        window=settings.model_window,
        threshold=settings.confidence_threshold,
        alpha=settings.smoothing_alpha)
    app.state.tts = TTSManager(settings.tts_engine)
    app.state.pipeline = HandPipeline(model)
    log.info('startup complete — engine=%s, camera=%s, tts=%s, tracker=%s',
             model.engine.id, camera.status()['source'], settings.tts_engine,
             app.state.pipeline.tracker)
    try:
        yield
    finally:
        app.state.pipeline.close()
        camera.close()


class _SecurityGuardMiddleware:
    """Enforces body size bounds and optional X-Internal-Token shared secret."""

    def __init__(self, app, max_body_bytes: int, internal_secret: str | None) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes
        self.internal_secret = internal_secret
        self.internal_secret_bytes = internal_secret.encode('utf-8') if internal_secret else None

    async def __call__(self, scope, receive, send) -> None:
        if scope.get('type') != 'http':
            await self.app(scope, receive, send)
            return

        path = scope.get('path', '')
        method = str(scope.get('method', '')).upper()
        headers = {k.lower(): v for k, v in scope.get('headers', [])}

        async def send_with_headers(message):
            if message.get('type') == 'http.response.start':
                hdrs = list(message.get('headers', []))
                names = {k.lower() for k, _ in hdrs}
                if b'x-content-type-options' not in names:
                    hdrs.append((b'x-content-type-options', b'nosniff'))
                if b'cache-control' not in names:
                    hdrs.append((b'cache-control', b'no-store'))
                message = {**message, 'headers': hdrs}
            await send(message)

        if self.internal_secret_bytes and path.startswith('/api/v1') and method != 'OPTIONS':
            token = headers.get(b'x-internal-token', b'')
            if not hmac.compare_digest(token, self.internal_secret_bytes):
                resp = JSONResponse(
                    status_code=401,
                    content={'success': False, 'error': {'code': 'UNAUTHORIZED', 'message': 'invalid internal token'}},
                )
                await resp(scope, receive, send_with_headers)
                return

        cl_raw = headers.get(b'content-length')
        if cl_raw is not None:
            try:
                if int(cl_raw) > self.max_body_bytes:
                    resp = JSONResponse(
                        status_code=413,
                        content={'success': False, 'error': {'code': 'PAYLOAD_TOO_LARGE', 'message': 'request body too large'}},
                    )
                    await resp(scope, receive, send_with_headers)
                    return
            except ValueError:
                pass

        received = 0

        async def bounded_receive():
            nonlocal received
            message = await receive()
            if message.get('type') == 'http.request':
                received += len(message.get('body', b''))
                if received > self.max_body_bytes:
                    raise _BodyTooLarge()
            return message

        try:
            await self.app(scope, bounded_receive, send_with_headers)
        except _BodyTooLarge:
            resp = JSONResponse(
                status_code=413,
                content={'success': False, 'error': {'code': 'PAYLOAD_TOO_LARGE', 'message': 'request body too large'}},
            )
            await resp(scope, receive, send_with_headers)


class _BodyTooLarge(Exception):
    pass


def create_app() -> FastAPI:
    setup_logging(settings.log_level)
    hide_docs = bool(settings.internal_secret or settings.require_internal_auth)
    app = FastAPI(
        title=settings.service_name,
        version=settings.version,
        lifespan=lifespan,
        docs_url=None if hide_docs else '/api/docs',          # Disable public docs when internal auth is active
        openapi_url=None if hide_docs else '/openapi.json',
        redoc_url=None,
    )

    # Registration order (LIFO execution): SecurityGuard inner -> CORS middle -> RequestLog outer
    # so CORS preflight OPTIONS and 401/413 responses retain proper CORS headers.
    app.add_middleware(_SecurityGuardMiddleware,
                       max_body_bytes=settings.max_body_bytes,
                       internal_secret=settings.internal_secret)
    app.add_middleware(CORSMiddleware,
                       allow_origins=settings.cors_origins,
                       allow_methods=['GET', 'POST', 'OPTIONS'],
                       allow_headers=['Content-Type', 'X-Internal-Token'])
    app.add_middleware(RequestLogMiddleware)

    # ── error → envelope (mirrors the gateway's ApiError contract) ──
    @app.exception_handler(ApiError)
    async def on_api_error(_req: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status,
                            content={'success': False,
                                     'error': {'code': exc.code, 'message': str(exc)}})

    @app.exception_handler(RequestValidationError)
    async def on_validation_error(_req: Request, exc: RequestValidationError) -> JSONResponse:
        from fastapi.encoders import jsonable_encoder
        sanitized = []
        for err in exc.errors():
            clean = {k: v for k, v in err.items() if k != 'input'}
            sanitized.append(clean)
        return JSONResponse(status_code=422,
                            content={'success': False,
                                     'error': {'code': 'VALIDATION_ERROR',
                                               'message': 'request body failed validation',
                                               'details': jsonable_encoder(sanitized)}})

    @app.exception_handler(StarletteHTTPException)
    async def on_http_error(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
        """Unknown routes and unsupported methods keep the same envelope
        (the gateway-side contract expects { success, error } everywhere)."""
        code = {404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED'}.get(exc.status_code, 'HTTP_ERROR')
        return JSONResponse(status_code=exc.status_code,
                            content={'success': False,
                                     'error': {'code': code,
                                               'message': exc.detail}})

    @app.exception_handler(Exception)
    async def on_unexpected(_req: Request, exc: Exception) -> JSONResponse:
        log.exception('unhandled error: %s', exc)
        return JSONResponse(status_code=500,
                            content={'success': False,
                                     'error': {'code': 'INTERNAL_ERROR',
                                               'message': 'something went wrong'}})

    # ── routes ─────────────────────────────────────────────────
    # /health stays at the root — the gateway's /health/ai probes it
    app.include_router(health.router)
    for api_router in (predict.router, predict_sequence.router, process_frame.router,
                       model_status.router, tts.router):
        app.include_router(api_router, prefix='/api/v1')
    return app


app = create_app()