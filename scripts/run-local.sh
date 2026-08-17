#!/bin/sh
set -eu

project_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
if [ -f "$project_dir/.env" ]; then
  set -a
  # 프로젝트별 로컬 환경 파일은 선택 사항이다.
  # shellcheck disable=SC1091
  . "$project_dir/.env"
  set +a
fi
: "${JUDGE_TOKEN:?Create .env from .env.example and set JUDGE_TOKEN}"
export JUDGE_RUNTIME="${JUDGE_RUNTIME:-runc}"
exec node "$project_dir/src/server.js"
