"""AI-service Batch 3 security, schema & concurrency regression tests."""
from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ['AI_PORT'] = '8000'
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import _SecurityGuardMiddleware, create_app  # noqa: E402
from app.services.model_loader import ModelManager  # noqa: E402
from app.services.sequence_buffer import FrameBuffer  # noqa: E402
from app.services.tts_service import TTSManager  # noqa: E402
from app.utils import landmarks  # noqa: E402
from app.utils.envelope import ApiError  # noqa: E402

passed = failed = 0


def check(name: str, ok: bool) -> None:
    global passed, failed
    if ok:
        passed += 1
        print(f'  [PASS] {name}')
    else:
        failed += 1
        print(f'  [FAIL] {name}')


def main() -> None:
    err = ApiError(400, 'TEST_CODE', 'test message')
    check('ApiError exposes .message attribute', getattr(err, 'message', None) == 'test message')

    # Path traversal confinement in ModelManager
    models_dir = Path(__file__).resolve().parent.parent / 'models'
    traversal_mgr = ModelManager(models_dir, model_name='../../outside_model.keras')
    check('ModelManager rejects path traversal model_name and falls back safely',
          traversal_mgr.engine.id == 'rule' and traversal_mgr.engine.status()['fallback'] is True)

    traversal_mgr2 = ModelManager(models_dir, model_path=Path('../../../outside_model.keras'))
    check('ModelManager rejects path traversal model_path and falls back safely',
          traversal_mgr2.engine.id == 'rule')

    # Unicode uppercase expansion in TTS ('ß' -> 'SS')
    tts = TTSManager('tone')
    res = tts.synthesize('Straße', lang='de')
    check('TTSManager handles Unicode expansion like ß without crashing',
          res['engine'] == 'tone' and res['format'] == 'wav' and len(res['audioBase64']) > 100)

    # FrameBuffer timestamp validation
    buf = FrameBuffer(maxlen=10, min_frames=2)
    hand = landmarks.generate_hand('open')
    nan_rejected = False
    try:
        buf.push(hand, ts=float('nan'))
    except ApiError as exc:
        nan_rejected = exc.code == 'INVALID_TIMESTAMP'
    check('FrameBuffer rejects NaN timestamp', nan_rejected)

    bool_rejected = False
    try:
        buf.push(hand, ts=True)  # type: ignore[arg-type]
    except ApiError as exc:
        bool_rejected = exc.code == 'INVALID_TIMESTAMP'
    check('FrameBuffer rejects bool timestamp', bool_rejected)

    app = create_app()
    with TestClient(app) as client:
        ms = client.get('/api/v1/model-status').json()['data']
        model_path = ms.get('modelPath')
        check('model-status does not expose absolute host OS filesystem path',
              model_path is None or ('/' not in str(model_path) and '\\' not in str(model_path)))

        bad_lang = client.post('/api/v1/text-to-speech', json={'text': 'hello', 'lang': '../../bad'})
        check('TTS rejects malformed lang string (422)', bad_lang.status_code == 422)

        bool_lm = client.post('/api/v1/predict', json={'landmarks': [[True, 0.2, 0.3]] * 21})
        check('predict rejects boolean landmark coordinates (422)', bool_lm.status_code == 422)

        bad_method = client.patch('/api/v1/predict')
        check('unsupported HTTP method keeps envelope + METHOD_NOT_ALLOWED',
              bad_method.status_code == 405 and bad_method.json()['error']['code'] == 'METHOD_NOT_ALLOWED')

    # Internal token & body size limit checks using isolated ASGI wrapper
    async def dummy_app(scope, receive, send):
        from fastapi.responses import JSONResponse
        resp = JSONResponse({'ok': True})
        await resp(scope, receive, send)

    guarded = _SecurityGuardMiddleware(dummy_app, max_body_bytes=64, internal_secret='secret-123')
    from fastapi import FastAPI
    wrapper = FastAPI()
    wrapper.mount('/', guarded)
    with TestClient(wrapper) as c:
        h = c.get('/health')
        u = c.post('/api/v1/predict', json={'a': 1})
        ok_auth = c.post('/api/v1/predict', json={'a': 1}, headers={'X-Internal-Token': 'secret-123'})
        too_big = c.post('/api/v1/predict', json={'data': 'x' * 128}, headers={'X-Internal-Token': 'secret-123'})
        check('Internal token guard allows /health without token', h.status_code == 200)
        check('Internal token guard blocks unauthenticated /api/v1/* (401)', u.status_code == 401)
        check('Internal token guard allows matching X-Internal-Token', ok_auth.status_code == 200)
        check('Body size middleware rejects > max_body_bytes with 413', too_big.status_code == 413)

    print(f'\n{passed} passed, {failed} failed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
