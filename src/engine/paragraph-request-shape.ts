// 요청에 실린 문단 편집의 꼴 검사(5단계 D 과제 10 — 계획 D9·D36). paragraph-judge 와 줄 요청 넷(paragraphs)이 쓴다. 어긋나면 MALFORMED_REQUEST_TEXT.
// 자기 키만 받는다(lines·prints·text, 선택 font) — 엔진 안에서만 싣는 도장(stamp)이나 모르는 키가 있으면 거절한다(줄 편집의 isEdit 과 같은 엄격함).
// 상한: 줄 수 PARAGRAPH_MIN_LINES~MAX_LINES, 지문 길이 LINE_PRINT_MAX, 글 MAX_PARAGRAPH_CHARS(정리 앞에 견준다 — 긴 글을 정규식으로 훑지 않게), 목록 PARAGRAPH_EDITS_LIMIT.
// 글은 cleanParagraphText 를 거친 꼴이어야 한다(앱은 정리한 글만 보낸다). 빈 글은 꼴은 맞다 — 계획(planParagraph)이 empty 로 거절한다(D36).
import { isLineFontChoice } from "../core/glyph-font-key.ts";
import { hasExactKeys } from "../core/own-keys.ts";
import { cleanParagraphText } from "../core/paragraph-join.ts";
import { MAX_PARAGRAPH_CHARS, PARAGRAPH_EDITS_LIMIT, PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { LINE_PRINT_MAX } from "./line-limits.ts";
import type { ParagraphEditInput } from "./protocol.ts";

const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
/** 구멍 없는 배열 */
const dense = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((_, i) => Object.hasOwn(v, i));
const malformed = (): EngineError => new EngineError("internal", MALFORMED_REQUEST_TEXT);

function isParagraphInput(v: unknown): v is ParagraphEditInput {
  if (!hasExactKeys(v, ["lines", "prints", "text"], ["font"])) return false;
  const { lines, prints, text } = v;
  if (!dense(lines) || !dense(prints) || typeof text !== "string") return false;
  if (lines.length < PARAGRAPH_MIN_LINES || lines.length > PARAGRAPH_MAX_LINES || prints.length !== lines.length) return false;
  if (!lines.every(isIndex) || new Set(lines).size !== lines.length) return false;
  if (!prints.every((p) => typeof p === "string" && p.length <= LINE_PRINT_MAX)) return false;
  if (text.length > MAX_PARAGRAPH_CHARS || cleanParagraphText(text).text !== text) return false;
  return !Object.hasOwn(v, "font") || isLineFontChoice(v["font"]);
}

/** 문단 편집 목록의 꼴: 배열, 수 ≤ PARAGRAPH_EDITS_LIMIT, 원소마다 꼴, 문단끼리 줄이 겹치지 않는다 */
export function checkParagraphs(v: unknown): readonly ParagraphEditInput[] {
  if (!dense(v) || v.length > PARAGRAPH_EDITS_LIMIT || !v.every(isParagraphInput)) throw malformed();
  const all = v.flatMap((p) => p.lines);
  if (new Set(all).size !== all.length) throw malformed();
  return v;
}

/** 줄 요청의 선택 필드 paragraphs: 없으면 빈 목록(지금과 같은 계산 — GC16), 있으면 checkParagraphs */
export const optionalParagraphs = (v: unknown): readonly ParagraphEditInput[] => (v === undefined ? NO_PARAGRAPHS : checkParagraphs(v));
const NO_PARAGRAPHS: readonly ParagraphEditInput[] = Object.freeze([]);
