// 시험용: 쪽마다 (글꼴, 글, 렌더 모드) 조각들로 내용을 짠 문서. 글꼴은 보유 글꼴을 부분 글꼴로 내장한다(pdf-lib — Type0 Identity-H).
// 엔진의 조각 폭 표(line-font-sample.test.ts)와 판정의 PDF.js 글자표(judge/pdf-glyph-table.test.ts)가 같은 문서를 쓴다.
import * as fontkit from "@cantoo/fontkit";
import { PDFDocument, PDFName, type PDFFont } from "@cantoo/pdf-lib";
import type { FontKey } from "../../core/objects.ts";
import { fontBytes } from "./fonts.ts";

export type Piece = readonly [FontKey, string, number?];

export async function embeddedDoc(pages: readonly (readonly Piece[])[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fonts = new Map<FontKey, PDFFont>();
  for (const key of new Set(pages.flat().map((p) => p[0]))) fonts.set(key, await pdf.embedFont(fontBytes(key), { subset: true }));
  for (const pieces of pages) {
    const page = pdf.addPage([612, 792]);
    const ops = pieces.map(([key, text, mode], i) => {
      const f = fonts.get(key)!;
      const name = page.node.newFontDictionary(f.name, f.ref).asString();
      return `BT ${name} 20 Tf ${mode ?? 0} Tr 50 ${700 - 30 * i} Td ${f.encodeText(text).toString()} Tj ET`;
    });
    page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.stream(ops.join("\n"))));
  }
  return pdf.save({ useObjectStreams: false });
}
