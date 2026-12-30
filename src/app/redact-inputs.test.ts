// 편집 요청에 싣는 적용 가리기 영역(5단계 B1 과제 8 — 계획 D25′·D28, 개정 1 M2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import { baseState } from "./test-support/open-doc.ts";

test("redactInputsOf: 적용된 영역의 사각형만(상태에 저장된 쪽 공간 그대로), 없으면 undefined", () => {
  const s0 = baseState("a", 2);
  assert.equal(redactInputsOf(undefined, "a:0"), undefined);
  assert.equal(redactInputsOf(s0, "a:0"), undefined);
  const one = addRedaction(s0, "a:0", [10, 20, 30, 40])!;
  const two = addRedaction(one.state, "a:0", [50, 60, 70, 80])!;
  assert.equal(redactInputsOf(two.state, "a:0"), undefined); // 적용하지 않은 영역은 파일에 영향이 없다(D3) — 싣지 않는다
  const applied = markApplied(two.state, { "a:0": [two.id] });
  assert.deepEqual(redactInputsOf(applied, "a:0"), [[50, 60, 70, 80]]);
  assert.equal(redactInputsOf(applied, "a:1"), undefined);
});
