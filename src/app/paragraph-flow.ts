// 문단 편집의 흐름(5단계 D — 스펙 8.2, 계획 D10·D15·D31·D35·D36·D40): 열기(후보 → 처음 줄·처음 글, 이미 있는 문단 편집이면 다시 열기), 미리 판정, 끝내기(판정 → 이력 한 칸).
// 문단 조각(paragraph-ui)에만 든다 — 첫 화면의 파일은 이 파일을 값으로 가져오지 않는다(D38).
// 적용은 줄 편집과 같은 두 걸음이다: ① 엔진 판정 ② 받아졌을 때만 paragraph-commit(다음 상태는 paragraph-actions.ts 가 계산). 엔진 오류(던짐)는 거절로 바꾸지 않고 그대로 던진다.
// 판정에는 그 쪽의 다른 문단 편집(others)과, 이 문단에 접히지 않는 줄 편집(lines)·그림 편집·적용된 가리기 영역을 싣는다 — 저장이 함께 계산하는 것과 같다(GC19).
// 엔진에는 늘 정리한 글(cleanParagraphText)을 보낸다 — 입력 중의 끝 공백·겹 공백이 거절이 되지 않는다(D36).
import type { DocState, PageId } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { lineEditablePage, lineEditsOn } from "../core/line-edits.ts";
import type { LineBlock, LineInfo } from "../core/line-info.ts";
import { isParagraphEdit } from "../core/paragraph-edit-shape.ts";
import { paragraphEditsOn, toParagraphInput, type ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphJudgement, ParagraphRefusal } from "../core/paragraph-info.ts";
import { cleanParagraphText } from "../core/paragraph-join.ts";
import { PARAGRAPH_AUTO_SUGGEST } from "../core/paragraph-limits.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AppStore } from "./app-store.ts";
import { commitAction, revertAction } from "./paragraph-actions.ts";
import type { ParagraphAction } from "./paragraph-reduce.ts";
import { askParagraphJudge, reopenRefusal } from "./paragraph-judge-request.ts";
import { freeRun, initialLines, initialText } from "./paragraph-opening.ts";
import { redactInputsOf } from "./redact-inputs.ts";

