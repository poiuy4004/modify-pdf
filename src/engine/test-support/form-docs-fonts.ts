// 시험 전용(5단계 C 과제 1): 양식 시험 문서의 글꼴 자원 — 표준 14 사전·넣은 TrueType·부분 한글 글꼴을 AcroForm /DR 에 등록한다.
import fontkit from "@cantoo/fontkit";
import type { PDFArray, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import { fontBytes } from "./fonts.ts";
import { penSubset } from "./truetype-docs.ts";
import { S, type Parts } from "./fix7-docs.ts";

/** 나눔 펜 부분 글꼴을 /FontFile2 로 단 단순 TrueType 사전(/TT0 용) */
export function embeddedTrueType(p: Parts): PDFRef {
  const { bytes } = penSubset("abc");
  const file = p.ctx.register(p.ctx.stream(bytes, { Length1: bytes.length }));
  const desc = p.ctx.register(p.ctx.obj({
    Type: "FontDescriptor", FontName: "PenTest", Flags: 32, FontBBox: [-100, -300, 1100, 1000], ItalicAngle: 0, Ascent: 800,
    Descent: -200, CapHeight: 700, StemV: 80, FontFile2: file,
  }));
  const widths = new Array(95).fill(500);
  return p.ctx.register(p.ctx.obj({
    Type: "Font", Subtype: "TrueType", BaseFont: "PenTest", FirstChar: 32, LastChar: 126, Widths: widths, Encoding: "WinAnsiEncoding", FontDescriptor: desc,
  }));
}

/** sans-400 을 부분 글꼴로 넣는다(/KR 용). 글자 하나를 써서 부분 집합이 빈 채로 남지 않게 한다 */
export async function koreanFont(p: Parts): Promise<PDFRef> {
  p.doc.registerFontkit(fontkit);
  const font = await p.doc.embedFont(fontBytes("sans-400"), { subset: true });
  font.encodeText("한");
  return font.ref;
}

/** AcroForm /DR 사전(Helv·ZaDb·TT0·KR) */
export function defaultResources(p: Parts, tt0: PDFRef, kr: PDFRef): PDFDict {
  const zadb = p.ctx.register(p.ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ZapfDingbats" }));
  return p.ctx.obj({ Font: { Helv: p.font, ZaDb: zadb, TT0: tt0, KR: kr } });
}

/** /XFA 배열(템플릿 조각 하나) */
export function xfaArray(p: Parts): PDFArray {
  return p.ctx.obj([S("template"), p.ctx.register(p.ctx.stream("<template/>"))]);
}
