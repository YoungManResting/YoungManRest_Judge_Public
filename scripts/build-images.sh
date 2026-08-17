#!/bin/sh
set -eu

project_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
case "$(uname -m)" in
  aarch64|arm64) target_arch=arm64 ;;
  x86_64|amd64) target_arch=amd64 ;;
  *) echo "unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac

docker build --pull --build-arg TARGETARCH="$target_arch" -t rested-judge-pypy:7.3.9 "$project_dir/images/python"
docker build --pull -t rested-judge-java:8u492-b09 "$project_dir/images/java"
