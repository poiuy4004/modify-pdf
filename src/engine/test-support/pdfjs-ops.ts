// 시험 전용(4단계 B 과제 12a 에서 line-format-apply.test.ts 의 것을 옮김 — 서식 시험 두 파일이 쓴다): 설치본 PDF.js 의 연산자 목록으로 본 찍기 명령마다의
// 채움 색·획 상태(화면 = 저장의 대조).
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocument } from "@cantoo/pdf-lib";

/** 설치본 PDF.js 가 첫 쪽의 찍기 명령(showText)마다 쓰는 채움 색(16진) — 화면 = 저장의 대조 */
export async function pdfjsFills(doc: PDFDocument): Promise<(string | null)[]> {
  const task = getDocument({ data: await doc.save({ useObjectStreams: false }), verbosity: 0 });
  const pdf = await task.promise;
  try {
    const ops = await (await pdf.getPage(1)).getOperatorList();
    const out: (string | null)[] = [];
    let fill: string | null = null;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] === OPS.setFillRGBColor) fill = ops.argsArray[i][0] as string;
      if (ops.fnArray[i] === OPS.showText) out.push(fill);
    }
    return out;
  } finally {
    await task.destroy();
  }
}

/** 설치본 PDF.js 가 첫 쪽의 찍기 명령마다 쓰는 [렌더 모드, 선 굵기, 획 색] — 굵게의 화면 = 저장 대조 */
export async function pdfjsStrokes(doc: PDFDocument): Promise<[number, number, string][]> {
  const task = getDocument({ data: await doc.save({ useObjectStreams: false }), verbosity: 0 });
  const pdf = await task.promise;
  try {
    const ops = await (await pdf.getPage(1)).getOperatorList();
    const out: [number, number, string][] = [];
    let mode = 0, width = 1, stroke = "#000000";
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], args = ops.argsArray[i];
      if (fn === OPS.setTextRenderingMode) mode = args[0] as number;
      if (fn === OPS.setLineWidth) width = args[0] as number;
      if (fn === OPS.setStrokeRGBColor) stroke = args[0] as string;
      if (fn === OPS.showText) out.push([mode, width, stroke]);
    }
    return out;
  } finally {
    await task.destroy();
  }
}
