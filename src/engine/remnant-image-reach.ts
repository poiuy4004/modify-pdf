// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 6 고침 1) — build-remnant.ts 와 무관. 같은 그림의 다른 그리기(D11)를 내용을 읽지 않고 셀 때의 판정.
//  - targetNames: 자원 /XObject 가운데 대상 그림을 가리키는 이름 수(읽지 못한 쪽 내용의 셈 — R3).
//  - reachesTarget: 자원 그래프(양식·무늬·Type3 글꼴·소프트 마스크 그룹의 /Resources — build-resource-graph.ts nestedResources)를 따라 대상 그림이나
//    대상을 마스크로 쓰는 그림에 닿는가(읽지 못한 폼의 셈 — 검토 M1). 방문 기록으로 고리를 끊고, 사전 수가 FORM_MAX_NODES 를 넘으면 닿는다고 본다(모르면 센다 — GC17).
//  - masksTarget: 그림의 딸린 그림(/SMask·/Mask·/Alternates — image-edit-masks.ts dependentsOf, 깊이 DEPENDENT_DEPTH)에 대상이 있는가(검토 M2 —
//    남은 그림이 지운 그림의 마스크를 쓰면 그 자료가 보인다).
// pdf-lib 설치본(2.11.1): PDFContext.lookup, PDFDict.entries, PDFStream.dict — 저장소에서 이미 쓰는 API.
import { PDFStream, type PDFContext, type PDFDict } from "@cantoo/pdf-lib";
import { nestedResources, RESOURCE_CATEGORIES, subdict } from "./build-resource-graph.ts";
import { FORM_MAX_NODES } from "./build-forms.ts";
import { dependentsOf } from "./image-edit-masks.ts";

/** 자원 resources 의 /XObject 가운데 대상 그림을 가리키는 이름 수 */
export function targetNames(ctx: PDFContext, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>): number {
  let n = 0;
  for (const [, v] of subdict(ctx, resources, "XObject")?.entries() ?? []) {
    const s = ctx.lookup(v);
    if (s instanceof PDFStream && targets.has(s)) n++;
  }
  return n;
}

/** 그림 image 의 딸린 그림 가운데 대상이 있는가(그림이 아니면 거짓) */
export function masksTarget(ctx: PDFContext, image: PDFStream, targets: ReadonlySet<PDFStream>): boolean {
  return dependentsOf(ctx, image).some((d) => targets.has(d.stream));
}

/** 자원 resources 에서 자원 그래프를 따라 대상 그림(또는 대상을 마스크로 쓰는 그림)에 닿는가. 한도를 넘으면 참 */
export function reachesTarget(ctx: PDFContext, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>): boolean {
  const seen = new Set<PDFDict>();
  const queue: PDFDict[] = resources === undefined ? [] : [resources];
  for (let r = queue.pop(); r !== undefined; r = queue.pop()) {
    if (seen.has(r)) continue;
    if (seen.size >= FORM_MAX_NODES) return true;
    seen.add(r);
    for (const cat of RESOURCE_CATEGORIES) {
      for (const [, v] of subdict(ctx, r, cat)?.entries() ?? []) {
        const x = ctx.lookup(v);
        if (cat === "XObject" && x instanceof PDFStream && (targets.has(x) || masksTarget(ctx, x, targets))) return true;
        const next = nestedResources(ctx, cat, x);
        if (next !== undefined) queue.push(next);
      }
    }
  }
  return false;
}
