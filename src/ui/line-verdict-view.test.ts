// 4단계 A 과제 13: 판정 자리(스펙 5.6 — 같은 자리에 하나만)가 초안 상태에서 무엇을 보일지 — 순수 함수.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LINE_TEXT, PAGE_BLOCK_TEXT, refusalText, verdictLines } from "../app/line-text.ts";
import type { LineInfo, LineJudgement } from "../core/line-info.ts";
import type { LineDraft } from "./line-session.ts";
import { verdictView as view } from "./line-verdict-view.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

/** 시험용: 모든 갈래의 필드를 읽을 수 있게 */
const verdictView = (...a: Parameters<typeof view>) => view(...a) as ReturnType<typeof view> & { lines?: readonly string[]; dim?: boolean };

const LINE: LineInfo = lineInfoOf({ line: 0, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const draft = (over: Partial<LineDraft> = {}): LineDraft => ({ page: "p", line: LINE, text: "가나다", status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });
const ERASED: LineJudgement = { ok: true, verdict: { tags: ["erased"], erased: 1, overflow: false }, unchanged: false };
const MISSING: LineJudgement = { ok: false, reason: "glyph-missing", char: "힣" };

test("진행이 있으면 진행률 바(다른 무엇보다 앞)", () => {
  assert.deepEqual(verdictView(draft({ progress: { next: 3, total: 10 }, status: "judging", judgement: ERASED })), { kind: "progress", next: 3, total: 10 });
});

test("진행률 바는 판정 중일 때만(과제 13 수정 1 I3 — 판정이 준비부터 judging): 끊긴 준비가 남긴 진행은 끝내는 중·쓰는 중에 보이지 않는다", () => {
  assert.equal(verdictView(draft({ progress: { next: 3, total: 10 }, status: "settling" })).kind, "lines");
  assert.equal(verdictView(draft({ progress: { next: 3, total: 10 }, status: "editing" })).kind, "lines");
});

test("실패면 실패(다시 시도)", () => {
  assert.deepEqual(verdictView(draft({ status: "failed", judgement: ERASED })), { kind: "failed" });
});

test("통과: 판정 문구, 그대로면 빈 목록", () => {
  assert.deepEqual(verdictView(draft({ judgement: ERASED })), { kind: "lines", lines: verdictLines(ERASED.verdict), dim: false, busy: false });
  assert.deepEqual(verdictView(draft({ judgement: { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false } })).lines, []);
  assert.deepEqual(verdictView(draft()), { kind: "lines", lines: [], dim: false, busy: false });
});

test("통과 + 접힌 공백(text 가 있고 unchanged 가 아님): 겹친 공백 알림을 붙인다. unchanged 면 붙이지 않는다", () => {
  const folded: LineJudgement = { ...ERASED, text: "가 나" };
  assert.deepEqual(verdictView(draft({ judgement: folded })).lines, [...verdictLines(ERASED.verdict), LINE_TEXT.spacesFolded]);
  const same: LineJudgement = { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true, text: "가나" };
  assert.deepEqual(verdictView(draft({ judgement: same })).lines, []);
});

test("거절: 까닭 문구(block 없는 blocked 는 쪽 까닭)", () => {
  assert.deepEqual(verdictView(draft({ status: "refused", judgement: MISSING })), { kind: "refused", text: refusalText(MISSING), dim: false, busy: false });
  assert.equal(verdictView(draft({ judgement: { ok: false, reason: "blocked" } }), "duplicate-page").kind, "refused");
  assert.equal((verdictView(draft({ judgement: { ok: false, reason: "blocked" } }), "duplicate-page") as { text: string }).text, PAGE_BLOCK_TEXT["duplicate-page"]);
});

test("판정 중이면 앞 판정을 흐리게 두고 busy, 글이 바뀌었으면(stale) 흐리게, 끝내는 중이면 흐리게(스피너는 칸 옆)", () => {
  assert.deepEqual(verdictView(draft({ status: "judging", judgement: ERASED })), { kind: "lines", lines: verdictLines(ERASED.verdict), dim: true, busy: true });
  assert.equal(verdictView(draft({ stale: true, judgement: MISSING })).dim, true);
  assert.deepEqual(verdictView(draft({ status: "settling", judgement: ERASED })), { kind: "lines", lines: verdictLines(ERASED.verdict), dim: true, busy: false });
});
