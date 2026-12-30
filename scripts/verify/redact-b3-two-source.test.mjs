// 5단계 B3 최종 고침(판정 16): 원본 둘짜리 합성 문서의 추출·나누기 r2 — 바탕 원본 쪽만 뽑은 조각에도 켠 지우기가 돌아 심은 /Info 글이 바이트에 없다
import { test } from "node:test";
import assert from "node:assert/strict";
import { engineSession } from "./object-session.mjs";
import { twoSourceR2 } from "./redact-b3-two-source.mjs";

test("두 원본: 추출·나누기 조각 모두 PASS(양성 대조 — 지우기 없는 바탕 조각에는 심은 글이 있다)", { timeout: 120_000 }, async () => {
  const v = await twoSourceR2(engineSession());
  assert.equal(v.status, "PASS", v.reason ?? "");
  assert.equal(v.judged, 2);
});

test("두 원본: 저장이 켠 지우기를 무시하면(지름길이 효력을 보지 않음) FAIL", { timeout: 120_000 }, async () => {
  const s = engineSession();
  const real = s.build;
  s.build = (state, force) => real({ ...state, scrubs: { ...state.scrubs, docInfo: false, altText: false, found: false, attachments: false } }, force);
  const v = await twoSourceR2(s);
  assert.equal(v.status, "FAIL");
  assert.match(v.reason, /extract/);
});
