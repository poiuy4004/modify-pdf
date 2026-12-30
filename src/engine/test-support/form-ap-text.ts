// 시험 전용(5단계 C 과제 8): PDF.js getTextContent 는 주석 모양 글을 싣지 않으므로, 모양 스트림을 빈 쪽 내용으로 찍어 읽는다.
import { PDFArray, PDFDict, PDFDocument, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { lookupAs } from "../pdf-lookup.ts";
import { N } from "../pdf-name.ts";
import { widgetAt } from "./form-read-out.ts";
import { type Reloaded } from "./form-session-fill.ts";

export interface ApItem { str: string; x: number; width: number; boxWidth: number }

/** 위젯 /AP /N 을 `q /FormAp Do Q` 로 찍은 쪽을 PDF.js 로 읽은 글 조각 */
export async function apItems(r: Reloaded, name: string, widget = 0): Promise<ApItem[]> {
  const pdf = await PDFDocument.load(r.bytes, { updateMetadata: false });
  const ctx = pdf.context;
  const w = widgetAt(pdf, name, widget);
  const ref = lookupAs(ctx, w.get(N("AP")), PDFDict)?.get(N("N"));
  const stream = ctx.lookup(ref);
  if (!(ref instanceof PDFRef) || !(stream instanceof PDFStream)) throw new Error(`/AP /N 스트림이 없습니다: ${name}`);
  const box = lookupAs(ctx, stream.dict.get(N("BBox")), PDFArray)?.asArray().map((x) => (ctx.lookup(x, PDFNumber)).asNumber()) ?? [0, 0, 1, 1];
  const [bw, bh] = [box[2]! - box[0]!, box[3]! - box[1]!] as [number, number];
  // 칸보다 큰 글(여러 줄·목록)도 잘리지 않고 읽히도록 사본의 BBox·쪽 크기를 사방으로 넓힌다(원래 너비는 boxWidth 로 알린다)
  const span = Math.max(bw, bh) * 4;
  const wide = ctx.obj([-span, -span, span, span]);
  stream.dict.set(N("BBox"), wide);
  const page = pdf.addPage([2 * span, 2 * span]);
  page.node.set(N("MediaBox"), wide);
  page.node.set(N("Resources"), ctx.obj({ XObject: { FormAp: ref } }));
  page.node.set(N("Contents"), ctx.register(ctx.stream("q /FormAp Do Q")));
  const task = getDocument({ data: await pdf.save({ useObjectStreams: false }), verbosity: 0 });
  try {
    const doc = await task.promise;
    const content = await (await doc.getPage(doc.numPages)).getTextContent();
    return content.items.flatMap((i) => ("str" in i && i.str !== "" ? [{ str: i.str, x: i.transform[4] as number, width: i.width, boxWidth: bw }] : []));
  } finally { await task.destroy(); }
}

/** 같은 길로 ToUnicode 를 거친 글 */
export async function apText(r: Reloaded, name: string, widget = 0): Promise<string> {
  return (await apItems(r, name, widget)).map((i) => i.str).join("\n");
}
