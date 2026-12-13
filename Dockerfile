FROM node:24-bookworm-slim AS web
WORKDIR /build
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY frontend/tsconfig.json frontend/next.config.ts frontend/postcss.config.mjs ./
COPY frontend/src/ src/
RUN npm run build && test -f out/index.html && test -f out/meeting/index.html

FROM python:3.13-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_ENV=production \
    DJANGO_DEBUG=0 \
    FRONTEND_DIST=/app/frontend/out \
    SQLITE_PATH=/var/data/db.sqlite3
COPY backend/requirements.txt backend/
RUN python -m pip install --no-cache-dir --requirement backend/requirements.txt && python -m pip check
COPY backend/manage.py backend/start.py backend/
COPY backend/config/ backend/config/
COPY backend/meetings/ backend/meetings/
COPY --from=web /build/out/ frontend/out/
# Railway mounts its root-owned volume at startup. Drop privileges before Django runs.
CMD ["python", "backend/start.py"]
