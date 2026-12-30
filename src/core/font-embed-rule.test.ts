import { test } from "node:test";
import assert from "node:assert/strict";
import { embedRule } from "./font-embed-rule.ts";

test("embedRule: fsType 비트 — 가장 덜 막는 것이 이긴다(OpenType OS/2 fsType)", () => {
  assert.equal(embedRule(null, false), "no-os2");
  assert.equal(embedRule(0, false), "installable");
  assert.equal(embedRule(8, false), "editable");
  assert.equal(embedRule(4, false), "preview-print");
  assert.equal(embedRule(2, false), "restricted");
  assert.equal(embedRule(4 | 8, false), "editable");
  assert.equal(embedRule(2 | 4, false), "preview-print");
  assert.equal(embedRule(2 | 4 | 8, false), "editable");
  assert.equal(embedRule(1, false), "installable"); // 예약 비트는 무시
  assert.equal(embedRule(8 | 0x0100, false), "no-subset");
  assert.equal(embedRule(0x0100, false), "no-subset");
  assert.equal(embedRule(0 | 0x0200, false), "bitmap-only");
  assert.equal(embedRule(2 | 0x0100, false), "restricted");
});

test("embedRule: fvar 가 있으면 다른 값보다 먼저 variable", () => {
  assert.equal(embedRule(0, true), "variable");
  assert.equal(embedRule(null, true), "variable");
  assert.equal(embedRule(2, true), "variable");
});

test("embedRule: OS/2 버전 — v0~1 은 4~15번 비트 무시, v3+ 는 1~3번 비트가 둘 이상이면 restricted(안전 쪽)", () => {
  assert.equal(embedRule(0x0100, false, 1), "installable");
  assert.equal(embedRule(0x0200 | 8, false, 0), "editable");
  assert.equal(embedRule(0x0100, false, 2), "no-subset");
  assert.equal(embedRule(8 | 2, false, 3), "restricted");
  assert.equal(embedRule(8 | 4, false, 4), "restricted");
  assert.equal(embedRule(8 | 2, false, 2), "editable");
  assert.equal(embedRule(8, false, 3), "editable");
  assert.equal(embedRule(0x0100, false, 3), "no-subset");
});
