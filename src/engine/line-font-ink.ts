// 코드 → 글리프 윤곽 경계(4단계 B 과제 12b — LineFont.ink). 폰트 프로그램을 고르고(어느 꼴을 읽는지는 아래 표), 처음 물을 때 풀어 fontkit 으로
// 읽는다(line-font-program.ts). 코드 → 글리프 번호는 PDF.js(6.5.438 pdf.worker.mjs)가 정하는 길과 같을 때만 쓰고, 다르거나 모르면 null.
//
// | 폰트 꼴                                   | 코드 → 글리프 번호                                         | 근거(PDF.js)                          |
// |-------------------------------------------|------------------------------------------------------------|---------------------------------------|
// | Type0 + CIDFontType2 + /FontFile2         | 인코딩 CMap 의 CID → /CIDToGIDMap(스트림, 없거나 이름이면 CID) | TrueType 합성: cMap.forEach + cidToGidMap |
// | Type0 + CIDFontType0 + /FontFile3 CIDFontType0C, /Identity-H | CID → charset(CID 폰트) 또는 CID 그대로     | CFFFont.getGlyphMapping(composite)    |
// | Type1 + /FontFile3 Type1C                 | 인코딩(+Differences)의 글리프 이름 → charset 의 처음 번호    | type1FontGlyphMapping 의 indexOf      |
// | Type3                                     | 글리프 절차의 d1 상자(없으면 FontBBox) — line-font-type3.ts | setCharWidthAndBounds 가 그 상자로 자른다 |
// | TrueType + /FontFile2(기호 아님·hasEncoding·(3,1) 표) | 코드 → 이름 → AGL → 처음 (3,1) 표 — line-font-truetype.ts(수정 1) | checkAndRepair 의 (3,1) 갈래 |
// | 그 밖(Symbolic·(3,1) 없는 TrueType, Type1 FontFile, OpenType, 내장 안 됨) | 모름                        | cmap·post 갈래를 정확히 따를 수 없다 |
//
// 값은 신뢰하지 않는다: NaN·무한·INK_MAX_EM 을 넘는 경계는 모름(saneInk).
import { PDFDict, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { CodeUnit } from "./line-cmap.ts";
import { get, nameText, streamBytes, type FontLoaders } from "./line-font-dict.ts";
import { FONT_GLYPH_WORK_LIMIT, FONT_PROGRAM_LIMIT, INK_MAX_EM } from "./line-font-limits.ts";
import { FontWork } from "./line-font-gate.ts";
import { readOutlines, type Outlines, type ProgramKind } from "./line-font-program.ts";

/** 글리프 윤곽 경계 [x0, y0, x1, y1] — 글자 원점 기준, 1/1000 글자 공간 */
export type InkBox = readonly [number, number, number, number];
export type InkAnswer = InkBox | "empty" | null;
export type InkOf = (unit: CodeUnit) => InkAnswer;

/** 병적인 경계(NaN·무한·뒤집힘·원점에서 INK_MAX_EM 넘음)는 모름 */
export function saneInk(b: InkAnswer): InkAnswer {
  if (b === null || b === "empty") return b;
  const lim = INK_MAX_EM * 1000;
  return b.every((v) => Number.isFinite(v) && Math.abs(v) <= lim) && b[0] <= b[2] && b[1] <= b[3] ? b : null;
}

/** 기술자에서 읽을 프로그램: /FontFile2 → TrueType, /FontFile3 의 /Subtype 이 want 면 CFF. 그 밖은 null */
function programStream(ctx: PDFContext, descriptor: PDFDict | undefined, want: "truetype" | "CIDFontType0C" | "Type1C"): { s: PDFStream; kind: ProgramKind } | null {
  if (want === "truetype") {
    const s = get(ctx, descriptor, "FontFile2");
    return s instanceof PDFStream ? { s, kind: "truetype" } : null;
  }
  const s = get(ctx, descriptor, "FontFile3");
  if (!(s instanceof PDFStream) || nameText(ctx.lookup(s.dict.get(PDFName.of("Subtype")))) !== want) return null;
  return { s, kind: "cff" };
}

/**
 * 기술자의 프로그램 윤곽을 처음 물을 때 읽는 함수. 프로그램이 없거나 fontkit 을 받지 못하면 null. 같은 스트림은 읽는 쪽 안에서 한 번만 푼다
 * (폰트 프로그램 예산 work.programs — 넘으면 모름)
 */
export async function programOutlines(ctx: PDFContext, descriptor: PDFDict | undefined, want: "truetype" | "CIDFontType0C" | "Type1C", loaders: FontLoaders): Promise<(() => Outlines | null) | null> {
  const p = programStream(ctx, descriptor, want);
  if (p === null) return null;
  const fk = await loaders.fontkit();
  if (fk === null) return null;
  let done: Outlines | null | undefined;
  return () => {
    done ??= loaders.memo("outlines", p.s, () => {
      const bytes = streamBytes(p.s, loaders.work.programs, FONT_PROGRAM_LIMIT);
      // 프로그램마다 일 예산 하나(그 프로그램의 글리프들이 나눠 쓴다)와 문서 예산(work.glyphs — 모든 프로그램이 나눠 쓴다)
      return bytes === null ? null : readOutlines(fk, p.kind, bytes, loaders.work, new FontWork(FONT_GLYPH_WORK_LIMIT, loaders.work.glyphs));
    });
    return done;
  };
}

/** /CIDToGIDMap: 스트림이면 2바이트 큰 끝 표(CID → 글리프 번호), 이름·없음·그 밖은 null(= CID 그대로 — PDF.js 는 스트림만 읽는다). 풀지 못하면 "bad" */
export function cidToGidMap(ctx: PDFContext, kid: PDFDict, loaders: FontLoaders): Uint8Array | null | "bad" {
  const m = get(ctx, kid, "CIDToGIDMap");
  if (!(m instanceof PDFStream)) return null;
  return loaders.memo("cidtogid", m, () => streamBytes(m, loaders.work.bytes) ?? "bad");
}

/**
 * 합성 폰트의 ink. TrueType 은 CID → (CIDToGIDMap) → 번호, CFF 는 인코딩이 /Identity-H 일 때만(PDF.js 는 CFF 의 CID → 번호를 CMap 의
 * charCodeOf 로 거꾸로 셈해, 코드 = CID 가 아니면 같은 길로 셈할 수 없다) CID → (charset) → 번호
 */
export function type0Ink(outlines: () => Outlines | null, cidOf: (u: CodeUnit) => number | null, map: Uint8Array | null | "bad", identity: boolean): InkOf {
  return (u) => {
    const o = outlines();
    const cid = cidOf(u);
    if (o === null || cid === null || map === "bad") return null;
    let gid: number | null;
    if (o.kind === "truetype") {
      if (map === null) gid = cid;
      else gid = 2 * cid + 1 < map.length ? (map[2 * cid]! << 8) | map[2 * cid + 1]! : null;
    } else {
      if (!identity || map !== null) return null;
      gid = o.cid ? o.gidOfCid(cid) : cid;
    }
    return gid === null ? null : saneInk(o.box(gid));
  };
}

/** 이름으로 짠 CFF(Type1C) 단순 폰트의 ink: 코드의 글리프 이름(모르면 "") → charset 의 처음 번호 */
export function type1cInk(outlines: () => Outlines | null, names: readonly string[]): InkOf {
  return (u) => {
    if (u.bytes !== 1 || !Number.isInteger(u.code) || u.code < 0 || u.code > 255) return null;
    const name = names[u.code] ?? "";
    const o = name === "" ? null : outlines();
    if (o === null || o.kind !== "cff" || o.cid) return null;
    const gid = o.gidOfName(name);
    return gid === null ? null : saneInk(o.box(gid));
  };
}
