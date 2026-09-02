import test from "node:test";
import assert from "node:assert/strict";
import { internals } from "../src/server.js";

test("extracts a safe Java class name with or without public", () => {
  assert.equal(internals.javaClassName("public final class BinarySearch {}"), "BinarySearch");
  assert.equal(internals.javaClassName("class Solution {}"), "Solution");
  assert.equal(internals.javaClassName("final class PackagePrivateSolution {}"), "PackagePrivateSolution");
  assert.equal(internals.javaClassName("class Main {}"), "Main");
});

test("validates language and byte limits", () => {
  assert.equal(internals.validate({ language: "PYTHON", sourceCode: "print(1)", standardInput: "" }), null);
  assert.match(internals.validate({ language: "RUBY", sourceCode: "", standardInput: "" }), /language/);
  assert.equal(internals.validate({
    language: "PYTHON",
    sourceCode: "가".repeat(87_381),
    standardInput: "가".repeat(87_381),
  }), null);
  assert.match(internals.validate({
    language: "PYTHON",
    sourceCode: "가".repeat(87_382),
    standardInput: "",
  }), /256 KiB/);
});

test("uses both CPU and free memory to determine execution capacity", () => {
  const { EXECUTION_MEMORY_RESERVATION_BYTES, HOST_MEMORY_RESERVATION_BYTES } = internals;

  assert.equal(internals.executionCapacity({
    cpuCount: 4,
    freeMemoryBytes: HOST_MEMORY_RESERVATION_BYTES + EXECUTION_MEMORY_RESERVATION_BYTES * 2,
  }), 2);
  assert.equal(internals.executionCapacity({
    cpuCount: 2,
    freeMemoryBytes: HOST_MEMORY_RESERVATION_BYTES + EXECUTION_MEMORY_RESERVATION_BYTES * 8,
  }), 2);
  assert.equal(internals.executionCapacity({
    cpuCount: 4,
    freeMemoryBytes: HOST_MEMORY_RESERVATION_BYTES + EXECUTION_MEMORY_RESERVATION_BYTES - 1,
  }), 0);
});

test("removes internal source paths", () => {
  assert.equal(
    internals.sanitizeOutput('File "/source/Main.py", line 1\n', "/tmp/private/Main.py", "PYTHON", "Main"),
    'File "Main.py", line 1\n',
  );
});
