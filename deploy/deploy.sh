#!/usr/bin/env bash
# Runs ON the shoot-game VM (invoked by Jenkins over ssh, or by an operator):
#   WEB_TAG=12 SERVER_TAG=12 ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

export WEB_TAG="${WEB_TAG:-latest}"
export SERVER_TAG="${SERVER_TAG:-latest}"
mkdir -p data secrets
chmod 700 secrets
# compose 의 secrets 는 파일이 있어야 뜬다. 키가 없으면 빈 파일(= 봇은 규칙 기반 대답만).
for f in anthropic-api-key hq-llm-token; do
  [ -f "secrets/$f" ] || { : > "secrets/$f"; chmod 600 "secrets/$f"; }
done
# Remember the deployed tags so later manual `docker compose` commands use the same images.
printf 'WEB_TAG=%s\nSERVER_TAG=%s\n' "$WEB_TAG" "$SERVER_TAG" > .env

echo "[deploy] web=${WEB_TAG} server=${SERVER_TAG}"
docker compose pull --quiet
docker compose up -d --remove-orphans --wait --wait-timeout 90
docker image prune -f >/dev/null 2>&1 || true
docker compose ps
