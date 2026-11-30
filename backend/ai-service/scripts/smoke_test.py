# ─────────────────────────────────────────────────────────────
#  scripts/smoke_test.py — endpoint verification, stdlib only
#  Boots the real app in-process (no server needed), then hits every
#  endpoint over the ASGI transport with synthetic hands + text:
#    /health · /model-status · /predict · /predict-sequence ·
#    /text-to-speech + envelope/error-shape negatives.
#  Run:  python scripts/smoke_test.py
#  ─────────────────────────────────────────────────────────────
from __future__ import annotations

import base64
import json
import os
import sys

os.environ['AI_PORT'] = '8000'

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402 (env first)

from app.main import app  # noqa: E402
from app.utils import landmarks  # noqa: E402

# Phase 8: are real TensorFlow weights present? The suite runs BOTH
# modes — rule-only (no weights) and trained model-backed — without failing.
from pathlib import Path  # noqa: E402
ROOT = Path(__file__).resolve().parent.parent
ACTIVE_MODEL = (ROOT / 'models' / 'alphabet_landmark_model.keras').exists()

# Self-contained 21x3 MediaPipe reference landmark samples (from tracked
# frontend/scripts/dataset_reference_landmarks.json) so CI runs without
# requiring gitignored data/asl_X.npy or data/asl_y.npy.
_REFERENCE_HANDS: dict[str, list[list[float]]] = {
    'A': [
        [0.4411695599555969, 0.5799075961112976, -1.4636984246862994e-07],
        [0.5651856660842896, 0.5089606046676636, -0.030005071312189102],
        [0.6342301368713379, 0.3834158182144165, -0.04165557399392128],
        [0.6564711928367615, 0.269263356924057, -0.0575142577290535],
        [0.6379620432853699, 0.18175829946994781, -0.06730086356401443],
        [0.5684596300125122, 0.28464245796203613, -0.0008200431475415826],
        [0.5860490202903748, 0.21490655839443207, -0.0727522224187851],
        [0.5841974020004272, 0.31439608335494995, -0.11738743633031845],
        [0.5791367888450623, 0.393975168466568, -0.13415208458900452],
        [0.4879167377948761, 0.2901797890663147, -0.009911103174090385],
        [0.5196574330329895, 0.23759280145168304, -0.09492196887731552],
        [0.524951696395874, 0.3587876558303833, -0.12512244284152985],
        [0.5203076004981995, 0.445548415184021, -0.12569376826286316],
        [0.41002851724624634, 0.3063495457172394, -0.028772182762622833],
        [0.44792547821998596, 0.28806158900260925, -0.11444903910160065],
        [0.4571559429168701, 0.40302419662475586, -0.10965394973754883],
        [0.45339715480804443, 0.4749605059623718, -0.08155690133571625],
        [0.3303911089897156, 0.3240182101726532, -0.04981174319982529],
        [0.3811631202697754, 0.31721773743629456, -0.10523325949907303],
        [0.39200228452682495, 0.4004690647125244, -0.09580677002668381],
        [0.3937095105648041, 0.4531623125076294, -0.0726766511797905],
    ],
    'B': [
        [0.5451399087905884, 0.9171655178070068, 7.709315923420945e-07],
        [0.6707258820533752, 0.8639655709266663, -0.08346670866012573],
        [0.7533538937568665, 0.7410447001457214, -0.10843070596456528],
        [0.6952452063560486, 0.6333037614822388, -0.1230509951710701],
        [0.5932259559631348, 0.6229021549224854, -0.13680416345596313],
        [0.6776386499404907, 0.5534647703170776, -0.04640698805451393],
        [0.6785773038864136, 0.40323004126548767, -0.07651342451572418],
        [0.6660320162773132, 0.31567084789276123, -0.1103380098938942],
        [0.6519113779067993, 0.2414848506450653, -0.13745200634002686],
        [0.5949649810791016, 0.537091851234436, -0.03300795331597328],
        [0.5968930721282959, 0.3736363649368286, -0.05842460319399834],
        [0.5903017520904541, 0.26838114857673645, -0.09555616229772568],
        [0.5809740424156189, 0.18577265739440918, -0.12386038899421692],
        [0.5226476192474365, 0.5529131293296814, -0.029369214549660683],
        [0.5170614719390869, 0.3983862102031708, -0.05618390068411827],
        [0.515286922454834, 0.2994133234024048, -0.09384740144014359],
        [0.510794997215271, 0.22130745649337769, -0.12015838921070099],
        [0.4475210905075073, 0.5930460691452026, -0.03398381173610687],
        [0.44571453332901, 0.4700404703617096, -0.058920718729496],
        [0.44901466369628906, 0.3921992778778076, -0.07826004177331924],
        [0.4512946605682373, 0.3237123489379883, -0.09295732527971268],
    ],
    'D': [
        [0.4871225953102112, 0.8385207653045654, 7.554340299975593e-07],
        [0.6398063898086548, 0.7618001699447632, 0.12795132398605347],
        [0.7087970972061157, 0.7001818418502808, 0.17710378766059875],
        [0.7655158638954163, 0.6412699818611145, 0.18097218871116638],
        [0.7941939234733582, 0.556029200553894, 0.1785014271736145],
        [0.5473875999450684, 0.5413483381271362, 0.26714888215065],
        [0.5678985118865967, 0.4118686020374298, 0.3161383271217346],
        [0.5819797515869141, 0.32882755994796753, 0.3192542493343353],
        [0.5780916213989258, 0.26277610659599304, 0.311837375164032],
        [0.5326523184776306, 0.5310145616531372, 0.1803785264492035],
        [0.6456157565116882, 0.44154784083366394, 0.19598424434661865],
        [0.7321169972419739, 0.495106965303421, 0.15552568435668945],
        [0.7690393328666687, 0.5668668746948242, 0.13065873086452484],
        [0.5292720198631287, 0.5247941613197327, 0.09236370772123337],
        [0.6380504965782166, 0.42792779207229614, 0.10296684503555298],
        [0.7206670045852661, 0.4998478293418884, 0.06896305829286575],
        [0.7592868804931641, 0.583774209022522, 0.04592178389430046],
        [0.5478397607803345, 0.5194233059883118, 0.011289354413747787],
        [0.6169491410255432, 0.4215003252029419, 0.01807224191725254],
        [0.690338671207428, 0.4353792071342468, 0.0031303979922086],
        [0.7390789985656738, 0.46936607360839844, -0.010721174068748951],
    ],
}


