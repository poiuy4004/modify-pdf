// 문단에 묶은 줄의 범위 연산 시험(5단계 D 과제 14 — paragraph-select.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DocState } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import { canGrow, growLines, growNote, growSession, storedFirst } from "./paragraph-select.ts";

const CHAIN = [3, 4, 5, 6, 7];

test("더하기: 사슬 안에서 위·아래로 한 줄씩, 사슬 끝에서는 할 수 없다", () => {
  assert.deepEqual(growLines(CHAIN, [5, 6], "add-above"), [4, 5, 6]);
  assert.deepEqual(growLines(CHAIN, [5, 6], "add-below"), [5, 6, 7]);
  assert.equal(canGrow(CHAIN, [3, 4], "add-above"), false);
  assert.equal(canGrow(CHAIN, [6, 7], "add-below"), false);
  assert.deepEqual(growLines(CHAIN, [3, 4], "add-above"), [3, 4]);
});

test("빼기: 두 줄 밑으로는 뺄 수 없다(D11)", () => {
  assert.deepEqual(growLines(CHAIN, [4, 5, 6], "drop-above"), [5, 6]);
  assert.deepEqual(growLines(CHAIN, [4, 5, 6], "drop-below"), [4, 5]);
  assert.equal(canGrow(CHAIN, [5, 6], "drop-above"), false);
  assert.equal(canGrow(CHAIN, [5, 6], "drop-below"), false);
});

test("사슬에 없는 줄이 섞인 선택은 바꾸지 않는다", () => {
  assert.equal(canGrow(CHAIN, [1, 2], "add-below"), false);
  assert.deepEqual(growLines(CHAIN, [1, 2], "add-below"), [1, 2]);
});

const P = "a".repeat(16);
const info = (n: number, text: string): LineInfo => ({ line: n, print: P, text } as LineInfo);
const INFOS = [info(3, "가나"), info(4, "다라"), info(5, "word-"), info(6, "wrap here"), info(7, "끝")];

test("growSession(D40): 줄을 더하면 고친 글을 버리지 않고 더한 줄의 지금 글을 잇기 규칙으로 잇는다", () => {
  const s = { chain: CHAIN, lines: [5, 6], text: "고친 글", taken: [] };
  assert.deepEqual(growSession(s, INFOS, "add-above"), { ok: true, lines: [4, 5, 6], text: "다라고친 글" }); // 한글↔한글은 붙인다
  assert.deepEqual(growSession(s, INFOS, "add-below"), { ok: true, lines: [5, 6, 7], text: "고친 글끝" });
  assert.deepEqual(growSession({ ...s, text: "edited words" }, INFOS, "add-below"), { ok: true, lines: [5, 6, 7], text: "edited words 끝" });
});

test("growSession(D40): 더할 줄이 다른 문단 편집의 것이면 in-other-paragraph, 사슬 끝이면 edge", () => {
  assert.deepEqual(growSession({ chain: CHAIN, lines: [5, 6], text: "wordwrap here", taken: [3, 4] }, INFOS, "add-above"), { ok: false, reason: "in-other-paragraph" });
  assert.deepEqual(growSession({ chain: CHAIN, lines: [6, 7], text: "x", taken: [] }, INFOS, "add-below"), { ok: false, reason: "edge" });
});

test("growSession: 줄 빼기는 글을 고치지 않았을 때만 — 남은 줄의 글로 다시 채운다. 고쳤으면 edited", () => {
  assert.deepEqual(growSession({ chain: CHAIN, lines: [4, 5, 6], text: "다라 wordwrap here", taken: [] }, INFOS, "drop-above"), { ok: true, lines: [5, 6], text: "wordwrap here" });
  assert.deepEqual(growSession({ chain: CHAIN, lines: [4, 5, 6], text: "다라 고침", taken: [] }, INFOS, "drop-above"), { ok: false, reason: "edited" });
});

test("storedFirst: [원래대로] 는 초안의 줄과 겹치는 저장된 편집의 첫 줄을 없앤다 — 다시 연 뒤 위 줄을 더해 초안의 첫 줄이 달라져도", () => {
  const edit = { lines: [5, 6], prints: [P, P], text: "고친 글", verdict: { lines: 2, grown: 0, overlap: false } };
  const state = { paragraphEdits: { p1: [edit] }, order: ["p1"] } as unknown as DocState;
  assert.equal(storedFirst(state, "p1", [4, 5, 6]), 5);
  assert.equal(storedFirst(state, "p1", [5, 6]), 5);
  assert.equal(storedFirst(state, "p1", [2, 3]), null);
  assert.equal(storedFirst(undefined, "p1", [5, 6]), null);
});

test("growNote: 할 수 없는 까닭 문구 — 다시 연 문단의 줄 빼기는 「[원래대로] 뒤에」(다시 열어도 같아서 「다시 열어」가 틀린다 — 과제 14 검토 m3)", () => {
  assert.equal(growNote("edited", false), PARAGRAPH_TEXT.dropEdited);
  assert.equal(growNote("edited", true), PARAGRAPH_TEXT.dropReopened);
  assert.equal(PARAGRAPH_TEXT.dropReopened, "다시 연 문단에서는 줄을 뺄 수 없습니다. [원래대로] 로 되돌린 뒤 다시 열어 주세요.");
  assert.equal(growNote("in-other-paragraph", true), paragraphRefusalText("in-other-paragraph"));
  assert.equal(growNote("edge", false), "");
});
