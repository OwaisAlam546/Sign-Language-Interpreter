# ── SignSpeak AI · inference service (FastAPI + TensorFlow) ──
# Model weights are baked into /app/models per build so image updates never
# serve stale weights from an old volume.
FROM python:3.11-slim

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    AI_HOST=0.0.0.0 \
    AI_PORT=8000

RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=appuser:appuser app ./app
COPY --chown=appuser:appuser models ./models

USER appuser

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import os, urllib.request; port = os.getenv('AI_PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=3)"

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host \"${AI_HOST:-0.0.0.0}\" --port \"${AI_PORT:-8000}\""]
