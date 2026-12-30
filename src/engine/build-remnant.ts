// 마지막 그물(과제 7, 기준 (나) "지운 쪽의 내용이 딸린 것을 거쳐서도 결과에 없다"): 지운 바탕 쪽의 내용 스트림과 그 쪽 주석의 모양
// 스트림을 껍데기로 만들기 전에 모아 두고, 버리기 뒤에도 닿으면 저장 실패(unsafe-remnant). 딸린 것 정리(책갈피·링크·양식·주석 짝·구조)
// 와 자원 정리가 모르는 길(알 수 없는 키·확장 사전 등)로 남는 것을 막는다.
// 남는 쪽이 같은 스트림을 정당하게 쓰는 경우(내용 스트림을 나눠 씀, 남는 주석이 같은 모양을 씀, 양식 XObject 로 그림)는 통과:
// 닿은 것이 있을 때만 남는 쪽(잎)에서 그리는 길(notDrawingPath)로 닿는 것을 구해, 거기서 닿지 않는 것만 실패로 본다.
import { PDFArray, PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFName, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { appearanceStreams } from "./build-resource-graph.ts";
import { isPageObject, reachableFrom, unsafeResult } from "./build-sweep.ts";
import type { Reach } from "./build-sweep.ts";
import { pruneTree } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 지운 쪽(잎)의 내용 스트림과 주석 모양 스트림. 껍데기로 만들기 전에 부른다 */
export function removedStreams(ctx: PDFContext, removed: readonly PDFRef[]): Set<PDFStream> {
  const out = new Set<PDFStream>();
  for (const ref of removed) {
    const leaf = lookupAs(ctx, ref, PDFDict);
    if (leaf === undefined || !isPageObject(leaf)) continue;
    const contents = ctx.lookup(leaf.get(N("Contents")));
    const list: PDFObject[] = contents instanceof PDFArray ? contents.asArray() : contents === undefined ? [] : [contents];
    for (const x of list) {
      const s = ctx.lookup(x);
      if (s instanceof PDFStream) out.add(s);
    }
    for (const s of appearanceStreams(ctx, leaf)) out.add(s);
  }
  return out;
}

const PAGE_KEYS = new Set(["Contents", "Resources", "Annots"]);

/**
 * 남는 쪽이 "그리는" 길만 따라간다: 쪽은 /Contents·/Resources·/Annots, 주석은 /AP·/MK(아이콘). 자원 안(양식·무늬·글꼴 등)은 모두 따라간다.
 * 주석 사전: 스트림이 아닌 사전으로 /Rect 와 /Subtype 이 있는 것(양식 XObject 는 /BBox 라 해당하지 않는다)
 */
function notDrawingPath(d: PDFDict, k: PDFName): boolean {
  if (isPageObject(d as PDFObject)) return !PAGE_KEYS.has(k.decodeText()); // 타입 가드가 d 를 좁히지 않게
  if (d.has(N("Rect")) && d.has(N("Subtype"))) return k !== N("AP") && k !== N("MK"); // /MK /I·/RI·/IX: 버튼 아이콘(뷰어가 모양을 만들 때 그린다)
  return false;
}

/** 버리기 뒤: 모아 둔 스트림이 남는 쪽의 정당한 쓰임 말고 다른 길로 닿으면 unsafe-remnant */
export function assertRemovedStreamsGone(pdf: PDFDocument, reach: Reach, streams: ReadonlySet<PDFStream>, kept: readonly PDFRef[]): void {
  const hits = [...streams].filter((s) => reach.objects.has(s));
  if (hits.length === 0) return;
  const ctx = pdf.context;
  const leaves = kept.map((r) => ctx.lookup(r));
  const keptSet = new Set<PDFObject | undefined>(leaves);
  const fromKept = reachableFrom(ctx, leaves, { stopAt: (o) => isPageObject(o) && !keptSet.has(o), skipKey: notDrawingPath });
  if (hits.some((s) => !fromKept.objects.has(s))) throw unsafeResult("지운 쪽의 내용·주석 모양이 다른 길로 아직 닿음");
}

/**
 * 버리기 전: 카탈로그 /Names /AP(이름 붙은 모양 — 도장 목록 등)에서 지운 쪽의 모양 스트림(streams)을 가리키는 이름을 뺀다. 남는 쪽
 * 주석이 같은 스트림을 모양으로 쓰면 둔다. 그러지 않으면 지운 쪽 도장의 모양이 이 트리로 남는다(검토 Minor 3 — 마지막 그물의 거짓
 * 실패이자 기준 (나)). 트리가 다 비면 /AP 를 뺀다. 트리가 한도를 넘으면 손대지 않는다(마지막 그물이 판정한다). 뺀 이름 수
 */
export function pruneNamedAppearances(pdf: PDFDocument, streams: ReadonlySet<PDFStream>, kept: readonly PDFRef[]): number {
  const ctx = pdf.context;
  const names = lookupAs(ctx, pdf.catalog.get(N("Names")), PDFDict);
  const root = names?.get(N("AP"));
  if (names === undefined || root === undefined || streams.size === 0) return 0;
  const used = new Set<PDFStream>();
  for (const ref of kept) {
    const leaf = lookupAs(ctx, ref, PDFDict);
    if (leaf !== undefined) for (const s of appearanceStreams(ctx, leaf)) used.add(s);
  }
  const gone = (v: PDFObject): boolean => {
    const s = ctx.lookup(v);
    return s instanceof PDFStream && streams.has(s) && !used.has(s);
  };
  const r = pruneTree(ctx, root, "Names", (_, value) => !gone(value));
  if (r === null) return 0;
  if (r.empty) names.delete(N("AP"));
  return r.removed;
}
