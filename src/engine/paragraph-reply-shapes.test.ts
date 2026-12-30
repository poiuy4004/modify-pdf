// 워커 경계의 줄 정보 문단 칸 검사(5단계 D 과제 15 — 과제 10 m3 넘김): line-info·preview 결과의 LinePageInfo.paragraphs·LineInfo.paragraph 를 거른다.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { EngineResponse } from "./protocol.ts";
import { lineInfoParagraphsOk, paragraphReplyOk } from "./paragraph-reply-shapes.ts";

const l = (line: number, paragraph?: number) => ({ line, text: "t", ...(paragraph !== undefined ? { paragraph } : {}) });
const p = (lines: number[], extra: Record<string, unknown> = {}) =>
  ({ lines, box: [1, 2, 3, 4], flow: [{ text: "a", box: [1, 2, 3, 4] }], verdict: { lines: 2, grown: 0, overlap: false }, ...extra });
const good = { lines: [l(0, 0), l(1, 0), l(2), l(3, 3), l(4, 3)], block: null, paragraphs: [p([0, 1]), p([3, 4], { verdict: { lines: 3, grown: 1, overlap: true, added: 2, fontName: "F" } })] };

test("lineInfoParagraphsOk: 문단이 없는 줄 정보(키 없음)와 바른 문단 칸은 지난다", () => {
  assert.equal(lineInfoParagraphsOk({ lines: [l(0), l(1)], block: null }), true);
  assert.equal(lineInfoParagraphsOk(good), true);
  assert.equal(lineInfoParagraphsOk({}), true, "줄 목록의 꼴은 이 검사의 몫이 아니다(문단 칸이 없으면 지난다)");
});

test("lineInfoParagraphsOk: 어긋난 문단 칸은 거절한다", () => {
  const bad: [string, unknown][] = [
    ["결과가 객체 아님", null],
    ["문단이 있는데 lines 가 배열 아님", { ...good, lines: "x" }],
    ["줄이 객체 아님", { lines: [1], block: null }],
    ["paragraphs 가 배열 아님", { ...good, paragraphs: {} }],
    ["빈 paragraphs", { ...good, paragraphs: [] }],
    ["빈 paragraphs(줄에 paragraph 없음 — 빈 목록 검사만 잡는다)", { lines: [l(0)], block: null, paragraphs: [] }],
    ["문단 lines 빔", { ...good, paragraphs: [p([])] }],
    ["문단 lines 정수 아님", { ...good, paragraphs: [p([0.5, 1])] }],
    ["문단 box 틀림", { ...good, paragraphs: [p([0, 1], { box: [1, 2, 3] })] }],
    ["문단 flow 틀림", { ...good, paragraphs: [p([0, 1], { flow: [{ text: 1, box: [1, 2, 3, 4] }] })] }],
    ["문단 verdict 틀림", { ...good, paragraphs: [p([0, 1], { verdict: { lines: 2, grown: 0 } })] }],
    ["문단이 객체 아님", { ...good, paragraphs: ["x"] }],
    ["줄 paragraph 음수", { ...good, lines: [l(0, -1)] }],
    ["줄 paragraph 가 문자열", { ...good, lines: [{ line: 0, paragraph: "0" }] }],
    ["paragraphs 없이 줄 paragraph", { lines: [l(0, 0)], block: null }],
    ["paragraph 가 어느 문단의 첫 줄도 아님", { ...good, lines: [l(0, 0), l(1, 1)] }],
    ["줄이 그 문단에 들지 않음", { ...good, lines: [l(0, 0), l(2, 0)] }],
    ["두 문단이 한 줄을 나눔", { ...good, lines: [l(0, 0), l(1, 1), l(2, 1)], paragraphs: [p([0, 1]), p([1, 2])] }],
    ["문단에 든 줄에 paragraph 가 없음", { ...good, lines: [l(0, 0), l(1), l(3, 3), l(4, 3)] }],
  ];
  for (const [what, b] of bad) assert.equal(lineInfoParagraphsOk(b), false, what);
});

test("paragraphReplyOk: line-info 결과와 preview 의 lines 를 거른다(없으면 지난다)", () => {
  const res = (type: string, result: unknown) => ({ id: 1, ok: true, type, result }) as unknown as Extract<EngineResponse, { ok: true }>;
  assert.equal(paragraphReplyOk(res("line-info", good)), true);
  assert.equal(paragraphReplyOk(res("line-info", { ...good, paragraphs: [] })), false);
  assert.equal(paragraphReplyOk(res("preview", { bytes: new ArrayBuffer(1), fallbackChars: 0, missingChars: 0 })), true);
  assert.equal(paragraphReplyOk(res("preview", { bytes: new ArrayBuffer(1), fallbackChars: 0, missingChars: 0, lines: good })), true);
  assert.equal(paragraphReplyOk(res("preview", { bytes: new ArrayBuffer(1), fallbackChars: 0, missingChars: 0, lines: { lines: [l(0, 0)], block: null } })), false);
});
