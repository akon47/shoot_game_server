# syntax=docker/dockerfile:1
# The server requires ../shoot_game/map_*.js (client repo checked out as a sibling directory), so the
# build context is the PARENT directory that holds both checkouts:
#   cd ..   (directory containing shoot_game_server/ and shoot_game/)
#   docker build -f shoot_game_server/Dockerfile --target test .                       # protocol smoke test
#   docker build -f shoot_game_server/Dockerfile --target runtime \
#                --build-arg APP_VERSION=<tag> -t akon47/shoot-game-server:<tag> .
# glibc (bookworm) rather than alpine: the Jenkins VM's kvm64 vCPU lacks SSE4.1 (see the funcia pipeline).

FROM node:22-bookworm-slim AS deps
WORKDIR /app/shoot_game_server
ENV CI=1
COPY shoot_game_server/package.json shoot_game_server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM deps AS app
COPY shoot_game_server/ ./
COPY shoot_game/map_*.js /app/shoot_game/
# Runtime data (chat history) lives in a volume; never ship a developer's local copy.
RUN rm -rf datas node_modules/.cache && mkdir -p datas

# Quality gate: start the server and run the protocol smoke test against it.
FROM app AS test
RUN (node server.js > /tmp/server.log 2>&1 &) \
 && sleep 2 \
 && node smoke-test.js \
 || { echo '--- server log ---'; cat /tmp/server.log; exit 1; }

FROM node:22-bookworm-slim AS runtime
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION}
WORKDIR /app/shoot_game_server
COPY --from=app /app /app
RUN chown -R node:node /app/shoot_game_server/datas
USER node
EXPOSE 8080
# The HTTP side answers 404 to plain GETs; reaching it at all proves the process is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/').then(r => process.exit(r.status === 404 ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
