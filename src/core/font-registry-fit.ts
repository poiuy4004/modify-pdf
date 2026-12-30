// 엔진 글꼴 등록소 상한 셈(5단계 A 과제 8 — 계획 D24, 4단계 넘김 ①). 상한 값은 glyph-font-limits.ts(REGISTRY_MAX_FONTS·REGISTRY_MAX_BYTES).
// 화면은 고르기 전에 "지금 문서가 가리키는 열쇠 ∪ 새 열쇠"가 상한 안인지 보고(fitsRegistry), 엔진 등록소(engine/font-registry.ts)도 같은 셈
// (registryBytes)으로 바이트 합을 낸다: 같은 파일(모음 .ttc 의 얼굴들)의 바이트는 한 번만 센다.
import { parseGlyphFontKey, type GlyphFontKey } from "./glyph-font-key.ts";
import { REGISTRY_MAX_BYTES, REGISTRY_MAX_FONTS } from "./glyph-font-limits.ts";

/** 글꼴 열쇠 하나가 붙잡는 바이트. file = 바이트를 나눠 쓰는 단위(사용자 글꼴은 파일 해시, 보유 글꼴은 그 열쇠) */
export interface FontSize { readonly bytes: number; readonly file: string }

/** 바이트를 나눠 쓰는 단위: 사용자 글꼴은 파일 해시(얼굴 번호와 무관), 보유 글꼴(과 모르는 꼴)은 열쇠 그대로 */
export function fontFileOf(key: GlyphFontKey): string {
  const parsed = parseGlyphFontKey(key);
  return parsed?.kind === "user" ? parsed.hash : key;
}

/** 바이트 합 — 같은 file 은 한 번만(같은 파일이면 바이트도 같다. 혹시 다르면 큰 쪽) */
export function registryBytes(sizes: Iterable<FontSize>): number {
  const byFile = new Map<string, number>();
  for (const s of sizes) byFile.set(s.file, Math.max(byFile.get(s.file) ?? 0, s.bytes));
  let sum = 0;
  for (const b of byFile.values()) sum += b;
  return sum;
}

/** held(지금 가리키는 열쇠) ∪ next 가 열쇠 수·바이트 상한 안인가. next 가 이미 held 에 있으면 늘 받는다(새로 붙잡는 것이 없다) */
export function fitsRegistry(held: ReadonlyMap<GlyphFontKey, FontSize>, next: GlyphFontKey, nextSize: FontSize): boolean {
  if (held.has(next)) return true;
  if (held.size + 1 > REGISTRY_MAX_FONTS) return false;
  return registryBytes([...held.values(), nextSize]) <= REGISTRY_MAX_BYTES;
}
