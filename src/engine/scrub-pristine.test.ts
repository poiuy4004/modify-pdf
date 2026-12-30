// 5단계 B3 과제 3(D13·GC16-①) · 최종 고침 판정 1·2: 켜진 지우기가 없는 문서는 저장 바이트가 원본 그대로다(적용 전 영역이 있어도).
// 앱은 [적용] 커밋만 scrubs 를 켜므로 적용한 적 없는 문서는 늘 NO_SCRUBS 다. 켜진 것이 있으면(적용 영역이 있던 쪽을 지운 문서) 원본 그대로가 아니다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { bytesOf } from "./test-support/image-session.ts";
import { AREA_A, TEXT, redactDoc, redactSession, withArea } from "./test-support/redact-docs.ts";

const sha256 = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

test("켜진 지우기 없음 → 저장 바이트의 SHA-256 이 원본과 같다(적용 전 영역이 있어도, 말만 실려도)", async () => {
  const original = await redactDoc([TEXT]);
  const t = await redactSession(original);
  const want = sha256(original);
  assert.equal(sha256(bytesOf(await t.build(t.state))), want);
  assert.equal(sha256(bytesOf(await t.build(withArea({ ...t.state, scrubs: { ...NO_SCRUBS, terms: ["홍길동"] } }, "a:0", AREA_A, false)))), want);
});

test("켜진 지우기 있음(적용 영역 없음 — 적용한 쪽을 지운 문서) → 원본 그대로가 아니다(최종 고침 판정 2)", async () => {
  const original = await redactDoc([TEXT]);
  const t = await redactSession(original);
  const all = { docInfo: true, altText: true, found: true, attachments: true };
  const on = { ...t.state, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, ...all }, ["홍길동"], { found: ["a:0"], attachments: ["a:0"] }, t.state.order) };
  assert.notEqual(sha256(bytesOf(await t.build(on))), sha256(original));
});
