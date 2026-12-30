// 문단 판정 요청 하나와 다시 열기 전 가림 확인(5단계 D — GC19·D35·D40, 개정 2 F3). 문단 조각에만 든다(D38).
import type { PageId, SourcePage, DocState } from "../core/doc-state.ts";
import { lineEditsOn, toLineInput } from "../core/line-edits.ts";
import { paragraphEditsOn, toParagraphInput, type ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphJudgement, ParagraphRefusal } from "../core/paragraph-info.ts";
import type { EngineClient } from "../engine/client.ts";
import type { ParagraphEditInput } from "../engine/protocol.ts";
import { imageInputsOf } from "./image-edit-inputs.ts";
import { redactInputsOf } from "./redact-inputs.ts";

type Judge = Pick<EngineClient, "paragraphJudge">;

/**
 * 문단 편집 edit 의 판정. 저장과 같게 함께 계산할 것을 싣는다: 그 쪽의 다른 문단 편집(others — edit 의 줄에 걸친 편집은 뺀다),
 * edit 에 접히지 않는 줄 편집(lines — D10), 그림 편집, 적용된 가리기 영역(D35)
 */
export function askParagraphJudge(engine: Judge, state: DocState, p: SourcePage, page: PageId, edit: ParagraphEditInput, signal?: AbortSignal): Promise<ParagraphJudgement> {
  const own = new Set(edit.lines);
  const others = paragraphEditsOn(state, page).filter((e) => !e.lines.some((n) => own.has(n))).map(toParagraphInput);
  const lines = lineEditsOn(state, page).filter((e) => !own.has(e.line)).map(toLineInput);
  return engine.paragraphJudge(p.source, p.sourceIndex, edit, others, lines, signal, imageInputsOf(state, page), redactInputsOf(state, page));
}

/**
 * 저장된 문단 편집을 다시 열기 전 가림 확인(D35·F3 — 검토 I2): 후보는 원본 사슬의 줄만 영역과 견주므로, 늘어난 줄 상자에만 영역이 닿은 문단은
 * 후보로는 알 수 없다. 적용된 영역이 있는 쪽에서만 저장된 편집을 한 번 판정해, 가림으로 막혔으면 엔진의 까닭(과 원본 줄 — D37)을 돌려준다.
 * 영역이 없는 쪽은 묻지 않고 null(지금과 같다). 그 밖의 거절은 다시 열기를 막지 않는다(고치거나 [원래대로] 할 수 있게 — D40)
 */
export async function reopenRefusal(
  engine: Judge, state: DocState, p: SourcePage, page: PageId, mine: ParagraphEdit, signal?: AbortSignal,
): Promise<{ readonly ok: false; readonly reason: ParagraphRefusal; readonly block: "redacted"; readonly line?: number } | null> {
  if (redactInputsOf(state, page) === undefined) return null;
  const j = await askParagraphJudge(engine, state, p, page, toParagraphInput(mine), signal);
  if (j.ok || j.reason !== "blocked" || j.block !== "redacted") return null;
  return { ok: false, reason: j.reason, block: "redacted", ...(j.line !== undefined ? { line: j.line } : {}) };
}
