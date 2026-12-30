// 시험 전용(5단계 C 과제 11, 최종 고침 E9 에서 뗌): 굳히기 시험 두 파일(form-flatten·form-flatten-tree)이 함께 쓰는 결과 읽기 도우미.
import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFRef } from "@cantoo/pdf-lib";

const N = (s: string) => PDFName.of(s);

/** 결과 파일에 남은 위젯 사전 수(서명 칸 제외) */
export async function widgetCount(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  let n = 0;
  for (const [, o] of pdf.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(N("Subtype")) === N("Widget") && o.get(N("FT")) !== N("Sig")) n++;
  }
  return n;
}

/** 쪽 /Annots 의 위젯 수(모든 쪽) */
export async function widgetsOnPages(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  return pdf.getPages().reduce((n, p) => n + (p.node.lookupMaybe(N("Annots"), PDFArray)?.size() ?? 0), 0);
}

/** 바이트를 읽어 고친 뒤 다시 저장한다 */
export async function edited(bytes: Uint8Array, fn: (pdf: PDFDocument) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  fn(pdf);
  return pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

/** 쪽(0부터)의 주석 가운데 /T 또는 /FT 가 맞는 것의 ref */
export function annotRef(pdf: PDFDocument, page: number, match: (d: PDFDict) => boolean): PDFRef {
  const list = pdf.getPage(page).node.lookup(N("Annots"), PDFArray);
  const found = list.asArray().find((r) => match(pdf.context.lookup(r, PDFDict)));
  if (found === undefined) throw new Error("주석이 없습니다");
  return found as PDFRef;
}
