// 링크(스펙 5.2): 결과에 든 쪽의 /Annots 에서 /Subtype /Link 이고 대상(/Dest 또는 /A /GoTo 의 /D)이 결과에 없는 쪽인 주석만 뺀다
// (쪽 내용은 건드리지 않는다). 풀리지 않는 이름·URI·GoToR·Launch·Named 등은 그대로 둔다.
// 끼워 넣은 쪽의 링크는 복사 전에 원본 사본에서 정리했다(build-link-remap.ts — source-remap). 여기 와서도 끼워 넣은 쪽의 링크가 이름을
// 가리키면(바탕의 같은 이름으로 엉뚱하게 풀린다) 뺀다.
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { gotoDest, pointsToRemoved } from "./build-context.ts";
import { nameKey } from "./build-dest-names.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

/** 링크 주석인가(/Subtype 이 간접 이름이어도 풀어서 — 과제 6 재검토 M-B) */
export const isLink = (a: PDFDict | undefined): a is PDFDict => hasName(a, "Subtype", "Link");

/** 쪽(leaf)의 /Annots 를 keep 이 참인 것만으로 다시 적는다(새 배열 — 다른 쪽과 나눠 쓴 배열을 바꾸지 않는다). 뺀 수 */
export function filterAnnots(ctx: PDFContext, leaf: PDFDict, keep: (annot: PDFDict | undefined, raw: PDFObject) => boolean): number {
  const list = lookupAs(ctx, leaf.get(N("Annots")), PDFArray);
  if (list === undefined) return 0;
  const items = list.asArray();
  const kept = items.filter((raw) => keep(lookupAs(ctx, raw, PDFDict), raw));
  if (kept.length === items.length) return 0;
  if (kept.length === 0) leaf.delete(N("Annots"));
  else leaf.set(N("Annots"), ctx.obj(kept));
  return items.length - kept.length;
}

/** 결과 쪽들의 링크 가운데 지운 쪽을 가리키는 것을 뺀다. 지운 링크 수 */
export function pruneLinks(ctx: BuildCtx): number {
  const c = ctx.pdf.context;
  let removed = 0;
  for (const ref of ctx.rebuilt.kept) {
    const leaf = lookupAs(c, ref, PDFDict);
    if (leaf === undefined) continue;
    const inserted = ctx.isInserted(ref);
    removed += filterAnnots(c, leaf, (annot) => {
      if (!isLink(annot)) return true;
      const dest = gotoDest(ctx, annot);
      if (inserted && dest !== undefined && nameKey(c.lookup(dest) as PDFObject) !== undefined) return false;
      return !pointsToRemoved(ctx, dest);
    });
  }
  return removed;
}
