// 계획기(line-plan.ts)가 셋째 걸음을 쓰는 자리(4단계 C 과제 7 — D10·D11·D12): 쪽 모형의 새 조각(glyphModel 이 단 PageModel.glyph)과 편집의 글꼴
// 선택으로 ThirdStep("use")을 만들고, 받아진 계획에 새 글자 수·글꼴 갈래·이름을 단다(정규형 — 새 글자가 하나라도 있을 때만).
import type { GlyphFontKey, LineFontChoice } from "../core/glyph-font-key.ts";
import { LINE_TAGS } from "../core/line-edits.ts";
import type { Encoded, GlyphSource, NewFont, ThirdStep } from "./line-encode.ts";
import { registrySource } from "./line-glyph-source.ts";
import type { LinePlan } from "./line-plan.ts";

/**
 * 쪽 모형의 새 조각들(glyphModel 이 단다): 열쇠 → 덮개 LineFont·자원 이름·코드. source 는 시험의 이음매(없으면 등록소 찾기 — registrySource).
 * 모형에 없으면(새 글자가 없는 쪽) 조각 없이 찾기만 한다 — 고른 글꼴에 없는 글자는 그래도 font-lacks 로 알린다
 */
export interface GlyphFonts { readonly fonts: ReadonlyMap<GlyphFontKey, NewFont>; readonly source?: (key: GlyphFontKey) => GlyphSource }

const NO_FONTS: ReadonlyMap<GlyphFontKey, NewFont> = new Map();

/** 편집의 셋째 걸음(글꼴 선택이 없으면 없다) */
export function useStep(glyph: GlyphFonts | undefined, font: LineFontChoice | undefined): ThirdStep | undefined {
  if (font === undefined) return undefined;
  return { mode: "use", fonts: glyph?.fonts ?? NO_FONTS, source: (glyph?.source ?? registrySource)(font.key) };
}

/** 받아진 계획에 새 글자 수·갈래·글꼴 이름(새 글자가 없으면 plan 그대로). 새 글자는 글꼴 선택이 있을 때만 생긴다 */
export function withNewGlyphs(plan: LinePlan, encoded: Iterable<Encoded | "gap">, font: LineFontChoice | undefined): LinePlan {
  let added = 0;
  for (const e of encoded) if (e !== "gap" && e.fresh !== undefined) added++;
  if (added === 0 || font === undefined) return plan;
  return { ...plan, tags: LINE_TAGS.filter((t) => t === font.tag || plan.tags.includes(t)), added, fontName: font.name };
}
