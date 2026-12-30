// 문단에 묶은 줄의 범위 연산(5단계 D — 스펙 5.4 "줄을 더하거나 뺀다", 계획 D11·D15·D40). 줄은 엔진 후보 사슬(chain)의 이어진 부분이어야 하고 둘 이상이다.
// 세션 저장소(paragraph-session.ts)는 taken·두 줄 미만만 지킨다 — 사슬 안·이어짐은 여기서 지킨다. 문단 조각에만 든다.
import { initialText } from "../app/paragraph-opening.ts";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";
import { PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";

export type Grow = "add-above" | "add-below" | "drop-above" | "drop-below";

/** lines 가 chain 의 이어진 부분이면 그 자리(아니면 null) */
function span(chain: readonly number[], lines: readonly number[]): { readonly from: number; readonly to: number } | null {
  const from = chain.indexOf(lines[0] ?? -1);
  if (from < 0 || lines.some((n, i) => chain[from + i] !== n)) return null;
  return { from, to: from + lines.length - 1 };
}

/** 한 줄 더하거나 뺀 줄들. 할 수 없으면(사슬 끝·두 줄 밑·사슬 밖) 같은 줄들 */
export function growLines(chain: readonly number[], lines: readonly number[], how: Grow): number[] {
  const s = span(chain, lines);
  if (s === null) return [...lines];
  const from = how === "add-above" ? s.from - 1 : how === "drop-above" ? s.from + 1 : s.from;
  const to = how === "add-below" ? s.to + 1 : how === "drop-below" ? s.to - 1 : s.to;
  if (from < 0 || to >= chain.length || to - from + 1 < PARAGRAPH_MIN_LINES) return [...lines];
  return chain.slice(from, to + 1);
}

export const canGrow = (chain: readonly number[], lines: readonly number[], how: Grow): boolean => growLines(chain, lines, how).length !== lines.length;

/** edge = 사슬 끝·두 줄 밑, in-other-paragraph = 더할 줄이 다른 문단 편집의 것(D40), edited = 글을 고친 뒤의 줄 빼기(어느 글이 그 줄의 것인지 알 수 없다) */
export type GrowResult = { readonly ok: true; readonly lines: number[]; readonly text: string } | { readonly ok: false; readonly reason: "edge" | "in-other-paragraph" | "edited" };

/**
 * 줄을 더하거나 뺀 뒤의 줄·글(D40). 더하기는 고친 글을 버리지 않는다 — 더한 줄의 지금 글을 잇기 규칙으로 앞(위)·뒤(아래)에 잇는다.
 * 빼기는 글을 고치지 않았을 때만(글 = 그 줄들의 지금 글) — 남은 줄들의 글로 다시 채운다.
 */
export function growSession(
  s: { readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[] }, infos: readonly LineInfo[], how: Grow,
): GrowResult {
  const lines = growLines(s.chain, s.lines, how);
  if (lines.length === s.lines.length) return { ok: false, reason: "edge" };
  if (how === "add-above" || how === "add-below") {
    const added = how === "add-above" ? lines[0]! : lines[lines.length - 1]!;
    if (s.taken.includes(added)) return { ok: false, reason: "in-other-paragraph" };
    const t = initialText(infos, [added]);
    return { ok: true, lines, text: cleanParagraphText(joinLines(how === "add-above" ? [t, s.text] : [s.text, t])).text };
  }
  if (cleanParagraphText(s.text).text !== initialText(infos, s.lines)) return { ok: false, reason: "edited" };
  return { ok: true, lines, text: initialText(infos, lines) };
}

/** [원래대로] 가 없앨 저장된 편집의 첫 줄: 초안의 줄과 겹치는 저장된 문단 편집의 것(다시 연 뒤 줄을 더하면 초안의 첫 줄과 다르다 — 개정 2 F11 과 같은 까닭) */
export function storedFirst(state: DocState | undefined, page: PageId, lines: readonly number[]): number | null {
  const old = state === undefined ? undefined : paragraphEditsOn(state, page).find((e) => e.lines.some((n) => lines.includes(n)));
  return old?.lines[0] ?? null;
}

/** 줄 더하기·빼기를 할 수 없는 까닭 문구(edge 는 단추가 이미 막혀 있어 문구 없음). 다시 연 문단의 빼기는 다시 열어도 같아 [원래대로] 로 안내한다(검토 m3) */
export function growNote(reason: Extract<GrowResult, { ok: false }>["reason"], reopened: boolean): string {
  if (reason === "in-other-paragraph") return paragraphRefusalText("in-other-paragraph");
  if (reason === "edited") return reopened ? PARAGRAPH_TEXT.dropReopened : PARAGRAPH_TEXT.dropEdited;
  return "";
}
