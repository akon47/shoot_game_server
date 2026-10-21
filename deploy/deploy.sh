#!/usr/bin/env bash
# Runs ON the shoot-game VM (invoked by Jenkins over ssh, or by an operator):
#   WEB_TAG=12 SERVER_TAG=12 ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

export WEB_TAG="${WEB_TAG:-latest}"
export SERVER_TAG="${SERVER_TAG:-latest}"
mkdir -p data
# Remember the deployed tags so later manual `docker compose` commands use the same images.
printf 'WEB_TAG=%s\nSERVER_TAG=%s\n' "$WEB_TAG" "$SERVER_TAG" > .env

echo "[deploy] web=${WEB_TAG} server=${SERVER_TAG}"
docker compose pull --quiet
docker compose up -d --remove-orphans --wait --wait-timeout 90
docker image prune -f >/dev/null 2>&1 || true
docker compose ps
