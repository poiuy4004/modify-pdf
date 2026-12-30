// 상태·이력이 가리키는 그림 자산과 글꼴(3단계 스펙 3.1: 이력의 어느 칸도 가리키지 않게 된 자산은 놓는다).
// 원본 바이트의 같은 규칙은 source-usage.ts 에 있다. 놓는 일 자체는 앱이 한다.
// 기존 그림 갈기(5단계 A)의 새 그림(imageEdits 의 replacement.asset)도 같은 자산 창고를 쓰므로 함께 센다.

import { pageObjectsOf } from "./content-key.ts";
import { needsSansFont } from "./form-assets.ts";
import type { DocState, PageId } from "./doc-state.ts";
import type { GlyphFontKey } from "./glyph-font-key.ts";
import type { History } from "./history.ts";
import { imageEditsOn, type ImageEdit } from "./image-edits.ts";
import { FALLBACK_FONT, type AssetId, type FontKey, type PageObject } from "./objects.ts";


const SANS_400: FontKey = "sans-400";

function addAssets(out: Set<AssetId>, objects: Iterable<PageObject>): void {
  for (const o of objects) if (o.kind === "image") out.add(o.asset);
}

/** 그림 편집의 갈기 자산 */
function addReplacements(out: Set<AssetId>, edits: Iterable<ImageEdit>): void {
  for (const e of edits) if (e.replacement !== undefined) out.add(e.replacement.asset);
}

/** 상태 전체: 이미지 개체 + 갈기 자산 */
function addStateAssets(out: Set<AssetId>, state: DocState): void {
  addAssets(out, Object.values(state.objects));
  for (const edits of Object.values(state.imageEdits)) addReplacements(out, edits);
}

function fontsIn(objects: Iterable<PageObject>): ReadonlySet<FontKey> {
  const out = new Set<FontKey>();
  for (const o of objects) {
    if (o.kind !== "text") continue;
    out.add(o.font);
    out.add(FALLBACK_FONT);
  }
  return out;
}

/** 이미지 개체와 그림 갈기가 가리키는 자산 */
export function assetsOf(state: DocState): ReadonlySet<AssetId> {
  const out = new Set<AssetId>();
  addStateAssets(out, state);
  return out;
}

/** 텍스트 개체의 글꼴 + 텍스트가 하나라도 있으면 "sans-400"(대체 글꼴 — 설계 결정 7) */
export function fontsOf(state: DocState): ReadonlySet<FontKey> {
  const out = new Set(fontsIn(Object.values(state.objects)));
  if (needsSansFont(state)) out.add(SANS_400); // 남은 쪽에 위젯이 있는 대체 한글 글꼴 칸(5단계 C D24 — 지운 쪽만의 값은 글꼴을 요구하지 않는다)
  return out;
}

/**
 * past ∪ present ∪ future ∪ saved 의 모든 상태가 가리키는 자산. base 도 함께 본다(source-usage 와 같은 모양 —
 * 처음 연 상태에는 개체가 없으므로 결과는 같고, 혹시 있더라도 놓지 않는 쪽이 안전하다)
 */
export function assetsInHistory(h: History<DocState>): ReadonlySet<AssetId> {
  const out = new Set<AssetId>();
  const add = (state: DocState): void => addStateAssets(out, state);
  h.past.forEach(add);
  add(h.present);
  h.future.forEach(add);
  add(h.saved);
  add(h.base);
  return out;
}

/** 그 쪽 이미지 개체와 그림 갈기가 가리키는 자산 */
export function pageAssets(state: DocState, page: PageId): ReadonlySet<AssetId> {
  const out = new Set<AssetId>();
  addAssets(out, pageObjectsOf(state, page));
  addReplacements(out, imageEditsOn(state, page));
  return out;
}

/** 그 쪽 텍스트의 글꼴 + 텍스트가 있으면 대체 글꼴 */
export function pageFonts(state: DocState, page: PageId): ReadonlySet<FontKey> {
  const out = new Set(fontsIn(pageObjectsOf(state, page)));
  // 그 쪽(바탕 원본 쪽)에 위젯이 있는 sans 칸 값이 있으면 대체 글꼴(엔진의 remainingFields 규칙과 짝 — D24)
  if (needsSansFont(state, page)) out.add(SANS_400);
  return out;
}

/**
 * past ∪ present ∪ future ∪ saved ∪ base 의 줄 편집이 가리키는 글꼴 열쇠(4단계 C D21 — 사용자 글꼴 바이트 놓기). 글꼴 선택은 새 글자를 넣는 편집에만
 * 있다(정규형 — D2). 보유 글꼴 열쇠도 함께 나오지만 놓기는 사용자 글꼴 창고에 든 것만 본다
 */
export function glyphFontsInHistory(h: History<DocState>): ReadonlySet<GlyphFontKey> {
  const out = new Set<GlyphFontKey>();
  const add = (state: DocState): void => {
    for (const k of glyphFontsInState(state)) out.add(k);
  };
  h.past.forEach(add);
  add(h.present);
  h.future.forEach(add);
  add(h.saved);
  add(h.base);
  return out;
}

/** 상태 하나의 줄·문단 편집이 가리키는 글꼴 열쇠 — 저장·미리보기가 엔진 등록소에 한꺼번에 고정하는 집합(5단계 A 과제 8 — D24 의 미리 셈) */
export function glyphFontsInState(state: DocState): ReadonlySet<GlyphFontKey> {
  const out = new Set<GlyphFontKey>();
  for (const edits of Object.values(state.lineEdits)) for (const e of edits) if (e.font !== undefined) out.add(e.font.key);
  for (const edits of Object.values(state.paragraphEdits)) for (const e of edits) if (e.font !== undefined) out.add(e.font.key); // 문단 편집(5단계 D)도 글꼴 선택을 지닌다
  return out;
}
