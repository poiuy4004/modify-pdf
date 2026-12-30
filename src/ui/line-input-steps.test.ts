// 4단계 A 과제 13 수정 1: 줄 입력 칸의 글 받기(useLineDraftInput)의 판단 — 초안에 넣을 것, 줄바꿈 붙여넣기.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo } from "../core/line-info.ts";
import { commitPatch, pasteInsert, restoreOriginal } from "./line-input-steps.ts";
import type { LineDraft } from "./line-session.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const LINE: LineInfo = lineInfoOf({ line: 2, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const d = (over: Partial<LineDraft>): LineDraft => ({ page: "p", line: LINE, text: "가나", status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });

test("commitPatch: 글이 바뀌면 글과 쓰는 중(거절·실패에서 돌아온다). 같은 글·끝내는 중·초안 없음은 넣지 않는다", () => {
  assert.deepEqual(commitPatch(d({}), "가나다"), { text: "가나다", status: "editing" });
  assert.deepEqual(commitPatch(d({ status: "refused" }), "가"), { text: "가", status: "editing" });
  assert.equal(commitPatch(d({}), "가나"), null);
  assert.equal(commitPatch(d({ status: "settling" }), "가나다"), null);
  assert.equal(commitPatch(null, "가"), null);
});

test("pasteInsert: 줄바꿈·탭이 없으면 브라우저에 맡긴다(null). 있으면 고른 자리를 바꿔 넣고, 캐럿은 붙인 글 끝(거른 뒤 길이)", () => {
  assert.equal(pasteInsert("링크", 2, 2, "가나", false), null);
  assert.deepEqual(pasteInsert("링크", 2, 2, "가\n나\t다", false), { next: "링크가\n나\t다", caret: 7 });
  assert.deepEqual(pasteInsert("링크입니다", 0, 2, "a\r\nb", false), { next: "a\r\nb입니다", caret: 3 }, "\\r\\n 은 공백 한 칸 — 캐럿은 \"a b\" 뒤");
});

test("pasteInsert(과제 13 수정 2 N2): 읽기 전용(끝내는 중)이면 붙여넣기를 막는다(blocked — 칸의 보이는 값이 바뀌지 않게)", () => {
  assert.equal(pasteInsert("링크", 2, 2, "가\n나", true), "blocked");
  assert.equal(pasteInsert("링크", 2, 2, "가나", true), "blocked");
});

test("restoreOriginal: 거른 글이 원래 글을 거른 것과 같으면 원래 글(탭이 든 줄을 같은 글로 되쓰면 바뀜이 아니라 그대로 — 과제 16)", () => {
  // 입력 칸은 쓰기마다 탭을 공백으로 거른다 — 탭이 든 줄에서 글자를 쓰고 지우면 "A B" 가 되어 원래 글 "A\tB" 와 달라졌다
  assert.equal(restoreOriginal("A\tB", "A B"), "A\tB");
  assert.equal(restoreOriginal("A\tB", "A BX"), "A BX"); // 실제로 고쳤으면 거른 글(탭은 공백 — 스펙 5.1)
  assert.equal(restoreOriginal("A B", "A B"), "A B");
  assert.equal(restoreOriginal("A\tB", "A  B"), "A  B");
});
