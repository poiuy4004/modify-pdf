// 새 글자를 찍을 코드 고르기(스펙 6.2 이어받기·검사 2 — 계획 D26): 이어받을 글자의 사전 → 같은 줄의 같은 글꼴 사전 차례로 찍힌 글자를 찾고,
// 고른 코드가 그 글자로 다시 읽히는지(되읽기) 본다. 다른 글꼴의 사전·다른 문서의 폰트는 쓰지 않는다.
// 셋째 걸음(4단계 C D10 — 과제 7): 두 걸음이 모두 실패하고 편집에 글꼴 선택이 있으면, 고른 글꼴 파일에서 그 글자의 글리프를 찾아(GlyphSource)
// 새 조각(옆 문서 — 덮개 LineFont)의 코드로 찍는다. 바탕이 Type 3 면 glyph-type3, 글리프가 없거나 공백류가 아닌데 윤곽이 비면 font-lacks.
// 넣은 뒤 확인(스펙 7.1 ⓐ)은 저장될 새 조각으로 다시 한다 — 덮개 ink 가 "empty"·null 이면(공백류 제외) font-lacks, 되읽기(검사 2)도 그 조각으로.
// 공백 " " 은 셋째 걸음으로 가지 않는다(A 의 gap — 자리 띄우기).
import type { Glyph } from "./line-glyphs.ts";
import type { LineFont } from "./line-font.ts";
import type { CodeUnit } from "./line-cmap.ts";
import { unitBytes } from "./line-cmap-table.ts";
import { usableCode, type GlyphSet } from "./line-glyph-set.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";

/**
 * 고른 코드. fontName 은 그 사전의 쪽 자원 이름(Tf 에 적는 이름). fresh: 셋째 걸음이 새 조각에서 고른 것이면 그 글꼴 열쇠와 원래 글리프 번호
 * (새 글자 수 셈·커닝 — D24)
 */
export interface Encoded {
  readonly font: LineFont; readonly fontName: string; readonly unit: CodeUnit; readonly width: number;
  readonly fresh?: NewGlyphId;
}
/** 새 글자의 신원: 글꼴 열쇠와 그 글꼴 파일의 글리프 번호 */
export interface NewGlyphId { readonly key: GlyphFontKey; readonly id: number }
/** 고른 글꼴 파일에서 글자의 글리프 찾기(등록소 — line-glyph-source.ts, 시험은 이음매). 없으면 null. space = 공백류 글자 */
export interface GlyphSource { readonly key: GlyphFontKey; glyphFor(char: string): { readonly id: number; readonly inked: boolean; readonly space: boolean } | null }
/** 살피기(collectGlyphNeeds)가 모으는 새 글자 하나: 편집 줄, 이어받을 글자, 글자, 글리프 번호 */
export interface NewGlyphNeed { readonly edit: number; readonly base: Glyph; readonly char: string; readonly id: number }
/** 쪽 모형의 새 조각 하나(덮개 LineFont, 자원 이름, 원래 글리프 번호 → 부분 집합 코드) */
export interface NewFont { readonly font: LineFont; readonly name: string; readonly codeOf: ReadonlyMap<number, number> }
/** 셋째 걸음: 살피기(collect — 글리프를 need 로 알리고 glyph-missing)·쓰기(use — 새 조각의 코드로 찍는다) */
export type ThirdStep =
  | { readonly mode: "collect"; readonly edit: number; readonly need: (n: NewGlyphNeed) => void; readonly source: GlyphSource }
  | { readonly mode: "use"; readonly fonts: ReadonlyMap<GlyphFontKey, NewFont>; readonly source: GlyphSource };
/** 코드 고르기의 거절 까닭 */
export type EncodeRefusal = "glyph-missing" | "readback" | "unnamed-font" | "font-lacks" | "glyph-type3";
/**
 * unnamed-font: 이어받을 글자의 사전에 쪽 자원 이름이 없다. 과제 4 는 gs 로 고른 폰트의 글자를 내지 않으므로 이름 없는 글자는 폼 안에서만
 * 나온다(그 줄은 blocked(form) 으로 먼저 걸린다) — 직접 부를 때의 방어
 */
export type EncodeResult = { readonly ok: true; readonly value: Encoded } | { readonly ok: false; readonly reason: EncodeRefusal };

/**
 * 되읽기(검사 2): 코드가 그 폰트에서 정확히 그 코드 하나로 나뉘고, 읽히는 글(ToUnicode·인코딩)이 char 이며, 내장되지 않은 폰트(Type 3 아님)면
 * 뷰어가 그리는 글자(drawnText)도 char 다(모르면 — null — 읽히는 글을 믿는다. 원본이 이미 그 코드를 찍고 있는 경우만 여기까지 온다)
 */
export function readsBack(font: LineFont, unit: CodeUnit, char: string): boolean {
  const split = font.split(unitBytes(unit));
  if (split === null || split.length !== 1 || split[0]!.code !== unit.code || split[0]!.bytes !== unit.bytes) return false;
  if (font.text(unit) !== char) return false;
  if (font.embedded || font.kind === "type3") return true;
  const drawn = font.drawnText(unit);
  return drawn === null || drawn === char;
}

