import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBytes } from "./format-bytes.ts";

test("1KB 미만은 바이트, 1MB 미만은 KB, 그 이상은 소수 한 자리 MB", () => {
  assert.equal(formatBytes(0), "0바이트");
  assert.equal(formatBytes(512), "512바이트");
  assert.equal(formatBytes(2048), "2KB");
  assert.equal(formatBytes(1024 * 1024), "1.0MB");
  assert.equal(formatBytes(Math.round(73.41 * 1024 * 1024)), "73.5MB");
});

test("올림으로 보여 기준을 넘은 값이 기준과 같아 보이지 않는다", () => {
  const MB = 1024 * 1024;
  assert.equal(formatBytes(50 * MB), "50.0MB");
  assert.equal(formatBytes(50 * MB + 1), "50.1MB");
  assert.equal(formatBytes(MB - 1), "1.0MB"); // 1024KB 로 보이지 않는다
  assert.equal(formatBytes(1025), "2KB");
});
