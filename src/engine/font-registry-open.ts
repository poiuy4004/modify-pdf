// 등록소에 넣을 글꼴 바이트를 연다(4단계 C D5·D17·G9). 보유 글꼴(owned:)은 저장소에 든 신뢰하는 파일이라 그대로 풀고,
// 사용자 글꼴(user:)은 화면 살피기(judge/font-inspect.ts)와 같은 거절을 엔진이 다시 한다 — 화면이 열쇠를 바이트에서 만든다는 약속을 믿지 않는다:
// 크기 상한 → sha-256 = 열쇠의 해시 → 머리·표 디렉터리(core/font-file-check.ts) → 얼굴 번호 범위 → OS/2·fsType·fvar(core/font-embed-rule.ts)
// → cmap 펼친 수 상한(core/sfnt-cmap-bound.ts) → fontkit(fontkitCall). 앞 단계가 거절하면 뒤는 읽지 않는다.
// 모음의 다른 얼굴이 깨졌으면 살피기와 같은 머리 복사본(healCollection)으로 연다 — 얼굴 번호 N 은 살핀 얼굴과 늘 같은 얼굴이다.
import { embedRule } from "../core/font-embed-rule.ts";
import { fontDirectories, healCollection } from "../core/font-file-check.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { parseGlyphFontKey } from "../core/glyph-font-key.ts";
import { FONT_FILE_MAX_BYTES, GLYPH_TAG_HASH_CHARS, REGISTRY_MAX_CMAP_CODES } from "../core/glyph-font-limits.ts";
import { cmapCodeCount } from "../core/sfnt-cmap-bound.ts";
import { readOs2 } from "../core/sfnt-directory.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { FONT_TAGS, type FontkitFont, type FontkitModule } from "./font-shelf.ts";
import { fontkitCall } from "./fontkit-call.ts";
import { canonicalize, type GlyphCanon } from "./glyph-canon.ts";

/**
 * 연 얼굴: canonicalize 를 거친 얼굴, 그 글자열, 부분 집합 꼬리표 씨앗(D6), 보유 글꼴인가(D24 — 커닝 허용), 원본 말고 더 붙잡은 바이트(모음 머리
 * 복사본 — 등록소 셈에 넣는다, 검토 Minor 2)
 */
export interface OpenedFace { readonly face: FontkitFont; readonly canon: GlyphCanon; readonly hash16: string; readonly trusted: boolean; readonly extraBytes: number }

const refuse = (why: string): EngineError => new EngineError("font-unavailable", `글꼴 파일을 등록하지 못했습니다(${why})`);

/** 바이트의 sha-256 소문자 16진(워커·Node 의 crypto.subtle) */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}

/** fontkit 결과가 쓸 수 있는 얼굴인가(살피기의 no-usable-face 와 같은 기준 + 모음이 아님) */
function usable(f: unknown): f is FontkitFont {
  if (typeof f !== "object" || f === null || typeof (f as FontkitFont).layout !== "function") return false;
  const face = f as FontkitFont;
  return fontkitCall(() => face.unitsPerEm > 0 && face.numGlyphs > 0 && (face.postscriptName ?? "") !== "");
}

/** 보유 글꼴: 글꼴 하나짜리 파일(font-shelf.ts parse 와 같다). 합자 글자열까지 맞춘다 */
function openOwned(fk: FontkitModule, bytes: Uint8Array, seed: string): OpenedFace {
  const font = fontkitCall((): unknown => fk.create(bytes));
  if (!usable(font)) throw refuse("format");
  return { face: font, canon: canonicalize(font), hash16: seed, trusted: true, extraBytes: 0 };
}

/** 사용자 글꼴의 얼굴 index: 바이트만 읽는 검사를 모두 지난 뒤에만 fontkit 으로 연다 */
function openUserFace(fk: FontkitModule, bytes: Uint8Array, index: number): { face: FontkitFont; extraBytes: number } {
  const dirs = fontDirectories(bytes);
  if (typeof dirs === "string") throw refuse(dirs);
  const dir = dirs[index];
  if (dir === undefined) throw refuse("face-range");
  if (typeof dir === "string") throw refuse(dir);
  const os2 = readOs2(bytes, dir);
  const rule = embedRule(os2?.fsType ?? null, dir.tables.has("fvar"), os2?.version);
  if (rule !== "editable" && rule !== "installable") throw refuse(rule);
  const codes = cmapCodeCount(bytes, dir);
  if (codes === null || codes > REGISTRY_MAX_CMAP_CODES) throw refuse("cmap");
  const healed = healCollection(bytes, dirs);
  const opened = fontkitCall((): unknown => fk.create(healed));
  const face = typeof opened === "object" && opened !== null && "fonts" in opened
    ? fontkitCall(() => (opened as { readonly fonts: readonly unknown[] }).fonts[index])
    : index === 0 ? opened : undefined;
  if (!usable(face)) throw refuse("no-usable-face");
  return { face, extraBytes: healed === bytes ? 0 : healed.byteLength };
}

/** 열쇠와 바이트로 얼굴을 연다. 거절은 EngineError("font-unavailable"), 열쇠 꼴이 틀리면 internal */
export async function openRegistryFace(key: GlyphFontKey, bytes: Uint8Array, fk: FontkitModule): Promise<OpenedFace> {
  const parsed = parseGlyphFontKey(key);
  if (parsed === null) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  if (parsed.kind === "owned") return openOwned(fk, bytes, FONT_TAGS[parsed.font]);
  if (bytes.byteLength > FONT_FILE_MAX_BYTES) throw refuse("too-large");
  if ((await sha256Hex(bytes)) !== parsed.hash) throw refuse("hash");
  const { face, extraBytes } = openUserFace(fk, bytes, parsed.face);
  // 믿지 않는 GSUB 를 엔진 워커에서 조회하지 않는다(Global Constraints 18) — 합자 후보 없이 대표 글자만
  return { face, canon: canonicalize(face, false), hash16: parsed.hash.slice(0, GLYPH_TAG_HASH_CHARS), trusted: false, extraBytes };
}
