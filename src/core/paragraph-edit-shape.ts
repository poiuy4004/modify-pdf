// src/core/paragraph-edit-shape.ts
// 문단 편집 값의 꼴 검사(5단계 D — 계획 D9, 개정 1 I4·I9). 엔진(요청·저장 검사)과 문단 조각의 흐름(커밋 앞)이 쓴다 — 첫 화면 번들에는 들지 않는다
// (리듀서·putParagraphEdit 은 줄 수만 본다). 글은 cleanParagraphText 를 거친 꼴이어야 하고 비어 있지 않다.
import { isLineFontChoice } from "./glyph-font-key.ts";
import { hasExactKeys } from "./own-keys.ts";
import type { ParagraphEdit, ParagraphVerdict } from "./paragraph-edits.ts";
import { cleanParagraphText } from "./paragraph-join.ts";
import { PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES } from "./paragraph-limits.ts";

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const PRINT = /^[0-9a-f]{16}$/;
const dense = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((_, i) => Object.hasOwn(v, i));

function isVerdict(v: unknown): v is ParagraphVerdict {
  if (!hasExactKeys(v, ["lines", "grown", "overlap"], ["added", "fontName"])) return false;
  if (!isCount(v["lines"]) || v["lines"] < 1 || !isCount(v["grown"]) || v["grown"] >= v["lines"] || typeof v["overlap"] !== "boolean") return false;
  if (v["overlap"] && v["grown"] === 0) return false; // 겹침은 늘어난 줄만
  if (Object.hasOwn(v, "added") !== Object.hasOwn(v, "fontName")) return false;
  return !Object.hasOwn(v, "added") || (isCount(v["added"]) && v["added"] > 0 && typeof v["fontName"] === "string" && v["fontName"] !== "");
}

export function isParagraphEdit(v: unknown): v is ParagraphEdit {
  if (!hasExactKeys(v, ["lines", "prints", "text", "verdict"], ["font"])) return false;
  const { lines, prints, text, verdict } = v;
  if (!dense(lines) || !dense(prints) || lines.length < PARAGRAPH_MIN_LINES || lines.length > PARAGRAPH_MAX_LINES || prints.length !== lines.length) return false;
  if (!lines.every(isCount) || new Set(lines).size !== lines.length || !prints.every((p) => typeof p === "string" && PRINT.test(p))) return false;
  if (typeof text !== "string" || text === "") return false;
  const clean = cleanParagraphText(text);
  if (clean.clipped || clean.text !== text || !isVerdict(verdict)) return false;
  const hasFont = Object.hasOwn(v, "font");
  if (hasFont !== Object.hasOwn(verdict, "added")) return false;
  return !hasFont || (isLineFontChoice(v["font"]) && verdict.fontName === v["font"].name);
}

/** 한 쪽의 목록 꼴: 원소마다 isParagraphEdit, 첫 줄 오름차순, 줄이 서로 겹치지 않는다 */
export function isParagraphEditList(v: unknown): v is readonly ParagraphEdit[] {
  if (!dense(v) || !v.every(isParagraphEdit)) return false;
  const all = v.flatMap((e) => e.lines);
  return new Set(all).size === all.length && v.every((e, i) => i === 0 || v[i - 1]!.lines[0]! < e.lines[0]!);
}
