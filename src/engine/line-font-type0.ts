// 합성 폰트(Type0): 인코딩 CMap(이름 → 미리 정의된 CMap, 스트림 → 내장 CMap + /UseCMap)으로 코드 → CID, /W·/DW 로 폭,
// ToUnicode(없으면 Adobe CJK 문자 모음의 UCS2 CMap)로 글자.
// PDF.js(6.5.438 buildToUnicode)와 같이 ToUnicode 가 있으면 글자는 ToUnicode 만 본다(코드마다 UCS2 로 메우지 않는다).
// ToUnicode 도 UCS2 도 없으면 글자를 모른다(PDF.js 는 코드를 그대로 글자로 보지만 그것은 짐작이다).
// CID 0(.notdef)과 CID 가 없는 코드는 빈 상자가 찍히므로 글자가 아니고 codesFor 후보도 아니다.
import { PDFArray, PDFDict, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { cmapFromTable, type CMap, type CodeUnit } from "./line-cmap.ts";
import { parseCMapText } from "./line-cmap-text.ts";
import { NO_CID_WIDTHS, readCidWidths, type CidWidths } from "./line-cid-widths.ts";
import { unitBytes } from "./line-cmap-table.ts";
import type { LineFont } from "./line-font.ts";
import type { ToUnicode } from "./line-tounicode.ts";
import { brokenFont, dictAt, get, hasFontProgram, nameOf, nameText, numOf, oncePerChar, stringOf, streamBytes, stripTag, uniqueUnits, type FontLoaders, type ToUnicodeState } from "./line-font-dict.ts";
import { cidToGidMap, programOutlines, type0Ink, type InkOf } from "./line-font-ink.ts";

const UCS2_ORDERINGS = ["GB1", "CNS1", "Japan1", "Korea1"];

/** /Encoding 스트림의 CMap. /UseCMap(이름 또는 스트림 — 한 단계만), 없으면 글 안의 usecmap 이름을 잇는다 */
async function embeddedCMap(ctx: PDFContext, s: PDFStream, loaders: FontLoaders, depth: number): Promise<CMap | null> {
  const bytes = streamBytes(s, loaders.work.bytes);
  if (bytes === null) return null;
  const useObj = ctx.lookup(s.dict.get(PDFName.of("UseCMap")));
  // 항목은 넣는 대로 예산에서 빠진다 — 받을 CMap 이 없어 아래에서 실패해도 쓴 만큼은 남는다
  const table = parseCMapText(bytes, loaders.work.entries);
  let use: CMap | null = null;
  if (useObj instanceof PDFName) use = await loaders.cmap(nameText(useObj) ?? "");
  else if (useObj instanceof PDFStream) use = depth < 1 ? await embeddedCMap(ctx, useObj, loaders, depth + 1) : null;
  else if (table.useName !== null) use = await loaders.cmap(table.useName);
  const wantsUse = useObj instanceof PDFName || useObj instanceof PDFStream || table.useName !== null;
  // 받을 CMap 을 읽지 못하면 이 CMap 도 읽지 못한 것이다(받는 항목이 빠진 채로 읽으면 틀린다)
  if (wantsUse && use === null) return null;
  return cmapFromTable(table, use);
}

async function encodingCMap(ctx: PDFContext, dict: PDFDict, loaders: FontLoaders): Promise<CMap | null> {
  const enc = get(ctx, dict, "Encoding");
  try {
    if (enc instanceof PDFName) return await loaders.cmap(nameText(enc) ?? "");
    if (enc instanceof PDFStream) return await loaders.memo("cmap", enc, () => embeddedCMap(ctx, enc, loaders, 0).catch(() => null));
  } catch {
    return null;
  }
  return null;
}

interface Parts { cmap: CMap; widths: CidWidths | null; dw: number | null; tu: ToUnicodeState; ucs2: ToUnicode | null; ink: InkOf | null }

function type0Font(id: string, baseName: string, embedded: boolean, vertical: boolean, p: Parts): LineFont {
  const { cmap, widths, dw, tu, ucs2, ink } = p;
  const cidOf = (u: CodeUnit): number | null => cmap.cid(u.code, u.bytes);
  const drawable = (u: CodeUnit): boolean => {
    const back = cmap.split(unitBytes(u));
    const cid = cidOf(u);
    return back !== null && back.length === 1 && back[0]!.bytes === u.bytes && cid !== null && cid !== 0;
  };
  const text = (u: CodeUnit): string | null => {
    const cid = cidOf(u);
    if (cid === null || cid === 0 || tu.kind === "bad") return null;
    return tu.kind === "ok" ? tu.tu.text(u.code, u.bytes) : (ucs2?.text(cid, 2) ?? null);
  };
  return {
    id, kind: "type0", baseName, embedded, vertical, trouble: null, emScale: 1, widthless: widths === null,
    split: (data) => cmap.split(data),
    text,
    width(u) {
      const cid = cidOf(u);
      if (cid === null || widths === null) return null;
      return widths.get(cid) ?? dw;
    },
    // /W 에 없으면 /DW(스펙 7.1-0 이 폭 표로 센다) — width 와 같은 값
    tableWidth(u) {
      const cid = cidOf(u);
      if (cid === null || widths === null) return null;
      return widths.get(cid) ?? dw;
    },
    // ucs2 는 문자 모음이 Adobe CJK 넷일 때만 있다(Identity 등은 CID 가 뜻하는 글자를 모른다)
    drawnText(u) {
      const cid = cidOf(u);
      return cid === null || cid === 0 || !drawable(u) ? null : (ucs2?.text(cid, 2) ?? null);
    },
    // 어느 갈래의 후보든 text 로 다시 읽어 그 글자일 때만 낸다(ToUnicode 가 있으면 text 는 ToUnicode 만 보므로 UCS2 후보는 대개 빠진다)
    codesFor: oncePerChar((char) => {
      if (tu.kind === "bad") return [];
      const ok = (u: CodeUnit): boolean => drawable(u) && text(u) === char;
      if (tu.kind === "ok") {
        const fromTu = uniqueUnits(tu.tu.codesOf(char).filter(ok));
        if (fromTu.length > 0) return fromTu;
      }
      const cids = (ucs2?.codesOf(char) ?? []).filter((u) => u.bytes === 2).map((u) => u.code);
      return uniqueUnits(cids.flatMap((cid) => cmap.codesOf(cid)).filter(ok));
    }),
    isSpace: (u) => u.bytes === 1 && u.code === 32,
    ...(ink === null ? {} : { ink }),
  };
}

/**
 * 글리프 윤곽(4단계 B 과제 12b): CIDFontType2 는 /FontFile2, CIDFontType0 은 /FontFile3 /CIDFontType0C 만 읽는다(line-font-ink.ts 의 표).
 * 세로쓰기는 원점이 다른 자리(세로 전진의 vx·vy)라 읽지 않는다
 */
async function inkOf(ctx: PDFContext, dict: PDFDict, kid: PDFDict, cmap: CMap, vertical: boolean, loaders: FontLoaders): Promise<InkOf | null> {
  const sub = nameOf(ctx, kid, "Subtype");
  if (vertical || (sub !== "CIDFontType2" && sub !== "CIDFontType0")) return null;
  const outlines = await programOutlines(ctx, dictAt(ctx, kid, "FontDescriptor"), sub === "CIDFontType2" ? "truetype" : "CIDFontType0C", loaders);
  if (outlines === null) return null;
  const enc = get(ctx, dict, "Encoding");
  const identity = enc instanceof PDFName && nameText(enc) === "Identity-H";
  return type0Ink(outlines, (u) => cmap.cid(u.code, u.bytes), cidToGidMap(ctx, kid, loaders), identity);
}

/** 인코딩 CMap 을 읽지 못한 합성 폰트 */
const unavailable = (id: string, baseName: string, embedded: boolean): LineFont => ({
  ...brokenFont(id), kind: "type0", baseName, embedded, trouble: "cmap-unavailable",
});

export async function readType0Font(ctx: PDFContext, dict: PDFDict, id: string, tu: ToUnicodeState, loaders: FontLoaders): Promise<LineFont> {
  const kids = get(ctx, dict, "DescendantFonts");
  const kid = kids instanceof PDFArray && kids.size() > 0 ? ctx.lookup(kids.get(0)) : undefined;
  if (!(kid instanceof PDFDict)) return brokenFont(id);
  const baseName = stripTag(nameOf(ctx, dict, "BaseFont") ?? "");
  const embedded = hasFontProgram(ctx, dictAt(ctx, kid, "FontDescriptor"));
  const cmap = await encodingCMap(ctx, dict, loaders);
  if (cmap === null) return unavailable(id, baseName, embedded);
  const enc = get(ctx, dict, "Encoding");
  const vertical = cmap.vertical || (enc instanceof PDFStream && numOf(enc.dict.lookup(PDFName.of("WMode"))) === 1);
  const w = get(ctx, kid, "W");
  const widths = w === undefined ? NO_CID_WIDTHS : w instanceof PDFArray ? loaders.memo("w", w, () => {
    loaders.work.cells += w.size(); // 바깥 원소 수(일의 양을 보는 계수기)
    return readCidWidths(ctx, w);
  }) : null;
  // /DW 가 없으면 1000(규격 9.7.4.3). 있는데 수가 아니면 기본 폭의 근거가 없다(null — /W 에 없는 CID 의 폭은 모름)
  const dwRaw = get(ctx, kid, "DW");
  const dw = dwRaw === undefined ? 1000 : (numOf(dwRaw) ?? null);
  const csi = dictAt(ctx, kid, "CIDSystemInfo");
  const ordering = stringOf(get(ctx, csi, "Ordering"));
  const cjk = stringOf(get(ctx, csi, "Registry")) === "Adobe" && ordering !== undefined && UCS2_ORDERINGS.includes(ordering);
  const ucs2 = cjk ? await loaders.toUnicode(`Adobe-${ordering}-UCS2`) : null;
  const ink = await inkOf(ctx, dict, kid, cmap, vertical, loaders);
  return type0Font(id, baseName, embedded, vertical, { cmap, widths, dw, tu, ucs2, ink });
}
