# Health Hub: the isolated module container. It holds its own SQLite database, its own parsers
# and its own sync scheduler. It never mounts the api's data directory: the only thing it shares
# with openGym is the session check (GET /api/me) and, read only, GET /api/data for the strength
# workouts shown beside the health data.
FROM node:26-alpine

WORKDIR /app

# The build context is modules/health_hub (see docker-compose.yml). --omit=dev keeps the image
# to the one runtime dependency, fit-file-parser, and node:sqlite comes with Node itself.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY src ./src

# The database lives on a volume (./data/health-hub on the host). Create the directory as the
# runtime user so a fresh named/bind volume is writable; an existing host directory may still
# need `chown 1000:1000`, which README.md explains.
RUN mkdir -p /data && chown -R node:node /app /data

ENV NODE_ENV=production \
    PORT=3101 \
    DATA_DIR=/data

USER node

EXPOSE 3101

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget --spider -q "http://127.0.0.1:${PORT}/health-hub/api/health" || exit 1

CMD ["node", "src/server.js"]
