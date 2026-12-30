// 문단 편집의 공용 타입(5단계 D — 스펙 8.2·9.1 D, 계획 D9·D37). 엔진·앱·화면이 함께 쓰는 값 꼴만 둔다.
import type { GlyphNeed, LineBlock, LineRefusal } from "./line-info.ts";
import type { ParagraphVerdict } from "./paragraph-edits.ts";

/**
 * 문단을 만들거나 적용하지 못하는 까닭. 줄 판정의 까닭(LineRefusal)은 lineReason 에 따로 싣는다.
 * - erase-refused: 바뀐 원본 줄을 4단계가 지우지 못함(line·lineReason 이 따른다)
 * - grows: 다시 나눈 줄이 원래 줄 수를 넘음(D8)
 * - taken: 줄이 다른 줄 편집·문단 편집에 듦
 * - stale·formatted: 화면 전용(엔진은 내지 않는다)
 */
export type ParagraphRefusal =
  | "print-mismatch" | "blocked" | "justified" | "mixed" | "unnamed-font" | "too-long" | "shape" | "no-anchor" | "unpaintable"
  | "erase-refused" | "grows" | "page-end" | "collides" | "overprint" | "clipped" | "empty" | "in-other-paragraph" | "taken" | "conflict" | "verify" | "glyph-missing" | "font-lacks" | "glyph-type3" | "image-overlap"
  | "stale" | "formatted";

/** 까닭의 값 목록(개정 2 F14): 워커 경계의 응답 검사와 문구 시험이 손으로 쓴 목록 대신 이것을 쓴다. 타입에 까닭을 더하고 여기를 빠뜨리면 아래 줄이 타입 오류다 */
export const PARAGRAPH_REFUSALS = Object.freeze([
  "print-mismatch", "blocked", "justified", "mixed", "unnamed-font", "too-long", "shape", "no-anchor", "unpaintable",
  "erase-refused", "grows", "page-end", "collides", "overprint", "clipped", "empty", "in-other-paragraph", "taken", "conflict", "verify", "glyph-missing", "font-lacks", "glyph-type3", "image-overlap",
  "stale", "formatted",
] as const) satisfies readonly ParagraphRefusal[];
type MissingRefusal = Exclude<ParagraphRefusal, (typeof PARAGRAPH_REFUSALS)[number]>;
/** 빠진 까닭이 있으면 never 가 아니라서 이 대입이 타입 오류가 된다 */
export const PARAGRAPH_REFUSALS_COMPLETE: [MissingRefusal] extends [never] ? true : never = true;
export const isParagraphRefusal = (v: unknown): v is ParagraphRefusal => typeof v === "string" && (PARAGRAPH_REFUSALS as readonly string[]).includes(v);

/** 상자 [x0, y0, x1, y1] (PDF 기본 좌표, LineInfo.box 와 같은 꼴) */
export type Box4 = readonly [number, number, number, number];
export interface ParagraphFlowLine { readonly text: string; readonly box: Box4 }
export interface ParagraphCandidate { readonly chain: readonly number[]; readonly refusal: ParagraphRefusal | null; readonly block?: LineBlock }
/** 문단 판정. line = 원본 줄 번호(D37). 문단 안 차례가 필요하면 화면이 `lines.indexOf(line)` 로 셈한다 */
export type ParagraphJudgement =
  | { readonly ok: true; readonly verdict: ParagraphVerdict; readonly unchanged: boolean; readonly flow: readonly ParagraphFlowLine[]; readonly overlaps: readonly Box4[]; readonly box: Box4; readonly addedSlots?: readonly GlyphNeed[] }
  | { readonly ok: false; readonly reason: ParagraphRefusal; readonly line?: number; readonly lineReason?: LineRefusal; readonly block?: LineBlock; readonly char?: string; readonly needs?: readonly GlyphNeed[] };
export interface ParagraphInfo { readonly lines: readonly number[]; readonly box: Box4; readonly flow: readonly ParagraphFlowLine[]; readonly verdict: ParagraphVerdict }
