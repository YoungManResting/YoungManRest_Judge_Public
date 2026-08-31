#!/bin/sh
set -eu

: "${JUDGE_TOKEN:?JUDGE_TOKEN is required}"
base_url=${JUDGE_URL:-http://127.0.0.1:8090}

request() {
  expected=$1
  data=$2
  response=$(curl -fsS -H "Authorization: Bearer $JUDGE_TOKEN" -H 'Content-Type: application/json' -d "$data" "$base_url/execute")
  printf '%s' "$response" | grep -q "\"status\":\"$expected\""
  printf '%s\n' "$response"
}

request SUCCESS '{"language":"PYTHON","sourceCode":"print(input())","standardInput":"hello\\n"}'
request RUNTIME_ERROR '{"language":"PYTHON","sourceCode":"raise ValueError(\"bad\")","standardInput":""}'
request SUCCESS '{"language":"JAVA","sourceCode":"public class BinarySearch { public static void main(String[] a) { System.out.println(\"java-ok\"); } }","standardInput":""}'
request COMPILE_ERROR '{"language":"JAVA","sourceCode":"public class Main { public static void main(String[] a) { nope } }","standardInput":""}'
request TIME_LIMIT_EXCEEDED '{"language":"PYTHON","sourceCode":"while True: pass","standardInput":""}'

max_payload=$(node -e '
  const limit = 256 * 1024;
  const prefix = "input()\\n#";
  const sourceCode = prefix + "x".repeat(limit - Buffer.byteLength(prefix));
  const standardInput = "x".repeat(limit - 1) + "\\n";
  process.stdout.write(JSON.stringify({ language: "PYTHON", sourceCode, standardInput }));
')
request SUCCESS "$max_payload"

health=$(curl -fsS "$base_url/health")
max_concurrent=$(printf '%s' "$health" | sed -n 's/.*"maxConcurrentExecutions":\([0-9][0-9]*\).*/\1/p')
test -n "$max_concurrent"
test "$max_concurrent" -gt 0

if [ "$max_concurrent" -gt 1 ]; then
  parallel_dir=$(mktemp -d /tmp/rested-judge-parallel.XXXXXX)
  parallel_request='{"language":"PYTHON","sourceCode":"import time; time.sleep(1)","standardInput":""}'
  for index in 1 2; do
    (
      curl -fsS -H "Authorization: Bearer $JUDGE_TOKEN" -H 'Content-Type: application/json' \
        -d "$parallel_request" "$base_url/execute" > "$parallel_dir/$index"
    ) &
  done
  wait
  grep -q '"status":"SUCCESS"' "$parallel_dir/1"
  grep -q '"status":"SUCCESS"' "$parallel_dir/2"
  find "$parallel_dir" -depth -delete
  printf 'parallel execution: ok\n'
fi

status=$(curl -sS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer wrong' -H 'Content-Type: application/json' -d '{"language":"PYTHON","sourceCode":"print(1)","standardInput":""}' "$base_url/execute")
test "$status" = 401
printf 'auth: ok\n'
