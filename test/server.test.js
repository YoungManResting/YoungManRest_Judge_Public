import test from "node:test";
import assert from "node:assert/strict";
import { internals } from "../src/server.js";

test("extracts a safe Java public class name", () => {
  assert.equal(internals.javaClassName("public final class BinarySearch {}"), "BinarySearch");
  assert.equal(internals.javaClassName("class Main {}"), "Main");
});

test("validates language and byte limits", () => {
  assert.equal(internals.validate({ language: "PYTHON", sourceCode: "print(1)", standardInput: "" }), null);
  assert.match(internals.validate({ language: "RUBY", sourceCode: "", standardInput: "" }), /language/);
});

test("removes internal source paths", () => {
  assert.equal(
    internals.sanitizeOutput('File "/source/Main.py", line 1\n', "/tmp/private/Main.py", "PYTHON", "Main"),
    'File "Main.py", line 1\n',
  );
});
