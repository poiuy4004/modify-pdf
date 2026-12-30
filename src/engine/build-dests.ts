// 이름 있는 목적지·/OpenAction(스펙 5.2 "지운 쪽을 가리키는 것은 지운다"): 카탈로그 /Dests 사전과 /Names /Dests 이름 트리에서 대상이
// 결과에 없는 쪽인 이름을 지운다(이름 트리는 잎의 /Names·/Limits 를 고치고 빈 노드를 없애며, 다 비면 /Names 의 /Dests 를 뺀다).
// /OpenAction 이 결과에 없는 쪽을 가리키면 뺀다. 책갈피·링크가 이름을 다 푼 뒤에 돈다(build-dependents.ts 의 차례).
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { pointsToRemoved } from "./build-context.ts";
import { pruneTree } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

/** /OpenAction 의 쪽 이동 대상(배열 목적지 또는 /S /GoTo 동작의 /D) */
function openActionDest(ctx: BuildCtx): PDFObject | undefined {
  const raw = ctx.pdf.catalog.get(N("OpenAction"));
  const v = ctx.pdf.context.lookup(raw);
  if (v instanceof PDFDict) return hasName(v, "S", "GoTo") ? v.get(N("D")) : undefined;
  return raw;
}

/** 지운 쪽을 가리키는 이름을 지운다(/OpenAction 도). 지운 이름 수 */
export function pruneNamedDests(ctx: BuildCtx): number {
  const c = ctx.pdf.context;
  const catalog = ctx.pdf.catalog;
  ctx.names.snapshot(); // 뒤의 동작 정리가 지우기 전 이름 표로 판정하게(엔진 재검토 r5 Minor 5 — 앞서 이름을 푼 링크가 없어도)
  if (pointsToRemoved(ctx, openActionDest(ctx))) catalog.delete(N("OpenAction"));
  let removed = 0;
  const dests = lookupAs(c, catalog.get(N("Dests")), PDFDict);
  if (dests !== undefined) {
    for (const [key, value] of dests.entries()) {
      if (!pointsToRemoved(ctx, value)) continue;
      dests.delete(key);
      removed++;
    }
    if (removed > 0 && dests.keys().length === 0) catalog.delete(N("Dests"));
  }
  const names = lookupAs(c, catalog.get(N("Names")), PDFDict);
  const root = names?.get(N("Dests"));
  if (names !== undefined && root !== undefined) {
    const r = pruneTree(c, root, "Names", (_, value) => !pointsToRemoved(ctx, value));
    if (r !== null) {
      removed += r.removed;
      if (r.empty) names.delete(N("Dests"));
    }
  }
  return removed;
}
