// 책갈피 항목을 모두 훑기(과제 7 고침 1 — 동작 정리 build-actions-base.ts·정수 목적지 고정 build-int-dests.ts 가 쓴다).
// 정리(build-outline.ts)와 같은 한도. 넘거나 순환이면 그때까지 본 항목만 준다(고치는 쪽이 놓칠 뿐, 정리 단계는 한도에서 /Outlines 를 뺀다).
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { OUTLINE_MAX_DEPTH, OUTLINE_MAX_ITEMS } from "./build-outline.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/**
 * 책갈피 항목 사전들(깊이 우선, 한도 안에서 — 넘거나 순환이면 거기까지).
 * onLimit 은 한도(항목 수·깊이)나 순환(본 항목을 다시 만남)으로 건너뛴 항목이 있을 때 불린다(남은 곳 찾기가 limited 로 센다 — 5단계 B3 과제 7)
 */
export function outlineEntries(c: PDFContext, catalog: PDFDict, onLimit?: () => void): PDFDict[] {
  const out: PDFDict[] = [];
  const seen = new Set<PDFDict>();
  const root = lookupAs(c, catalog.get(N("Outlines")), PDFDict);
  const stack: [PDFObject | undefined, number][] = [[root?.get(N("First")), 1]];
  while (stack.length > 0) {
    const [raw, depth] = stack.pop() as [PDFObject | undefined, number];
    const item = lookupAs(c, raw, PDFDict);
    if (item === undefined) continue;
    if (seen.size >= OUTLINE_MAX_ITEMS) {
      onLimit?.();
      break;
    }
    if (seen.has(item) || depth > OUTLINE_MAX_DEPTH) {
      onLimit?.();
      continue;
    }
    seen.add(item);
    out.push(item);
    stack.push([item.get(N("Next")), depth], [item.get(N("First")), depth + 1]);
  }
  return out;
}
