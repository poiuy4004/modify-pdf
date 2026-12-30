import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError, isEngineError, isInterruption } from "./errors.ts";

test("EngineError: 코드와 문구를 들고 Error 로 잡힌다", () => {
  const e = new EngineError("password-required", "암호가 필요합니다");
  assert.ok(e instanceof Error);
  assert.equal(e.code, "password-required");
  assert.equal(e.message, "암호가 필요합니다");
  assert.equal(e.name, "EngineError");
});

test("isEngineError: EngineError 만 참", () => {
  assert.equal(isEngineError(new EngineError("damaged", "x")), true);
  assert.equal(isEngineError(new Error("x")), false);
  assert.equal(isEngineError({ code: "damaged", message: "x" }), false);
});

test("EngineError: 취소는 cancelled 코드로 드러난다", () => {
  const e = new EngineError("cancelled", "취소했습니다");
  assert.equal(isEngineError(e) && e.code, "cancelled");
});

test("isInterruption: cancelled·source-missing 엔진 오류만 다시 읽으면 되는 끊김", () => {
  assert.equal(isInterruption(new EngineError("cancelled", "x")), true);
  assert.equal(isInterruption(new EngineError("source-missing", "x")), true);
  assert.equal(isInterruption(new EngineError("internal", "x")), false);
  assert.equal(isInterruption(new Error("cancelled")), false);
});
