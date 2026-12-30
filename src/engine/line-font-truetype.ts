// 단순 TrueType(/Subtype /TrueType + /FontFile2)의 글리프 번호와 윤곽(4단계 B 과제 12b 수정 1 — 줄의 잉크 상자).
// 설치본 PDF.js 6.5.438 pdf.worker.mjs 의 Font.checkAndRepair 단순 폰트 갈래(33156~33240 — readCmapTable 다음 "properties.hasEncoding &&
// !this.isSymbolicFont && (3,1)" 갈래)와 같은 길일 때만 번호를 낸다. 정확히 따라 할 수 있는 부분 집합만 받고 나머지는 모름:
//  - 받는 폰트: 기술자 /Flags 에 Symbolic(4)이 없다(없는 /Flags 는 0), hasEncoding(/Encoding 이 WinAnsi·MacRoman·MacExpert 이름이거나
//    Differences 항목이 있다 — extractDataStructures 42655~42740), 프로그램 cmap 에 (3,1) 표가 있다(처음 만난 것 — line-font-cmap31.ts).
//    Symbolic 이 없으면 Symbolic·Nonsymbolic 둘 다 + Differences 로 깃발을 지우는 갈래도 닿지 않는다.
//  - 코드 → 글리프 이름: Differences → (baseEncodingName 이 MacRoman·WinAnsi 면) 그 인코딩의 빈칸 아닌 이름 → StandardEncoding.
//    (기본 인코딩 defaultEncoding 이 아니다 — 이 갈래는 이름만 본다. MacExpert 는 표를 쓰지 않는다.) 이름이 없으면 모름.
//  - 이름 → 유니코드: recoverGlyphName(21862) + 글리프 목록(AGL) — 목록에 있으면 그 값, 아니면 getUnicodeForGlyph(21761 — uniXXXX·uXXXX[XX],
//    대문자만, parseInt) 의 값이 목록의 어느 값과 같을 때 그 값. 그 밖(ToUnicode 로 대신하는 갈래)은 모름.
//  - 유니코드 → 번호: (3,1) 표의 처음 대응. 대응이 없으면(그 뒤 post 표의 이름·코드 0 갈래가 정한다) 모름.
//  - 그 번호가 없는 글리프(길이 0)면 PDF.js 는 그 글자를 그리지 않는다(adjustMapping → isInFont false) — fontkit 의 빈 경로("empty")와 같다.
// fontkit 의 cmap 고르기는 (3,10) 을 먼저 골라 다를 수 있어 쓰지 않는다.
import type { PDFContext, PDFDict } from "@cantoo/pdf-lib";
import type { CodeUnit } from "./line-cmap.ts";
import { ENCODINGS, GLYPH_UNICODE } from "./font-tables.ts";
import { get, nameOf, numOf, type FontLoaders } from "./line-font-dict.ts";
import { programOutlines, saneInk, type InkOf } from "./line-font-ink.ts";

/** 단순 폰트의 /Encoding: 이름(/Encoding 이름 또는 /BaseEncoding), Differences(코드, 이름 — 읽은 차례) */
export interface FontEncoding {
  readonly name: string | undefined;
  readonly diff: readonly (readonly [number, string])[];
}

const SYMBOLIC = 4;
const NAMED = new Set(["MacRomanEncoding", "MacExpertEncoding", "WinAnsiEncoding"]);

let aglValues: Set<number> | null = null;

/** PDF.js recoverGlyphName + glyphsUnicodeMap 조회: 이름 → 유니코드. 모르면 null */
export function unicodeOfGlyphName(name: string): number | null {
  if (Object.hasOwn(GLYPH_UNICODE, name)) return GLYPH_UNICODE[name]!;
  if (name[0] !== "u") return null;
  const hex = name.length === 7 && name[1] === "n" && name[2] === "i" ? name.substring(3) : name.length >= 5 && name.length <= 7 ? name.substring(1) : null;
  if (hex === null || hex !== hex.toUpperCase()) return null;
  const u = parseInt(hex, 16);
  if (!(u >= 0)) return null;
  aglValues ??= new Set(Object.values(GLYPH_UNICODE));
  return aglValues.has(u) ? u : null;
}

/** 코드 → PDF.js 가 이 갈래에서 보는 글리프 이름(256칸, 없으면 "") */
export function trueTypeGlyphNames(encoding: FontEncoding): string[] {
  const base = encoding.name === "MacRomanEncoding" || encoding.name === "WinAnsiEncoding" ? ENCODINGS[encoding.name] : null;
  const diff = new Map<number, string>();
  for (const [code, name] of encoding.diff) diff.set(code, name);
  return Array.from({ length: 256 }, (_, code) => diff.get(code) ?? (base !== null && base[code] !== "" ? base[code]! : ENCODINGS.StandardEncoding[code]!));
}

/** 단순 TrueType 의 ink(받는 부분 집합이 아니면 null — 위 표) */
export async function simpleTrueTypeInk(ctx: PDFContext, dict: PDFDict, descriptor: PDFDict | undefined, encoding: FontEncoding | null, loaders: FontLoaders): Promise<InkOf | null> {
  if (encoding === null || nameOf(ctx, dict, "Subtype") !== "TrueType" || descriptor === undefined) return null;
  const flagsObj = get(ctx, descriptor, "Flags");
  const flags = flagsObj === undefined ? 0 : numOf(flagsObj);
  if (flags === undefined || !Number.isInteger(flags) || (flags & SYMBOLIC) !== 0) return null;
  const named = encoding.name !== undefined && NAMED.has(encoding.name);
  if (!named && encoding.diff.length === 0) return null;
  const outlines = await programOutlines(ctx, descriptor, "truetype", loaders);
  if (outlines === null) return null;
  const names = trueTypeGlyphNames(encoding);
  // 코드(0~255) → 글리프 번호 메모(4단계 B 최종 검토 I2) — 이름·유니코드·(3,1) 조회는 폰트마다 코드 하나에 한 번. undefined 는 아직 셈하지 않음
  const gids = new Array<number | null | undefined>(256);
  const gidOf = (code: number): number | null => {
    const name = names[code]!;
    const uni = name === "" ? null : unicodeOfGlyphName(name);
    const o = uni === null ? null : outlines();
    const cmap = o === null || o.kind !== "truetype" ? null : o.cmap31();
    return cmap === null ? null : cmap(uni!);
  };
  return (u: CodeUnit) => {
    if (u.bytes !== 1 || !Number.isInteger(u.code) || u.code < 0 || u.code > 255) return null;
    const gid = gids[u.code] === undefined ? (gids[u.code] = gidOf(u.code)) : gids[u.code]!;
    if (gid === null) return null;
    const o = outlines(); // gid 가 있으면 윤곽을 이미 읽었다(메모된 값)
    return o === null ? null : saneInk(o.box(gid));
  };
}
