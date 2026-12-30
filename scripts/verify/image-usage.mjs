// 5단계 A 과제 12: 검증 쪽의 그림 읽기 — pdf-lib 로 연 문서(object-pdf.mjs openLib)의 쪽 그림 그리기 목록(엔진 listImageDraws 를 Node 에서 직접 —
// object-session.mjs 가 엔진 모듈을 import 하는 관례)과, 문서 전체의 그림 객체별 실제 그리기 수(고르기의 "그 그리기뿐"·"다른 곳에서도" 기대).
// 셈은 엔진 판정(sharedElsewhere)과 따로 한다: 쪽 수준 그리기 수 + 어느 폼 XObject 의 자원 /XObject 에라도 들어 있으면 폼 안에서 그릴 수 있다고 보고
// Infinity(그 그리기뿐이 아님 — 안전 쪽. 폼이 실제로 그리는지는 보지 않는다).
import { PDFDict, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { pageResources } from "../../src/engine/build-resource-graph.ts";
import { listImageDraws } from "../../src/engine/image-draws.ts";
import { readPageContent } from "../../src/engine/page-content.ts";

/** 쪽 i(0부터)의 그림 그리기 목록. 읽지 못하면(자원·내용·문법) { error }, 상한 초과면 { error: "too-many" } */
export function drawsOf(doc, i) {
  try {
    const ctx = doc.context;
    const leaf = doc.getPage(i).node;
    const content = readPageContent(ctx, leaf);
    if (content === null) return { error: "내용을 읽지 못함" };
    const draws = listImageDraws(ctx, content.bytes, pageResources(ctx, leaf));
    return draws === "too-many" ? { error: "too-many" } : { draws };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const refKey = (r) => `${r.objectNumber} ${r.generationNumber}`;

/** 폼 XObject 들의 자원 /XObject 에 든 참조("N G") */
function formRefs(doc) {
  const ctx = doc.context;
  const out = new Set();
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream) || obj.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Form")) continue;
    const res = ctx.lookup(obj.dict.get(PDFName.of("Resources")));
    const xo = res instanceof PDFDict ? ctx.lookup(res.get(PDFName.of("XObject"))) : undefined;
    if (!(xo instanceof PDFDict)) continue;
    for (const v of xo.values()) if (v instanceof PDFRef) out.add(refKey(v));
  }
  return out;
}

/** 그림 객체 참조 → 문서 전체 실제 그리기 수(쪽 수준 셈 + 폼 자원에 있으면 Infinity). 읽지 못한 쪽이 있으면 unread 에 센다 */
export function imageUsage(doc) {
  const usage = new Map();
  let unread = 0;
  for (let i = 0; i < doc.getPageCount(); i++) {
    const r = drawsOf(doc, i);
    if (r.error) { unread++; continue; }
    for (const d of r.draws) if (d.ref !== null) usage.set(d.ref, (usage.get(d.ref) ?? 0) + 1);
  }
  for (const ref of formRefs(doc)) usage.set(ref, Infinity);
  return { usage, unread };
}
