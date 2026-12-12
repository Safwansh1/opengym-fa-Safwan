#!/usr/bin/env bash
# Deploy openGym to this host: pull the newest main from the fork and rebuild the web and
# health-hub containers, then wait until the health probe answers through nginx (the same
# origin Tailscale serve forwards to).
#
#   ./deploy.sh              check, pull and deploy only when something changed
#   DEPLOY_FORCE=1 ./deploy.sh  rebuild even when the commit is already deployed
#   DEPLOY_ALLOW_DIRTY=1 ...   deploy over a dirty working tree (never pulls then)
#
# It is safe to run on a timer: a lock keeps two runs apart, and an unchanged commit exits 0
# without doing anything.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

REMOTE="${DEPLOY_REMOTE:-fork}"
BRANCH="${DEPLOY_BRANCH:-main}"
WEB_PORT="${DEPLOY_WEB_PORT:-8080}"
LOCK="${DEPLOY_LOCK:-/tmp/opengym-deploy.lock}"
STATE="${DEPLOY_STATE:-$HOME/.cache/opengym-deploy.sha}"

say() { echo "[deploy $(date -Is)] $*"; }

# One deploy at a time. The second run exits quietly instead of queueing.
exec 9>"$LOCK"
if ! flock -n 9; then say "another deploy is already running"; exit 0; fi

mkdir -p "$(dirname "$STATE")"
deployed="$(cat "$STATE" 2>/dev/null || true)"

if [ -n "$(git status --porcelain)" ] && [ "${DEPLOY_ALLOW_DIRTY:-0}" != "1" ]; then
  say "working tree is not clean, refusing to deploy"
  git status --short
  exit 1
fi

# Fetch is best effort: without network or an unlocked SSH key, a push made here can still
# deploy the local checkout.
fetched=0
if git fetch --quiet "$REMOTE" "$BRANCH" 2>/dev/null; then
  fetched=1
  target="$(git rev-parse "$REMOTE/$BRANCH")"
else
  say "could not fetch $REMOTE/$BRANCH, using the local checkout"
  target="$(git rev-parse HEAD)"
fi
local_sha="$(git rev-parse HEAD)"

if [ "$target" = "$deployed" ] && [ "$target" = "$local_sha" ] && [ "${DEPLOY_FORCE:-0}" != "1" ]; then
  say "already deployed ${target:0:9}, nothing to do"
  exit 0
fi

if [ "$fetched" = "1" ] && [ "$target" != "$local_sha" ]; then
  branch="$(git rev-parse --abbrev-ref HEAD)"
  if [ "$branch" != "$BRANCH" ]; then
    say "on branch $branch, expected $BRANCH"
    exit 1
  fi
  say "pulling ${local_sha:0:9} -> ${target:0:9}"
  git pull --ff-only "$REMOTE" "$BRANCH"
fi

say "building and starting web + health-hub at $(git rev-parse --short HEAD)"
docker compose up -d --build web health-hub

# nginx proxies /health-hub/api to the health-hub container; the same path Tailscale serves.
for _ in $(seq 1 60); do
  if curl -fsS -m 3 "http://127.0.0.1:${WEB_PORT}/health-hub/api/health" >/dev/null 2>&1; then
    git rev-parse HEAD > "$STATE"
    say "deployed $(git rev-parse --short HEAD), health probe ok"
    exit 0
  fi
  sleep 2
done
say "containers started, but the health probe did not answer on :${WEB_PORT}"
exit 1
