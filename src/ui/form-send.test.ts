// 5단계 C 최종 고침 보완 R2: 칸 값 보내기 — 받으면 true, 받지 않으면 되돌리고 걸어 두며 false, 문서가 없으면 보내지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchOrHold, type SendSpec } from "./form-send.ts";

function spec(landed: boolean, sourceId: string | null = "doc-1") {
  const log: string[] = [];
  const s: SendSpec = {
    forms: { dispatch: (a) => void log.push(`dispatch:${a.type}:${"sourceId" in a ? a.sourceId : ""}`) },
    slot: { hold: () => void log.push("hold"), release: () => void log.push("release"), unsent: (on) => void log.push(`unsent:${on}`) },
    name: "a", value: { kind: "text", text: "x" }, sourceId, landed: () => landed, restore: () => void log.push("restore"),
  };
  return { s, log };
}

test("dispatchOrHold: 창고가 받으면 true 이고 되돌리지 않는다", () => {
  const { s, log } = spec(true);
  assert.equal(dispatchOrHold(s), true);
  assert.deepEqual(log, ["dispatch:form-set:doc-1"]);
});

test("dispatchOrHold: 받지 않으면 값을 되돌리고 걸어 두며(못 보낸 값) false", () => {
  const { s, log } = spec(false);
  assert.equal(dispatchOrHold(s), false);
  assert.deepEqual(log, ["dispatch:form-set:doc-1", "restore", "hold", "unsent:true"]);
});

test("dispatchOrHold: 문서가 없으면 보내지 않고 true", () => {
  const { s, log } = spec(false, null);
  assert.equal(dispatchOrHold(s), true);
  assert.deepEqual(log, []);
});
