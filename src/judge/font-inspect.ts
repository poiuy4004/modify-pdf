// 사용자 글꼴 파일 살피기(4단계 C D17). 판정 워커 안에서만 쓴다(fontkit). 바이트는 믿지 않는다:
// 크기 상한 → 머리 꼬리표 → 표 디렉터리(길이로 막음) → fontkit 순으로, 앞 단계가 거절하면 뒤는 읽지 않는다.
import { embedRule, type FontEmbedRefusal } from "../core/font-embed-rule.ts";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import { fontDirectories, healCollection, type FontFileRefusal } from "../core/font-file-check.ts";
import { readOs2, type SfntDirectory } from "../core/sfnt-directory.ts";

type FontkitModule = typeof import("@cantoo/fontkit");
type Face = import("@cantoo/fontkit").Font;

export type { FontFileRefusal };

export interface FaceInfo {
  readonly index: number;
  readonly postscriptName: string;
  readonly fullName: string;
  readonly family: string;
  readonly subfamily: string;
  readonly embed: "editable" | "installable" | FontEmbedRefusal;
  readonly variable: boolean;
  readonly glyphs: number;
}

/** fontkit 으로 연 얼굴들(단일이면 하나). 열지 못하면 null */
function open(fk: FontkitModule, b: Uint8Array): readonly Face[] | null {
  try {
    const f = fk.create(b);
    return "fonts" in f ? [...f.fonts] : [f];
  } catch {
    return null;
  }
}

/** 얼굴 정보. 이름이 비었거나 글리프가 없는(fontkit 이 표 풀기 오류를 삼킨) 얼굴은 no-usable-face */
function faceInfo(b: Uint8Array, index: number, font: Face | null, dir: SfntDirectory): FaceInfo | FontFileRefusal {
  try {
    if (font === null) return "no-usable-face";
    const variable = dir.tables.has("fvar");
    const os2 = readOs2(b, dir);
    const info: FaceInfo = {
      index, postscriptName: font.postscriptName ?? "", fullName: font.fullName ?? "", family: font.familyName ?? "",
      subfamily: font.subfamilyName ?? "", embed: embedRule(os2?.fsType ?? null, variable, os2?.version), variable, glyphs: font.numGlyphs,
    };
    return info.postscriptName === "" || info.glyphs === 0 ? "no-usable-face" : info;
  } catch {
    return "no-usable-face";
  }
}

/** 글꼴 파일 바이트를 살펴 얼굴 목록을 돌려준다. 얼굴의 embed 가 거절 값이어도 목록에 둔다(화면이 사유를 보인다).
 *  읽을 수 있는 얼굴이 없으면 첫 얼굴의 사유(format·broken·no-usable-face)를 단일·모음 같은 규칙으로 낸다 */
export function inspectFont(fk: FontkitModule, bytes: Uint8Array): { readonly faces: readonly FaceInfo[] } | { readonly refused: FontFileRefusal } {
  if (bytes.length > FONT_FILE_MAX_BYTES) return { refused: "too-large" };
  const dirs = fontDirectories(bytes);
  if (typeof dirs === "string") return { refused: dirs };
  const pre = dirs.find((d) => typeof d === "string");
  if (pre !== undefined && dirs.every((d) => typeof d === "string")) return { refused: pre as FontFileRefusal };
  const fonts = open(fk, healCollection(bytes, dirs));
  if (fonts === null) return { refused: "broken" };
  const results = dirs.map((d, i) => (typeof d === "string" ? d : faceInfo(bytes, i, fonts[i] ?? null, d)));
  const faces = results.filter((r): r is FaceInfo => typeof r !== "string");
  return faces.length > 0 ? { faces } : { refused: results[0] as FontFileRefusal };
}
