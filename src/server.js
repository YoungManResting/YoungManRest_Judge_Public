import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { availableParallelism, freemem, tmpdir } from "node:os";
import { join } from "node:path";

const SOURCE_LIMIT = 256 * 1024;
const INPUT_LIMIT = 256 * 1024;
// JSON can expand control characters to six bytes (for example, "\u0000").
const BODY_LIMIT = (SOURCE_LIMIT + INPUT_LIMIT) * 6 + 4096;
const OUTPUT_LIMIT = 64 * 1024;
const PYTHON_TIMEOUT_MS = 4_000;
const JAVA_TIMEOUT_MS = 14_000;
const EXECUTION_MEMORY_RESERVATION_BYTES = 768 * 1024 * 1024;
const HOST_MEMORY_RESERVATION_BYTES = 1024 * 1024 * 1024;

function optionalPositiveInteger(name) {
  const value = process.env[name];
  if (value === undefined || value === "") return 0;
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${name} must be a positive integer`);
  return Number.parseInt(value, 10);
}

const config = {
  token: process.env.JUDGE_TOKEN ?? "",
  host: process.env.JUDGE_HOST ?? "127.0.0.1",
  port: Number.parseInt(process.env.JUDGE_PORT ?? "8090", 10),
  runtime: process.env.JUDGE_RUNTIME ?? "runc",
  docker: process.env.JUDGE_DOCKER_BIN ?? "docker",
  pythonImage: process.env.JUDGE_PYTHON_IMAGE ?? "rested-judge-pypy:7.3.9",
  javaImage: process.env.JUDGE_JAVA_IMAGE ?? "rested-judge-java:8u492-b09",
  maxConcurrentExecutions: optionalPositiveInteger("JUDGE_MAX_CONCURRENT_EXECUTIONS"),
};

let activeExecutions = 0;

function availableMemoryBytes() {
  const available = typeof process.availableMemory === "function"
    ? process.availableMemory()
    : freemem();
  return Number.isFinite(available) && available > 0 ? available : freemem();
}

function executionCapacity({ cpuCount = availableParallelism(), freeMemoryBytes = availableMemoryBytes() } = {}) {
  const cpuSlots = Math.max(1, cpuCount);
  const memorySlots = Math.floor(
    Math.max(0, freeMemoryBytes - HOST_MEMORY_RESERVATION_BYTES) / EXECUTION_MEMORY_RESERVATION_BYTES,
  );
  const automaticCapacity = Math.min(cpuSlots, memorySlots);
  return config.maxConcurrentExecutions > 0
    ? Math.min(automaticCapacity, config.maxConcurrentExecutions)
    : automaticCapacity;
}

function sendJson(response, statusCode, body) {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  response.end(payload);
}

function authorized(header) {
  const prefix = "Bearer ";
  if (!config.token || typeof header !== "string" || !header.startsWith(prefix)) return false;
  const supplied = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(config.token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw Object.assign(new Error("body too large"), { statusCode: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("invalid JSON"), { statusCode: 400 });
  }
}

function validate(body) {
  if (!body || !["JAVA", "PYTHON"].includes(body.language)) return "language must be JAVA or PYTHON";
  if (typeof body.sourceCode !== "string" || Buffer.byteLength(body.sourceCode) > SOURCE_LIMIT) return "sourceCode is required and must be at most 256 KiB";
  if (typeof body.standardInput !== "string" || Buffer.byteLength(body.standardInput) > INPUT_LIMIT) return "standardInput is required and must be at most 256 KiB";
  return null;
}

function javaClassName(source) {
  const match = source.match(/\b(?:(?:public|protected|private|abstract|final|strictfp|static)\s+)*class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
  return match?.[1] ?? "Main";
}

function containerArgs({ language, sourcePath, className, containerName }) {
  const sourceFile = language === "JAVA" ? `${className}.java` : "Main.py";
  const args = [
    "run", "--rm", "-i", "--name", containerName,
    "--runtime", config.runtime,
    "--network", "none",
    "--read-only",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges=true",
    "--cpus", "1",
    "--memory", "512m",
    "--memory-swap", "512m",
    "--pids-limit", "64",
    "--ulimit", "nofile=64:64",
    "--user", "65532:65532",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=16m,mode=700,uid=65532,gid=65532",
    "--mount", `type=bind,src=${sourcePath},dst=/source/${sourceFile},readonly`,
  ];

  if (language === "JAVA") {
    args.push("--tmpfs", "/work:rw,exec,nosuid,nodev,size=64m,mode=700,uid=65532,gid=65532");
    args.push(config.javaImage, className);
  } else {
    args.push(config.pythonImage, "/source/Main.py");
  }
  return args;
}

function sanitizeOutput(value, sourcePath, language, className) {
  const displayName = language === "JAVA" ? `${className}.java` : "Main.py";
  return value
    .replaceAll(sourcePath, displayName)
    .replaceAll(`/source/${displayName}`, displayName)
    .replaceAll("/work/", "")
    .replace(/\bjudge-[0-9a-f-]+\b/gi, "execution")
    .replace(/[\t ]+$/gm, "");
}

async function killContainer(containerName) {
  await new Promise((resolve) => {
    const child = spawn(config.docker, ["kill", containerName], { shell: false, stdio: "ignore" });
    child.once("error", resolve);
    child.once("close", resolve);
  });
}

async function execute(body) {
  const workDirectory = await mkdtemp(join(tmpdir(), "rested-judge-"));
  const className = body.language === "JAVA" ? javaClassName(body.sourceCode) : "Main";
  const sourcePath = join(workDirectory, body.language === "JAVA" ? `${className}.java` : "Main.py");
  const containerName = `judge-${randomUUID()}`;
  // The container runs as uid 65532 and receives only this read-only file.
  await writeFile(sourcePath, body.sourceCode, { mode: 0o444 });

  const startedAt = performance.now();
  let timedOut = false;
  let outputExceeded = false;
  let infrastructureError = false;
  let stdout = Buffer.alloc(0);
  let stderr = Buffer.alloc(0);

  try {
    const exitCode = await new Promise((resolve) => {
      const child = spawn(config.docker, containerArgs({ language: body.language, sourcePath, className, containerName }), {
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin" },
      });

      const stopForOutput = () => {
        if (stdout.length + stderr.length <= OUTPUT_LIMIT || outputExceeded) return;
        outputExceeded = true;
        void killContainer(containerName);
      };
      child.stdout.on("data", (chunk) => {
        const room = Math.max(0, OUTPUT_LIMIT - stdout.length - stderr.length);
        stdout = Buffer.concat([stdout, chunk.subarray(0, room)]);
        if (chunk.length > room) outputExceeded = true;
        stopForOutput();
        if (outputExceeded) void killContainer(containerName);
      });
      child.stderr.on("data", (chunk) => {
        const room = Math.max(0, OUTPUT_LIMIT - stdout.length - stderr.length);
        stderr = Buffer.concat([stderr, chunk.subarray(0, room)]);
        if (chunk.length > room) outputExceeded = true;
        stopForOutput();
        if (outputExceeded) void killContainer(containerName);
      });
      child.once("error", () => {
        infrastructureError = true;
        resolve(null);
      });
      child.once("close", (code) => resolve(code));
      child.stdin.on("error", () => {});
      child.stdin.end(body.standardInput);

      const timer = setTimeout(() => {
        timedOut = true;
        void killContainer(containerName);
      }, body.language === "JAVA" ? JAVA_TIMEOUT_MS : PYTHON_TIMEOUT_MS);
      timer.unref();
      child.once("close", () => clearTimeout(timer));
    });

    const durationMs = Math.round(performance.now() - startedAt);
    if (infrastructureError || exitCode === null || [125, 126, 127].includes(exitCode)) {
      return { status: "SYSTEM_ERROR", stdout: "", stderr: "코드를 실행하지 못했습니다. 잠시 후 다시 시도해주세요.", exitCode: null, durationMs, outputTruncated: false };
    }
    if (outputExceeded) {
      return { status: "OUTPUT_LIMIT_EXCEEDED", stdout: sanitizeOutput(stdout.toString("utf8"), sourcePath, body.language, className), stderr: "출력 제한을 초과했습니다.", exitCode, durationMs, outputTruncated: true };
    }
    if (timedOut || (body.language === "JAVA" && [123, 124].includes(exitCode))) {
      return { status: "TIME_LIMIT_EXCEEDED", stdout: sanitizeOutput(stdout.toString("utf8"), sourcePath, body.language, className), stderr: "실행 시간 제한을 초과했습니다.", exitCode, durationMs, outputTruncated: false };
    }

    const cleanStdout = sanitizeOutput(stdout.toString("utf8"), sourcePath, body.language, className);
    const cleanStderr = sanitizeOutput(stderr.toString("utf8"), sourcePath, body.language, className);
    let status = "SUCCESS";
    if (body.language === "JAVA" && exitCode === 111) status = "COMPILE_ERROR";
    else if (exitCode === 137) status = "MEMORY_LIMIT_EXCEEDED";
    else if (exitCode !== 0) status = "RUNTIME_ERROR";
    return { status, stdout: cleanStdout, stderr: cleanStderr, exitCode, durationMs, outputTruncated: false };
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
}

export const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    return sendJson(response, 200, {
      status: "ok",
      activeExecutions,
      maxConcurrentExecutions: executionCapacity(),
    });
  }
  if (request.method !== "POST" || request.url !== "/execute") return sendJson(response, 404, { message: "Not found" });
  if (!authorized(request.headers.authorization)) return sendJson(response, 401, { message: "Unauthorized" });
  if (activeExecutions >= executionCapacity()) {
    return sendJson(response, 429, { message: "채점 서버가 현재 처리 가능한 실행 수에 도달했습니다. 잠시 후 다시 시도해주세요." });
  }

  activeExecutions += 1;
  try {
    const body = await readJson(request);
    const validationError = validate(body);
    if (validationError) return sendJson(response, 400, { message: validationError });
    return sendJson(response, 200, await execute(body));
  } catch (error) {
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    return sendJson(response, statusCode, { message: statusCode < 500 ? error.message : "코드를 실행하지 못했습니다. 잠시 후 다시 시도해주세요." });
  } finally {
    activeExecutions -= 1;
  }
});

if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (!config.token) {
    console.error("JUDGE_TOKEN is required");
    process.exit(1);
  }
  server.listen(config.port, config.host, () => {
    console.log(`judge runner listening on ${config.host}:${config.port}`);
  });
}

export const internals = {
  BODY_LIMIT,
  EXECUTION_MEMORY_RESERVATION_BYTES,
  HOST_MEMORY_RESERVATION_BYTES,
  INPUT_LIMIT,
  SOURCE_LIMIT,
  executionCapacity,
  javaClassName,
  sanitizeOutput,
  validate,
};
