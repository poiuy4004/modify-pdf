// 그림 판정 요청 몸통(image-edit-inputs.ts)의 문단 싣기 시험(5단계 D 과제 12 — D31·개정 2 F4·GC16)
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditablePage } from "../core/line-edits.ts";
import { putParagraphEdit } from "../core/paragraph-edit-ops.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { imageJudgeBody } from "./image-edit-inputs.ts";
import { baseState } from "./test-support/open-doc.ts";

const IMG = { draw: 0, print: "00000000000000a0", removed: true as const };
const PARA = { lines: [1, 2], prints: ["b".repeat(16), "c".repeat(16)], text: "문단 글", verdict: { lines: 2, grown: 0, overlap: false } };
const PARA_INPUT = { lines: [1, 2], prints: ["b".repeat(16), "c".repeat(16)], text: "문단 글" };

test("imageJudgeBody: 문단 편집이 없으면 paragraphs·redactions 키가 없다(요청이 지금과 같다 — 적용 영역이 있어도)", () => {
  const s0 = baseState("a", 2);
  const page = s0.order[0]!;
  const keys = Object.keys(imageJudgeBody(s0, page, lineEditablePage(s0, page)!, IMG)).sort();
  assert.deepEqual(keys, ["images", "index", "lines", "order", "others", "sourceId", "target"]);
  const added = addRedaction(s0, page, [10, 20, 30, 40])!;
  const s1 = markApplied(added.state, { [page]: [added.id] });
  assert.deepEqual(Object.keys(imageJudgeBody(s1, page, lineEditablePage(s1, page)!, IMG)).sort(), keys);
});

test("imageJudgeBody: 문단 편집이 있으면 paragraphs 와 적용 영역(있을 때만)을 싣는다(F4)", () => {
  const s0 = putParagraphEdit(baseState("a", 2), "a:0", PARA);
  const body = imageJudgeBody(s0, "a:0", lineEditablePage(s0, "a:0")!, IMG);
  assert.deepEqual(body.paragraphs, [PARA_INPUT]);
  assert.equal(Object.hasOwn(body, "redactions"), false);
  const added = addRedaction(s0, "a:0", [10, 20, 30, 40])!;
  const s1 = markApplied(added.state, { "a:0": [added.id] });
  const withArea = imageJudgeBody(s1, "a:0", lineEditablePage(s1, "a:0")!, IMG);
  assert.deepEqual(withArea.paragraphs, [PARA_INPUT]);
  assert.deepEqual(withArea.redactions, [[10, 20, 30, 40]]);
  const other = imageJudgeBody(s1, "a:1", lineEditablePage(s1, "a:1")!, IMG);
  assert.equal(Object.hasOwn(other, "paragraphs"), false);
});