/** 찍힌 코드를 "그리는 글자"로 찾는 표(집합마다 한 번 — 폰트 → 그리는 글자 → 코드 오름차순의 첫 코드) */
const drawnIndex = new WeakMap<GlyphSet, Map<LineFont, Map<string, CodeUnit>>>();
function drawnCode(set: GlyphSet, font: LineFont, char: string): CodeUnit | null {
  let index = drawnIndex.get(set);
  if (index === undefined) {
    index = new Map();
    for (const [f, units] of set.entries()) {
      const byChar = new Map<string, CodeUnit>();
      for (const u of units) {
        const d = f.drawnText(u);
        if (d !== null && !byChar.has(d)) byChar.set(d, u);
      }
      index.set(f, byChar);
    }
    drawnIndex.set(set, index);
  }
  return index.get(font)?.get(char) ?? null;
}

/** 볼 사전: base 의 사전, 그다음 같은 줄의 글자들이 쓰는 사전 가운데 baseName 이 같고(빈 이름은 아님) kind 가 같고 이름이 있는 것을 줄에 나온 차례로 */
function candidates(base: Glyph & { readonly fontName: string }, lineGlyphs: readonly Glyph[]): { font: LineFont; fontName: string }[] {
  const out = [{ font: base.font, fontName: base.fontName }];
  const seen = new Set<LineFont>([base.font]);
  if (base.font.baseName === "") return out;
  for (const g of lineGlyphs) {
    if (seen.has(g.font) || g.fontName === null || g.font.baseName !== base.font.baseName || g.font.kind !== base.font.kind) continue;
    seen.add(g.font);
    out.push({ font: g.font, fontName: g.fontName });
  }
  return out;
}

/**
 * base(이어받을 글자)의 사전 → 같은 줄의 같은 이름·같은 종류 사전 차례로 char 를 찍을 코드를 고른다(검사 2 포함).
 * 첫째 걸음: 사전마다 codesFor(char) 가운데 usableCode 이고 폭이 있는 첫 코드. 둘째 걸음(첫째에서 못 찾으면): 찍힌 코드 가운데 그리는 글자가
 * char 인 첫 코드. 고른 코드가 되읽기를 통과하지 못하면 다음 후보로 넘어가지 않고 readback. 아무것도 없으면 glyph-missing
 */
export function encodeChar(char: string, base: Glyph, lineGlyphs: readonly Glyph[], set: GlyphSet, third?: ThirdStep): EncodeResult {
  if (base.fontName === null) return { ok: false, reason: "unnamed-font" };
  const fonts = candidates(base as Glyph & { readonly fontName: string }, lineGlyphs);
  const pick = (font: LineFont, fontName: string, unit: CodeUnit, width: number): EncodeResult =>
    readsBack(font, unit, char) ? { ok: true, value: { font, fontName, unit, width } } : { ok: false, reason: "readback" };
  for (const { font, fontName } of fonts) {
    for (const unit of font.codesFor(char)) {
      const width = font.width(unit);
      if (width !== null && usableCode(font, unit, set)) return pick(font, fontName, unit, width);
    }
  }
  for (const { font, fontName } of fonts) {
    const unit = drawnCode(set, font, char);
    const width = unit === null ? null : font.width(unit);
    if (unit !== null && width !== null && usableCode(font, unit, set)) return pick(font, fontName, unit, width);
  }
  return third === undefined || char === " " ? { ok: false, reason: "glyph-missing" } : thirdStep(char, base, third);
}

/** 셋째 걸음(머리 주석). 바탕 사전에 이름이 있는 것은 encodeChar 가 이미 확인했다 */
function thirdStep(char: string, base: Glyph, step: ThirdStep): EncodeResult {
  if (base.font.kind === "type3") return { ok: false, reason: "glyph-type3" };
  const g = step.source.glyphFor(char);
  if (g === null || (!g.inked && !g.space)) return { ok: false, reason: "font-lacks" };
  if (step.mode === "collect") {
    step.need({ edit: step.edit, base, char, id: g.id });
    return { ok: false, reason: "glyph-missing" };
  }
  const nf = step.fonts.get(step.source.key);
  const code = nf?.codeOf.get(g.id);
  if (nf === undefined || code === undefined) return { ok: false, reason: "glyph-missing" }; // 살피기와 어긋남(방어 — 조각에 없는 글리프)
  const unit: CodeUnit = { code, bytes: 2 };
  const ink = nf.font.ink?.(unit) ?? null;
  if ((ink === null || ink === "empty") && !g.space) return { ok: false, reason: "font-lacks" };
  const width = nf.font.width(unit);
  if (width === null || !readsBack(nf.font, unit, char)) return { ok: false, reason: "readback" };
  return { ok: true, value: { font: nf.font, fontName: nf.name, unit, width, fresh: { key: step.source.key, id: g.id } } };
}

/**
 * 폭 차(1/1000 글자 공간 — 스펙 6.2 검사 1): (새 폭 + 새 코드가 1바이트 공백이면 Tw×1000/크기) − (원래 폭 + 원래 코드가 그러면 같은 값).
 * 크기는 원래 글자의 Tf 크기(다른 사전으로 바꿔도 같은 크기로 적는다). 원래 폭을 모르거나 크기가 0 인데 공백이 끼면 NaN(원점 유지 아님)
 */
export function widthDiff(target: Glyph, to: Encoded): number {
  const old = target.font.width(target.unit);
  if (old === null) return NaN;
  const tw = (font: LineFont, unit: CodeUnit): number => (font.isSpace(unit) && target.state.tw !== 0 ? (target.state.tw * 1000) / target.state.size : 0);
  return to.width + tw(to.font, to.unit) - (old + tw(target.font, target.unit));
}
