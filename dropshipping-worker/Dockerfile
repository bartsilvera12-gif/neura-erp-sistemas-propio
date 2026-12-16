# Worker Fastrax → Neura ERP (cron en Coolify).
# Build desde la RAÍZ del repo neura-erp: `docker build -f dropshipping-worker/Dockerfile .`
FROM node:20-alpine

RUN apk add --no-cache tzdata curl \
  && cp /usr/share/zoneinfo/America/Asuncion /etc/localtime \
  && echo "America/Asuncion" > /etc/timezone

WORKDIR /app

# Copiamos SOLO lo necesario del repo ERP: el código del cliente Fastrax y los scripts.
COPY dropshipping-worker/package.json dropshipping-worker/package.json
COPY src/lib/fastrax src/lib/fastrax
COPY scripts/fastrax scripts/fastrax
COPY dropshipping-worker/scheduler.ts dropshipping-worker/scheduler.ts
COPY dropshipping-worker/tsconfig.json dropshipping-worker/tsconfig.json

# Instalamos deps del worker (incluye tsx para ejecutar los .ts directo)
WORKDIR /app/dropshipping-worker
RUN npm install --omit=dev --no-audit --no-fund

# Variables de entorno se inyectan por Coolify (ver .env.example).
# Expone un endpoint healthcheck simple via /tmp/health
HEALTHCHECK --interval=5m --timeout=10s --start-period=30s --retries=3 \
  CMD test -f /tmp/worker-alive && find /tmp/worker-alive -mmin -5 | grep -q . || exit 1

# Toca el health-file en cada heartbeat (ver scheduler.ts) — por ahora cada arranque del container cuenta.
RUN touch /tmp/worker-alive

CMD ["npm", "run", "start"]
