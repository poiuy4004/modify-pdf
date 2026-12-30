// 고른 글꼴이 엔진 글꼴 등록소 상한 안에 드는지 미리 셈한다(5단계 A 과제 8 — 계획 D24, 4단계 넘김 ①). 글꼴 고르는 흐름이 chosen 을 내기 직전에 부른다.
// 셈하는 집합: 지금 문서(이력의 present)의 줄 편집이 가리키는 열쇠 ∪ 새 열쇠 — 저장·미리보기가 등록소에 한꺼번에 고정하는 집합이 이것이다
// (engine/font-requests.ts referencedFontKeys 의 build·preview). 되돌린 편집(future)·옛 편집(past)은 등록소 LRU 가 잊을 수 있어 세지 않는다 — 그래야
// 문구대로 "되돌린 뒤 다시 고르면" 받는다. 바이트: 사용자 글꼴은 창고의 파일 바이트, 보유 글꼴은 글꼴 파일 크기(FONT_FILES).
import { glyphFontsInState } from "../core/asset-usage.ts";
import type { DocState } from "../core/doc-state.ts";
import { fitsRegistry, fontFileOf, type FontSize } from "../core/font-registry-fit.ts";
import { parseGlyphFontKey, type GlyphFontKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import { FONT_FILES } from "./font-manifest.ts";
import type { GlyphFontStore } from "./glyph-font-store.ts";
import { FONT_FLOW_TEXT } from "./line-font-text.ts";

/** 열쇠 하나의 바이트(창고에 없는 사용자 글꼴은 0 — 열쇠 수 상한은 그대로 센다) */
export function fontSizeOf(key: GlyphFontKey, userFonts: Pick<GlyphFontStore, "bytes">): FontSize {
  const parsed = parseGlyphFontKey(key);
  const bytes = parsed?.kind === "owned" ? FONT_FILES[parsed.font].bytes : (userFonts.bytes(key)?.byteLength ?? 0);
  return { bytes, file: fontFileOf(key) };
}

/** 받으면 chosen, 상한을 넘으면 failed(D24 문구 — 다시 시도 = retry, 보통 묻기로 돌아가기) */
export function admitChoice(
  present: DocState | undefined,
  userFonts: Pick<GlyphFontStore, "bytes">,
  choice: LineFontChoice,
  retry: () => void,
): { readonly step: "chosen"; readonly choice: LineFontChoice } | { readonly step: "failed"; readonly text: string; readonly retry: () => void } {
  const keys = present === undefined ? [] : [...glyphFontsInState(present)];
  const held = new Map(keys.map((k) => [k, fontSizeOf(k, userFonts)] as const));
  return fitsRegistry(held, choice.key, fontSizeOf(choice.key, userFonts)) ? { step: "chosen", choice } : { step: "failed", text: FONT_FLOW_TEXT.registryFull, retry };
}
