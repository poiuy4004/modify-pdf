// 5단계 C 과제 17(9.1 C② — 개정 1 I1): 위젯 /AP /N 의 글 읽기. PDF.js getTextContent 는 주석 모양 글을 싣지 않으므로(쪽 글자에 없다), 시험 도우미
// apText(src/engine/test-support/form-ap-text.ts)와 같은 길로 모양 스트림을 빈 쪽 내용으로 찍어 읽는다 — 다만 스트림 여럿을 쪽 여럿으로 한 번에 찍어
// 문서를 한 번만 다시 연다(표본의 칸이 많아도 PDF.js 를 칸마다 띄우지 않게). 같은 바이트를 다시 읽으므로 객체 번호는 부르는 쪽과 같다.
import { PDFArray, PDFDocument, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { lookupAs } from "../../src/engine/pdf-lookup.ts";
import { N } from "../../src/engine/pdf-name.ts";

/** 스트림 하나를 찍은 쪽을 문서 끝에 더한다(BBox 를 사방으로 넓혀 칸보다 큰 글도 잘리지 않게 — apItems 와 같다). 스트림이 아니면 false */
function stampPage(pdf, num, gen) {
  const ctx = pdf.context;
  const ref = PDFRef.of(num, gen);
  const stream = ctx.lookup(ref);
  if (!(stream instanceof PDFStream)) return false;
  const box = lookupAs(ctx, stream.dict.get(N("BBox")), PDFArray)?.asArray().map((x) => ctx.lookup(x, PDFNumber).asNumber()) ?? [0, 0, 1, 1];
  const span = Math.max(box[2] - box[0], box[3] - box[1], 1) * 4;
  const wide = ctx.obj([-span, -span, span, span]);
  stream.dict.set(N("BBox"), wide);
  const page = pdf.addPage([2 * span, 2 * span]);
  page.node.set(N("MediaBox"), wide);
  page.node.set(N("Resources"), ctx.obj({ XObject: { FormAp: ref } }));
  page.node.set(N("Contents"), ctx.register(ctx.stream("q /FormAp Do Q")));
  return true;
}

/**
 * refs = [{ num, gen }](위젯 /AP /N 스트림의 객체 번호) → 같은 차례로 읽은 글(조각을 줄바꿈으로 이음). 스트림이 아니면 null.
 * 원본 쪽은 그대로 두고 더한 쪽만 읽는다
 */
export async function apTexts(bytes, refs) {
  if (refs.length === 0) return [];
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const first = pdf.getPageCount();
  const stamped = refs.map((r) => stampPage(pdf, r.num, r.gen));
  const task = getDocument({ data: await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }), verbosity: 0 });
  try {
    const doc = await task.promise;
    const out = [];
    let page = first;
    for (const ok of stamped) {
      if (!ok) { out.push(null); continue; }
      const p = await doc.getPage(++page);
      const content = await p.getTextContent();
      out.push(content.items.flatMap((i) => ("str" in i && i.str !== "" ? [i.str] : [])).join("\n"));
      p.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}
