// 새 글자를 넣을 글꼴의 열쇠와 편집 값에 담기는 글꼴 선택(4단계 C 과제 4 — 계획 D1·D2).
// 열쇠는 문자열 하나다: 보유 글꼴 `owned:${FontKey}`(FontKey 의 닫힌 다섯 — D1), 사용자가 가져온 글꼴 파일 `user:${sha256 16진 64자}:${얼굴 번호}`.
// 가져온 글꼴 바이트는 세션 메모리에만 있고 열쇠(해시)로 가리킨다. 이 모듈은 순수 값 검사·조립만 한다.
import { hasExactKeys } from "./own-keys.ts";
import { FONT_KEYS, type FontKey } from "./objects.ts";

export type GlyphFontKey = `owned:${FontKey}` | `user:${string}:${number}`;

const HASH = /^[0-9a-f]{64}$/;
const FACE = /^(?:0|[1-9][0-9]*)$/;
const OWNED = "owned:";
const USER = "user:";

/** 보유 글꼴의 열쇠 */
export function ownedKey(k: FontKey): GlyphFontKey {
  return `${OWNED}${k}`;
}

/** 가져온 글꼴 파일(해시 + 얼굴 번호)의 열쇠. 꼴이 틀리면 RangeError */
export function userKey(sha256Hex: string, face: number): GlyphFontKey {
  if (!HASH.test(sha256Hex) || !Number.isSafeInteger(face) || face < 0) throw new RangeError("글꼴 열쇠의 꼴이 맞지 않습니다");
  return `${USER}${sha256Hex}:${face}`;
}

/** 열쇠 문자열을 풀어 읽는다. 모르는 꼴이면 null */
export function parseGlyphFontKey(v: string): { kind: "owned"; font: FontKey } | { kind: "user"; hash: string; face: number } | null {
  if (v.startsWith(OWNED)) {
    const font = v.slice(OWNED.length);
    return (FONT_KEYS as readonly string[]).includes(font) ? { kind: "owned", font: font as FontKey } : null;
  }
  if (!v.startsWith(USER)) return null;
  const parts = v.slice(USER.length).split(":");
  if (parts.length !== 2 || !HASH.test(parts[0]!) || !FACE.test(parts[1]!)) return null;
  const face = Number(parts[1]);
  return Number.isSafeInteger(face) ? { kind: "user", hash: parts[0]!, face } : null;
}

export function isGlyphFontKey(v: unknown): v is GlyphFontKey {
  return typeof v === "string" && parseGlyphFontKey(v) !== null;
}

/** 새 글자의 갈래: 가져온 글꼴 / 같은 이름의 글꼴 파일 / 다른 글꼴로 대체(스펙 3.2) */
export type FontTag = "imported" | "same-name" | "fallback";
const FONT_TAGS: readonly string[] = Object.freeze(["imported", "same-name", "fallback"]);

/** 편집 값의 글꼴 선택. name = 글꼴 파일의 표시 이름(가족 이름 + 하위 가족, 보유 글꼴은 그 글꼴의 라벨) */
export interface LineFontChoice { readonly key: GlyphFontKey; readonly tag: FontTag; readonly name: string }

export function isLineFontChoice(v: unknown): v is LineFontChoice {
  if (!hasExactKeys(v, ["key", "tag", "name"])) return false;
  return isGlyphFontKey(v["key"]) && typeof v["tag"] === "string" && FONT_TAGS.includes(v["tag"]) && typeof v["name"] === "string" && v["name"] !== "";
}

const TAG_RANK: Readonly<Record<FontTag, number>> = { fallback: 0, "same-name": 1, imported: 2 };

/** 두 갈래 가운데 약한 쪽(fallback < same-name < imported) — 여러 조각을 한 편집이 쓰면 가장 약한 갈래로 말한다 */
export const weakerTag = (a: FontTag, b: FontTag): FontTag => (TAG_RANK[a] <= TAG_RANK[b] ? a : b);
