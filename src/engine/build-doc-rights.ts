// 문서 수준의 딸린 것(과제 7 고침 1):
//  - XFA(검토 C1): /AcroForm /XFA 는 쪽과 따로 칸 정의·값·쪽의 고정 글(template·datasets)을 들고 있어, 바탕 쪽을 지워도 지운 쪽의
//    글이 남는다(기준 (나)). 바탕 쪽이 하나라도 빠지는 저장에서는 /XFA 와 카탈로그 /NeedsRendering(동적 XFA 표시)을 뺀다 — 혼합
//    문서는 뷰어가 AcroForm 으로 돌아간다. 화면(PDF.js)은 XFA 없이 그린 모습이라 화면 = 저장이 유지된다. 빠지지 않는 저장·정규화본은
//    그대로 둔다(정규화본 = 고치지 않은 저장 바이트). 뺀 XFA 스트림은 닿지 않게 되어 버리기(build-sweep)가 지운다.
//  - 사용 권한 서명(검토 I5): 카탈로그 /Perms(/UR3·/UR·/DocMDP)는 원본 바이트에 대한 서명이라 다시 쓴 파일에서는 맞지 않는다
//    (깨진 사용 권한은 뷰어에서 오류만 낸다). 다시 쓰는 모든 저장(정규화본 포함 — 같은 길)에서 뺀다.
import type { PDFDocument } from "@cantoo/pdf-lib";
import { PDFDict } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** /AcroForm /XFA 와 /NeedsRendering 을 뺀다. XFA 가 있었으면 참 */
export function dropXfa(pdf: PDFDocument): boolean {
  const form = lookupAs(pdf.context, pdf.catalog.get(N("AcroForm")), PDFDict);
  const had = form?.has(N("XFA")) === true;
  form?.delete(N("XFA"));
  pdf.catalog.delete(N("NeedsRendering"));
  return had;
}

/** 카탈로그 /Perms 를 뺀다. 있었으면 참 */
export function dropUsageRights(pdf: PDFDocument): boolean {
  const had = pdf.catalog.has(N("Perms"));
  pdf.catalog.delete(N("Perms"));
  return had;
}