def _real_letter_frames(letter: str, n: int = 3) -> list:
    """Return `n` copies of a real 21x3 reference hand for `letter`."""
    hand = _REFERENCE_HANDS[letter]
    return [[list(pt) for pt in hand] for _ in range(n)]


passed = failed = 0


def check(label: str, ok: bool) -> None:
    global passed, failed
    safe_label = label.encode('ascii', 'replace').decode('ascii')
    if ok:
        passed += 1
        print(f'  [PASS] {safe_label}')
    else:
        failed += 1
        print(f'  [FAIL] {safe_label}')


def run(client: TestClient) -> None:
    # ── health + model status ──────────────────────────────────
    h = client.get('/health')
    check('GET /health → 200 envelope', h.status_code == 200
          and h.json()['success'] is True
          and h.json()['data']['status'] == 'ok')

    m = client.get('/api/v1/model-status')
    ms = m.json()['data']
    if ACTIVE_MODEL:
        check('GET /model-status → tensorflow loaded + warmed up', m.status_code == 200
              and ms['engine'] == 'tensorflow' and ms['fallback'] is False
              and ms['inputMode'] in ('frame', 'sequence') and (ms['warmupMs'] or 0) > 0
              and ms['labelCount'] in (26, 27, 28)
              and ms['vocabulary']['words'] == [])
    else:
        check('GET /model-status → rule engine (no weights)', m.status_code == 200
              and ms['engine'] == 'rule' and ms['fallback'] is True)

    # ── /predict with synthetic hands ──────────────────────────
    open_hand = landmarks.generate_hand('open')
    r = client.post('/api/v1/predict', json={'landmarks': open_hand})
    d = r.json()['data']
    check('POST /predict (open) → processed without error', r.status_code == 200
          and d['engine'] in ('tensorflow', 'rule') and 'gesture' in d)
    check('latency reported', 'latencyMs' in d and d['latencyMs'] >= 0)

    r2 = client.post('/api/v1/predict', json={'landmarks': landmarks.generate_hand('fist')})
    check('POST /predict (fist) → 200 with letter prediction', r2.status_code == 200
          and len(r2.json()['data']['gesture']) == 1)

    r3 = client.post('/api/v1/predict', json={})
    check('POST /predict no frames → 400 NO_FRAMES', r3.status_code == 400
          and r3.json()['error']['code'] == 'NO_FRAMES')

    r4 = client.post('/api/v1/predict', json={'landmarks': [[0.0, 0.0, 0.0]]})
    check('POST /predict malformed hand → 400 INVALID_LANDMARKS', r4.status_code == 400
          and r4.json()['error']['code'] == 'INVALID_LANDMARKS')

    # ── /predict-sequence ──────────────────────────────────────
    # Use self-contained real landmark fixtures when Keras weights are active
    # (synthetic generate_hand() frames target RuleEngine fallback only).
    frames = _real_letter_frames('B', n=3) if ACTIVE_MODEL else [landmarks.generate_hand('fist', seed=i) for i in range(3)]
    s = client.post('/api/v1/predict-sequence', json={'frames': frames})
    sd = s.json()['data']
    expected_sequence_gesture = 'B' if ACTIVE_MODEL else 'A'
    check('POST /predict-sequence fallback or real sample', s.status_code == 200
          and sd['gesture'] == expected_sequence_gesture and sd['frameCount'] == 3)

    mixed = _real_letter_frames('A', n=3) if ACTIVE_MODEL else [landmarks.generate_hand('fist', seed=i) for i in range(3)]
    s2 = client.post('/api/v1/predict-sequence', json={'frames': mixed})
    check('majority vote over real clip → A', s2.json()['data']['gesture'] == 'A')

    s3 = client.post('/api/v1/predict-sequence', json={'frames': [open_hand]})
    check('sequence < 2 frames → 400 SEQUENCE_TOO_SHORT', s3.status_code == 400
          and s3.json()['error']['code'] == 'SEQUENCE_TOO_SHORT')

    # ── Phase 8: TensorFlow inference (real weights) ──────
    if ACTIVE_MODEL:
        for cls in ['B', 'A', 'D']:
            frames = _real_letter_frames(cls, n=12)
            resp = client.post('/api/v1/predict-sequence', json={'frames': frames}).json()['data']
            check(f'Model 12-frame window → {cls} (letter)',
                  resp['gesture'] == cls and resp['type'] == 'letter'
                  and resp['engine'] == 'tensorflow'
                  and resp['windowSize'] == 12 and resp['smoothed'] is False)

        # Unknown Gesture Detection + threshold gate, proven on the
        # REAL model: a 1.0 threshold can never be met by softmax →
        # the very sequence that scored B becomes UNKNOWN.
        from app.services.prediction_pipeline import InferencePipeline  # noqa: E402
        strict = InferencePipeline(app.state.model, window=12, threshold=1.0)
        b_frames = _real_letter_frames('B', n=12)
        df = strict.predict_frames(b_frames)
        check('threshold gate → confident sequence degrades to UNKNOWN',
              df['gesture'] == 'UNKNOWN' and df['belowThreshold'] is True
              and df['scoresTop3'][0]['label'] == 'B')

        # Streaming: FrameBuffer holds frames → pending until window,
        # then EMA-smoothed letters (no flicker across 20 frames).
        stream = InferencePipeline(app.state.model, window=12, threshold=0.55)
        seen: list[str] = []
        b_frames_stream = _real_letter_frames('B', n=12)
        # feed the same real B window repeatedly to simulate a stable stream
        for i in range(20):
            r = stream.stream(b_frames_stream[i % len(b_frames_stream)])
            if not r['pending']:
                seen.append(r['gesture'])
        check('FrameBuffer + smoothing → pending, then stable B',
              len(seen) >= 2 and all(g == 'B' for g in seen[-3:]))
    else:
        print('  (TensorFlow checks skipped — no models/alphabet_landmark_model.keras; '
              'RuleEngine fallback checks completed)')

    # ── /text-to-speech ────────────────────────────────────────
    t = client.post('/api/v1/text-to-speech', json={'text': 'hello', 'lang': 'en'})
    td = t.json()['data']
    wav = base64.b64decode(td['audioBase64'])
    check('POST /text-to-speech → WAV blob', t.status_code == 200
          and td['engine'] == 'tone' and td['format'] == 'wav'
          and wav[:4] == b'RIFF' and len(wav) > 1000)

    t2 = client.post('/api/v1/text-to-speech', json={'text': '   '})
    check('whitespace-only text → 400 EMPTY_TEXT', t2.status_code == 400
          and t2.json()['error']['code'] == 'EMPTY_TEXT')

    t3 = client.post('/api/v1/text-to-speech', json={'text': ''})
    check('empty text → 422 (schema gate)', t3.status_code == 422
          and t3.json()['error']['code'] == 'VALIDATION_ERROR')

    # ── /process-frame (Phase 7 MediaPipe pipeline) ───────────
    pf = client.post('/api/v1/process-frame',
                     json={'hands': [landmarks.generate_hand('open'),
                                     landmarks.generate_hand('fist')]})
    pd_7 = pf.json()['data']
    check('POST /process-frame → two hands', pf.status_code == 200 and pd_7['count'] == 2)
    check('process-frame → connections = official 21 pairs',
          pd_7['connections'] == [
              [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
              [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
              [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]])

    h0 = pd_7['hands'][0]
    check('process-frame → hand has bbox + label + confidence + handedness',
          all(k in h0 for k in ('landmarks', 'bbox', 'label', 'confidence', 'handedness'))
          and len(h0['landmarks']) == 21 and h0['bbox']['w'] > 0)

    peace = landmarks.generate_hand('peace')
    mf = client.post('/api/v1/process-frame',
                     json={'hands': [peace], 'mirror': True})
    md_7 = mf.json()['data']
    check('process-frame mirror → x flipped + fps reported',
          md_7['mirrored'] is True
          and round(md_7['hands'][0]['landmarks'][8][0], 2) == round(1.0 - peace[8][0], 2)
          and isinstance(md_7['fps'], float))

    ni = client.post('/api/v1/process-frame', json={})
    check('process-frame empty → 400 NO_INPUT', ni.status_code == 400
          and ni.json()['error']['code'] == 'NO_INPUT')

    # ── envelope negatives ─────────────────────────────────────
    v = client.post('/api/v1/predict', json={'capture': 'not-a-bool'})
    check('schema violation → 422 VALIDATION_ERROR envelope', v.status_code == 422
          and v.json()['success'] is False
          and v.json()['error']['code'] == 'VALIDATION_ERROR')

    nf = client.get('/api/v1/nope')
    check('unknown route → 404 NOT_FOUND envelope', nf.status_code == 404
          and nf.json()['success'] is False)


if __name__ == '__main__':
    with TestClient(app) as client:   # context manager → lifespan runs
        run(client)
    print(f'\n{passed} passed, {failed} failed')
    sys.exit(1 if failed else 0)
