// PDF.js 글자표의 폰트를 조각에 잇고 판정 입력(FontSample)을 짓는다(4단계 C 과제 2 — 계획 개정 1 의 D3′).
// 이름: 선행 측정(spike/lib/pdf-glyph-table.mjs)은 꼬리표까지 **정확히 같은** 이름(PDF.js 폰트 name = /BaseFont, Type0 이면 자손의 것 —
// 설치본 translateFont)으로 견준다. 여기도 먼저 정확히 같은 이름으로 거르고, 그런 이름의 폰트가 아예 없을 때만 꼬리표("ABCDEF+")를 뗀 이름으로 내려간다
// (내려간 단계에서는 조각 이름에 꼬리표가 있으면 꼬리표 없는 PDF.js 폰트를 뺀다 — 내장되지 않은 대체 글꼴일 수 있다).
// 내장되지 않은 대체 글꼴로 잇지 않는다: PDF.js 는 내장 여부를 내보내지 않으므로(isInternalFont 는 내보내는 속성이 아니다, missingFile 은
// 표준 글꼴 자료로 대체한 TrueType 에서 거짓) 엔진이 알려 준 이름(모을 쪽의 내장되지 않은 사전 이름)의 PDF.js 폰트와 missingFile 인 것은 뺀다.
// 이 때문에 내장 조각과 내장되지 않은 사전의 이름이 꼬리표까지 같으면 이을 것이 없어 unknown(닫힌 쪽).
// 고르기: 남은 것이 하나면 폭과 무관하게 잇고, 여럿일 때만 엔진 폭 표와 PDF.js 폭이 가장 많이 맞는 것(같으면 PDF.js 가 먼저 낸 것). 없으면 unknown.
// 폭은 폭 표 값을 쓴다(없을 때만 PDF.js 값) — PDF.js 폭은 FontMatrix 가 1/1000 이 아닌 Type 1 에서 그만큼 바뀐다(선행 측정 ko-pretendard).
// 폭 표에 없는 코드의 바이트 수는 identity 이면 2, 아니면 1 로 놓는다(가정 — 코드 집합이 갈리는 것은 코드 상한·폼 묶음 차례에서만).
// 닫힌 쪽으로 실패: 글자표에 Float16 경로가 하나라도 있으면(판정 워커의 Float16 끄기가 듣지 않음) unknown("경로 정밀도").
import type { EmPath } from "../core/em-path.ts";
import { MATCH_WIDTH_TOL } from "../core/glyph-font-limits.ts";
import type { SlotSide, SlotWidth } from "../core/glyph-sample.ts";
import type { FontSample, SampleGlyph } from "./same-font.ts";

/** PDF.js 글자 하나: code = originalCharCode, unicode = 한 코드포인트이고 trim 뒤 비지 않을 때만, path = em(y 위), 읽지 못했으면 null */
export interface PdfGlyph { readonly code: number; readonly unicode: string | null; readonly width: number | null; readonly path: EmPath | null }
export interface PdfFont { readonly loadedName: string; readonly name: string | null; readonly missingFile: boolean; readonly glyphs: readonly PdfGlyph[] }
/** float16·float32: 경로 배열의 꼴을 센 수 */
export interface PdfGlyphTable { readonly fonts: readonly PdfFont[]; readonly float16: number; readonly float32: number }

export type SampleFromPdf =
  | { readonly ok: true; readonly sample: FontSample; readonly font: string; readonly agree: number; readonly total: number }
  | { readonly ok: false; readonly why: string };

export const PRECISION_WHY = "경로 정밀도";
export const NO_FONT_WHY = "같은 이름의 PDF.js 폰트 없음";

const TAG = /^[A-Z]{6}\+/;
/** 부분 글꼴 꼬리표를 뗀 이름(엔진 line-font-dict.ts 의 stripTag 와 같은 규칙 — 판정 워커가 엔진 모듈을 싣지 않게 따로 둔다) */
const bare = (name: string): string => name.replace(TAG, "");

/** 폭 표와 맞는 글자 수 */
function agreeing(font: PdfFont, table: ReadonlyMap<number, SlotWidth>): number {
  let n = 0;
  for (const g of font.glyphs) {
    const w = table.get(g.code)?.width;
    if (w != null && g.width !== null && Math.abs(w - g.width) <= MATCH_WIDTH_TOL) n++;
  }
  return n;
}

/**
 * 이을 수 있는 같은 이름의 폰트들: 정확히 같은 이름 → 없으면 꼬리표를 뗀 이름.
 * 정확히 같은 이름의 PDF.js 폰트가 (빼기 전에) 하나라도 있으면 내려가지 않는다 — 그것이 모두 빠졌다면(내장되지 않은 사전과 이름이 같음·
 * missingFile·글자 없음) 이을 것이 없는 것이고, 꼬리표만 같은 다른 부분 글꼴로 이으면 엉뚱한 조각과 견준다(검토 수정 2).
 */
function sameName(fonts: readonly PdfFont[], slot: SlotSide): PdfFont[] {
  const banned = new Set(slot.nonEmbeddedNames);
  const usable = fonts.filter((f): f is PdfFont & { name: string } => f.name !== null && !f.missingFile && f.glyphs.length > 0 && !banned.has(f.name));
  const exact = usable.filter((f) => slot.names.includes(f.name));
  if (exact.length > 0) return exact;
  if (fonts.some((f) => f.name !== null && slot.names.includes(f.name))) return [];
  const bares = new Set(slot.names.map(bare));
  const tagged = slot.names.some((n) => TAG.test(n));
  return usable.filter((f) => bares.has(bare(f.name)) && (!tagged || TAG.test(f.name)));
}

export function sampleFromPdf(table: PdfGlyphTable, slot: SlotSide): SampleFromPdf {
  if (table.float16 > 0) return { ok: false, why: PRECISION_WHY };
  const widths = new Map(slot.widths.map((w) => [w.code, w]));
  const same = sameName(table.fonts, slot);
  if (same.length === 0) return { ok: false, why: NO_FONT_WHY };
  // sort 는 안정 정렬이라 같은 수면 PDF.js 가 먼저 낸 폰트가 앞에 남는다(선행 측정과 같은 차례). 하나면 폭과 무관하게 그것
  const ranked = same.map((f) => ({ f, agree: agreeing(f, widths) })).sort((a, b) => b.agree - a.agree);
  const { f, agree } = ranked[0]!;
  const glyphs = f.glyphs.map((g): SampleGlyph => {
    const w = widths.get(g.code);
    const bytes = w?.bytes ?? (slot.identity ? 2 : 1);
    return { code: g.code, bytes, text: g.unicode, width: w?.width ?? g.width, path: g.path, ...(slot.identity && bytes === 2 ? { cid: g.code } : {}) };
  });
  return { ok: true, sample: { glyphs, identity: slot.identity }, font: f.loadedName, agree, total: f.glyphs.length };
}
