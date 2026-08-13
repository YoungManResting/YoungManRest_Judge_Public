#!/bin/sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ -f "$project_dir/.env" ]; then
  set -a
  . "$project_dir/.env"
  set +a
fi
: "${JUDGE_TOKEN:?Create .env from .env.example and set JUDGE_TOKEN}"
export JUDGE_RUNTIME=${JUDGE_RUNTIME:-runc}
exec node "$project_dir/src/server.js"
