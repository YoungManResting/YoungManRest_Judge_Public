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

status=$(curl -sS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer wrong' -H 'Content-Type: application/json' -d '{"language":"PYTHON","sourceCode":"print(1)","standardInput":""}' "$base_url/execute")
test "$status" = 401
printf 'auth: ok\n'
