# Worker Fastrax → Neura ERP (cron en Coolify).
# Build desde la RAÍZ del repo neura-erp: `docker build -f dropshipping-worker/Dockerfile .`
FROM node:20-alpine

RUN apk add --no-cache tzdata curl \
  && cp /usr/share/zoneinfo/America/Asuncion /etc/localtime \
  && echo "America/Asuncion" > /etc/timezone

WORKDIR /app

# Las dependencias se instalan en /app (la raíz), no en dropshipping-worker/: los scripts
# viven en /app/scripts/fastrax y Node busca node_modules hacia arriba desde ahí. Así
# también `npx tsx` (que el scheduler lanza con cwd=/app) encuentra el tsx instalado.
COPY dropshipping-worker/package.json package.json
RUN npm install --omit=dev --no-audit --no-fund

# Copiamos SOLO lo necesario del repo ERP: el código del cliente Fastrax y los scripts.
COPY src/lib/fastrax src/lib/fastrax
COPY scripts/fastrax scripts/fastrax
COPY dropshipping-worker/scheduler.ts dropshipping-worker/scheduler.ts
COPY dropshipping-worker/tsconfig.json dropshipping-worker/tsconfig.json

# Variables de entorno se inyectan por Coolify (ver README).
# El scheduler toca /tmp/worker-alive cada minuto (ver latido() en scheduler.ts).
HEALTHCHECK --interval=5m --timeout=10s --start-period=60s --retries=3 \
  CMD test -f /tmp/worker-alive && find /tmp/worker-alive -mmin -5 | grep -q . || exit 1

CMD ["npx", "tsx", "dropshipping-worker/scheduler.ts"]
