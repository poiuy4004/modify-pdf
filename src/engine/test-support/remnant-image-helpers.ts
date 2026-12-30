// 엔진 시험 전용(5단계 B3 과제 6 · 최종 고침 T6 m3): 같은 그림의 다른 그리기 시험 두 파일이 같이 쓰는 도우미. 제품 코드가 import 하지 않는다.
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import { buildSynthetic, type SyntheticSpec } from "./synthetic-pdf.ts";

export function near(a: readonly number[], b: readonly number[]): void {
  assert.equal(a.length, b.length);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= 0.01, `${a} ≠ ${b}`));
}

/** 원본 문서 쪽 i 의 /XObject 이름이 가리키는 스트림 */
export function streamOf(doc: PDFDocument, i: number, name: string): PDFStream {
  const xo = doc.getPage(i).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  return doc.context.lookup(xo.get(PDFName.of(name)), PDFStream);
}

export async function synthetic(spec: SyntheticSpec) {
  const doc = await buildSynthetic(spec);
  return { doc, leaf: (i: number) => doc.getPage(i).node };
}