export interface ParagraphDraft { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** taken = 그 쪽의 다른 문단 편집에 든 줄(줄 더하기가 닿으면 in-other-paragraph — D40). reopened = 이미 있던 문단 편집을 다시 열었다 */
export interface ParagraphOpening { readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export type ParagraphOpened = { readonly ok: true; readonly opening: ParagraphOpening } | { readonly ok: false; readonly reason: ParagraphRefusal; readonly block?: LineBlock; readonly line?: number };

export interface ParagraphFlow {
  open(page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<ParagraphOpened>;
  judge(page: PageId, draft: ParagraphDraft, signal?: AbortSignal): Promise<ParagraphJudgement>;
  /** 끝내기. 겹침이 있고 acceptOverlap 이 거짓이면 넣지 않고 판정을 돌려준다(화면이 [적용] 을 받아 다시 부른다) */
  finish(page: PageId, draft: ParagraphDraft, acceptOverlap: boolean, signal?: AbortSignal): Promise<ParagraphJudgement>;
  revert(page: PageId, first: number): void;
}
/** commit = 이력에 넣기(기본 store.dispatch). 조각이 지킴 표지를 이 동기 dispatch 한 번에만 세우려고 감싼다(과제 14 고침 3회차 R2-m1) */
interface Ctx { readonly store: AppStore; readonly engine: Pick<EngineClient, "paragraphCandidate" | "paragraphJudge">; readonly auto: boolean; readonly commit: (a: ParagraphAction) => void }

const STALE = Object.freeze({ ok: false, reason: "stale" } as const);
const present = (c: Ctx): DocState | undefined => c.store.getState().doc?.history.present;

/** 고칠 수 있는 원본 쪽(리듀서와 같은 조건 — 차례에 없는 쪽은 null) */
const sourcePage = lineEditablePage;

/** 판정과, 엔진에 보낸(정리한) 글 */
async function judged(c: Ctx, page: PageId, draft: ParagraphDraft, signal?: AbortSignal): Promise<{ readonly j: ParagraphJudgement; readonly text: string }> {
  const clean = cleanParagraphText(draft.text), text = clean.text;
  if (clean.clipped) return { j: { ok: false, reason: "too-long" }, text };
  if (text === "") return { j: { ok: false, reason: "empty" }, text };
  const state = present(c), p = sourcePage(state, page);
  if (state === undefined || p === null) return { j: { ok: false, reason: "print-mismatch" }, text };
  const own = new Set(draft.lines);
  const formatted = lineEditsOn(state, page).find((e) => own.has(e.line) && e.format !== undefined);
  if (formatted !== undefined) return { j: { ok: false, reason: "formatted", line: formatted.line }, text }; // line = 원본 줄 번호(D37)
  // 초안에 걸친 저장된 문단 편집은 다시 연 그 편집 하나뿐이어야 한다 — 둘째가 있으면 다른 문단을 말없이 삼키게 된다(D40 — 화면의 taken 을 흐름에서도 지킨다)
  const [, second] = paragraphEditsOn(state, page).filter((e) => e.lines.some((n) => own.has(n)));
  if (second !== undefined) return { j: { ok: false, reason: "in-other-paragraph", line: second.lines.find((n) => own.has(n))! }, text };
  return { j: await askParagraphJudge(c.engine, state, p, page, toParagraphInput({ ...draft, text }), signal), text };
}

async function open(c: Ctx, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal): Promise<ParagraphOpened> {
  const state = present(c), p = sourcePage(state, page);
  if (state === undefined || p === null) return { ok: false, reason: "print-mismatch" };
  const edits = paragraphEditsOn(state, page);
  const mine = edits.find((e) => e.lines.includes(line)); // D40 — 이미 문단 편집에 든 줄이면 그 편집을 다시 연다(저장된 글·글꼴)
  const taken = edits.filter((e) => e !== mine).flatMap((e) => e.lines);
  const cand = await c.engine.paragraphCandidate(p.source, p.sourceIndex, line, signal, redactInputsOf(state, page));
  if (present(c) !== state) return STALE; // 기다리는 사이 문서가 바뀌었다(실행 취소·가리기 적용 등) — 옛 상태로 연 결과를 버린다(검토 m2)
  // D35: 가린 줄이 낀 문단 편집은 다시 열지 않는다 — 저장된 글에 가린 글이 들어 있다(입력란에 보이면 안 된다). 치우기는 표시의 [원래대로]
  if (mine !== undefined && cand.refusal === "blocked" && cand.block === "redacted") return { ok: false, reason: "blocked", block: "redacted" };
  // 그 밖에는 후보가 거절이어도 다시 연다(그 사이 다른 편집으로 사슬이 달라졌을 수 있다) — 저장된 줄만으로 열어 고치거나 [원래대로] 할 수 있게
  if (mine !== undefined) {
    const refused = await reopenRefusal(c.engine, state, p, page, mine, signal); // 늘어난 줄만 가려진 문단(검토 I2)
    if (present(c) !== state) return STALE;
    if (refused !== null) return refused;
    return { ok: true, opening: { chain: cand.refusal === null ? cand.chain : mine.lines, lines: mine.lines, text: mine.text, taken, reopened: true, ...(mine.font !== undefined ? { font: mine.font } : {}) } };
  }
  if (cand.refusal !== null) return { ok: false, reason: cand.refusal, ...(cand.block !== undefined ? { block: cand.block } : {}) }; // block = 막힌 줄의 까닭(검토 m7)
  const run = freeRun(cand.chain, line, new Set(taken));
  if (run.length < 2) return { ok: false, reason: "in-other-paragraph" }; // 남은 토막이 한 줄 — 이웃이 모두 다른 문단 편집에 들었다
  const chain = new Set(cand.chain);
  const formatted = lineEditsOn(state, page).find((e) => chain.has(e.line) && e.format !== undefined);
  if (formatted !== undefined) return { ok: false, reason: "formatted", line: formatted.line };
  const lines = initialLines(run, line, c.auto);
  return { ok: true, opening: { chain: cand.chain, lines, text: initialText(infos, lines), taken, reopened: false } };
}

async function finish(c: Ctx, page: PageId, draft: ParagraphDraft, acceptOverlap: boolean, signal?: AbortSignal): Promise<ParagraphJudgement> {
  const expected = present(c);
  const { j, text } = await judged(c, page, draft, signal);
  if (!j.ok || expected === undefined) return j;
  if (present(c) !== expected) return STALE;
  if (j.unchanged) {
    // 없앨 것은 초안의 첫 줄이 아니라 저장된 그 편집이다 — 다시 연 뒤 줄을 더하면 첫 줄이 달라진다(개정 2 F11)
    const old = paragraphEditsOn(expected, page).find((e) => e.lines.some((n) => draft.lines.includes(n)));
    const undo = old === undefined ? null : revertAction(expected, page, old.lines[0]!);
    if (undo !== null) c.commit(undo);
    return j;
  }
  if (j.verdict.overlap && !acceptOverlap) return j;
  const edit: ParagraphEdit = { lines: draft.lines, prints: draft.prints, text, verdict: j.verdict, ...(j.verdict.added !== undefined && draft.font !== undefined ? { font: draft.font } : {}) };
  if (!isParagraphEdit(edit)) return { ok: false, reason: "verify" }; // 꼴 검사는 조각에서(첫 화면 리듀서는 하지 않는다 — D38)
  const action = commitAction(expected, page, edit);
  if (action === null) return j; // 같은 내용을 다시 끝냈다 — 이력 칸을 만들지 않는다(쪽은 judged 가 이미 보았다)
  c.commit(action);
  return present(c) === expected ? STALE : j;
}

export function createParagraphFlow(deps: { readonly store: AppStore; readonly engine: Ctx["engine"]; readonly auto?: boolean; readonly commit?: Ctx["commit"] }): ParagraphFlow {
  const c: Ctx = { store: deps.store, engine: deps.engine, auto: deps.auto ?? PARAGRAPH_AUTO_SUGGEST, commit: deps.commit ?? ((a) => deps.store.dispatch(a)) };
  return {
    judge: async (page, draft, signal) => (await judged(c, page, draft, signal)).j,
    open: (page, line, infos, signal) => open(c, page, line, infos, signal),
    finish: (page, draft, acceptOverlap, signal) => finish(c, page, draft, acceptOverlap, signal),
    revert(page, first) {
      const expected = present(c);
      const action = expected === undefined ? null : revertAction(expected, page, first);
      if (action !== null) c.commit(action);
    },
  };
}
