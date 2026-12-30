// 5단계 B3 최종 고침(앱 I-2 — 판정 6, GC17): 찾을 말이 0 이면 「찾지 못했거나 지우지 못한 곳」에 글을 찾지 않았다는 줄이 붙고, 빈 문구는 말이 있을 때만 보인다.
// 빈 문구는 "위 목록" 대신 찾는 범위를 직접 적는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MISS_TEXT, REMNANT_TEXT } from "../app/redact-remnant-text.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { remnantView } from "./redact-remnants-view.ts";

const at = { order: ["a", "b"], marked: ["a"], full: [] };

test("말 0(그림만 가림·두 글자 미만) → empty 거짓, 찾지 않았다는 줄이 찾지 못한 곳의 첫 줄", () => {
  const v = remnantView({ ...EMPTY_REMNANTS, terms: 0 }, NO_SCRUBS, NO_SCRUB_CHOICE, at);
  assert.equal(v.empty, false);
  assert.deepEqual(v.misses, [MISS_TEXT.noTerms]);
});

test("말 0 이고 첨부만 걸림 → 첨부 묶음과 함께 찾지 않았다는 줄", () => {
  const v = remnantView({ ...EMPTY_REMNANTS, terms: 0, attachments: 1 }, NO_SCRUBS, NO_SCRUB_CHOICE, at);
  assert.equal(v.misses[0], MISS_TEXT.noTerms);
});

test("말이 있고 찾은 곳이 없으면 empty 참. 빈 문구는 찾는 범위를 직접 적는다(\"위 목록\" 없음)", () => {
  const v = remnantView({ ...EMPTY_REMNANTS, terms: 2 }, NO_SCRUBS, NO_SCRUB_CHOICE, at);
  assert.deepEqual([v.empty, v.misses], [true, []]);
  assert.equal(REMNANT_TEXT.empty.includes("위 목록"), false);
  for (const part of ["주석", "양식 값", "책갈피", "문서 정보", "XMP", "대체 글"]) assert.ok(REMNANT_TEXT.empty.includes(part), part);
});
