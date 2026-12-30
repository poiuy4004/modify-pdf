// 글꼴 선택의 갈래·이름·기억(4단계 C D19·D2·D21). 갈래는 흐름이 방금 판정한 값이 아니라 **판정 기억**으로 정한다(앱 쪽 방어 — 엔진은 갈래를 다시
// 셀 수 없다): imported 는 모든 조각에 (조각, 글꼴) accept 기억이 있을 때만, same-name 은 모든 조각이 내장되지 않았고 이름이 접기로 같을 때만,
// 그 밖은 fallback. 조각 하나만 accept 이고 다른 조각이 같은 이름인 섞인 경우도 fallback 이다(위 두 조건 가운데 어느 것도 "모든 조각"을 채우지 못한다).
import { sameFontName } from "../core/font-name-fold.ts";
import { parseGlyphFontKey, weakerTag, type FontTag, type GlyphFontKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import type { GlyphFontStore } from "./glyph-font-store.ts";
import type { LineFontMemory } from "./line-font-memory.ts";

/** names: 글꼴 파일의 이름들(PS·전체·가족 — 사용자 글꼴만. 보유 글꼴은 [] 라 same-name 이 되지 않는다) */
export function decideTag(needs: readonly GlyphNeed[], key: GlyphFontKey, names: readonly string[], memory: Pick<LineFontMemory, "verdict">): FontTag {
  if (needs.length === 0) return "fallback";
  if (needs.every((n) => memory.verdict(n.slot.key, key) === "accept")) return "imported";
  if (names.length > 0 && needs.every((n) => !n.slot.embedded && sameFontName(n.slot.baseName, names))) return "same-name";
  return "fallback";
}

/** 표시 이름(D2: 가족 이름 + 하위 가족, 없으면 전체 이름·PS 이름) */
export function faceName(f: FaceInfo): string {
  const both = `${f.family} ${f.subfamily}`.trim();
  return f.family !== "" ? both : f.fullName || f.postscriptName;
}

export const faceNames = (f: FaceInfo): string[] => [f.postscriptName, f.fullName, f.family].filter((n) => n !== "");

export function remember(memory: Pick<LineFontMemory, "setChoice">, needs: readonly GlyphNeed[], c: LineFontChoice): void {
  for (const n of needs) memory.setChoice(n.slot.key, c);
}

/**
 * 세션 기억의 선택(D19 ①): 모든 조각에 같은 글꼴의 기억이 있고, 판정 기억으로 다시 정한 갈래가 기억한 갈래(가장 약한 것)와 같을 때만.
 * 사용자 글꼴은 바이트가 창고에 있어야 한다(놓으면 기억도 지워지지만 한 번 더 본다). names: 그 글꼴의 이름들(decideTag 에 넘긴다)
 */
export function remembered(needs: readonly GlyphNeed[], memory: LineFontMemory, names: (key: GlyphFontKey) => readonly string[] | null): LineFontChoice | null {
  const choices = needs.map((n) => memory.choice(n.slot.key));
  const first = choices[0];
  if (first === undefined || choices.some((c) => c === undefined || c.key !== first.key)) return null;
  const known = names(first.key);
  if (known === null) return null;
  const tag = choices.reduce<FontTag>((t, c) => weakerTag(t, c!.tag), first.tag);
  return decideTag(needs, first.key, known, memory) === tag ? { ...first, tag } : null;
}

/** 기억의 선택을 다시 정할 때 쓰는 글꼴 이름(보유 [] — same-name 이 되지 않는다, 사용자 글꼴은 창고에 없으면 null) */
export const namesOf = (userFonts: Pick<GlyphFontStore, "info">) => (key: GlyphFontKey): readonly string[] | null => {
  if (parseGlyphFontKey(key)?.kind === "owned") return [];
  const info = userFonts.info(key);
  return info === undefined ? null : faceNames(info.face);
};
