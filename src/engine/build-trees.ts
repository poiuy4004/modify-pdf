// 이름 트리·숫자 트리(ISO 32000-1 7.9.6·7.9.7) 훑기와 항목 빼기. 이름 있는 목적지(/Names /Dests), 구조 정보의 /ParentTree·/IDTree 가 쓴다.
// 한도: 깊이 32·노드 100,000(과제 7 brief 1번 — 넘으면 훑지 않은 것으로 null). 반복문, 방문 집합으로 순환을 끊는다.
// pdf-lib 설치본(2.11.1) 확인: PDFArray.asArray·PDFDict.get/set/delete, PDFContext.lookup·obj.
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export const TREE_MAX_DEPTH = 32;
export const TREE_MAX_NODES = 100_000;

export type TreeKind = "Names" | "Nums";

interface Node {
  readonly dict: PDFDict;
  /** 부모의 /Kids 에 적혀 있던 값(간접 참조) */
  readonly raw: PDFObject;
  readonly kids: Node[];
}

/** 트리의 노드 모양(잎·중간). 한도를 넘거나 순환이면 null */
function readTree(ctx: PDFContext, root: PDFObject | undefined): Node | null {
  const top = lookupAs(ctx, root, PDFDict);
  if (top === undefined) return null;
  const seen = new Set<PDFDict>([top]);
  const rootNode: Node = { dict: top, raw: top, kids: [] };
  const stack: [Node, number][] = [[rootNode, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [Node, number];
    for (const k of lookupAs(ctx, node.dict.get(N("Kids")), PDFArray)?.asArray() ?? []) {
      const kid = lookupAs(ctx, k, PDFDict);
      if (kid === undefined) continue;
      if (seen.has(kid) || depth + 1 > TREE_MAX_DEPTH || seen.size >= TREE_MAX_NODES) return null;
      seen.add(kid);
      const child: Node = { dict: kid, raw: k, kids: [] };
      node.kids.push(child);
      stack.push([child, depth + 1]);
    }
  }
  return rootNode;
}

/** 트리의 모든 [열쇠, 값] 쌍(잎 차례). 한도를 넘으면 null */
export function treeEntries(ctx: PDFContext, root: PDFObject | undefined, kind: TreeKind): [PDFObject, PDFObject][] | null {
  const tree = readTree(ctx, root);
  if (tree === null) return null;
  const out: [PDFObject, PDFObject][] = [];
  const visit = (node: Node): void => {
    const pairs = lookupAs(ctx, node.dict.get(N(kind)), PDFArray)?.asArray() ?? [];
    for (let i = 0; i + 1 < pairs.length; i += 2) out.push([pairs[i] as PDFObject, pairs[i + 1] as PDFObject]);
    node.kids.forEach(visit);
  };
  visit(tree);
  return out;
}

/** 노드를 정리한 뒤 남은 첫·끝 열쇠(남은 쌍이 없으면 둘 다 undefined) */
interface Span {
  first: PDFObject | undefined;
  last: PDFObject | undefined;
}

/**
 * 잎의 쌍을 걸러 다시 적고 /Limits 를 고치며 빈 노드를 없앤다. 비었는가는 /Limits 가 아니라 실제로 남은 쌍으로 판단한다(검토 Minor 2 —
 * /Limits 가 없는 비규격 트리에서 남은 이름까지 통째로 지우지 않게). 뺀 쌍 수는 counter 에 더한다
 */
function pruneNode(ctx: PDFContext, node: Node, kind: TreeKind, keep: (key: PDFObject, value: PDFObject) => boolean, counter: { removed: number }): Span {
  const own = lookupAs(ctx, node.dict.get(N(kind)), PDFArray);
  const span: Span = { first: undefined, last: undefined };
  if (own !== undefined) {
    const pairs = own.asArray();
    const kept: PDFObject[] = [];
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      if (keep(pairs[i] as PDFObject, pairs[i + 1] as PDFObject)) kept.push(pairs[i] as PDFObject, pairs[i + 1] as PDFObject);
      else counter.removed++;
    }
    if (kept.length !== pairs.length) node.dict.set(N(kind), ctx.obj(kept));
    span.first = kept[0];
    span.last = kept[kept.length - 2];
  }
  const live: Node[] = [];
  for (const kid of node.kids) {
    const k = pruneNode(ctx, kid, kind, keep, counter);
    if (k.first === undefined) continue;
    live.push(kid);
    span.first ??= k.first;
    span.last = k.last;
  }
  if (node.kids.length > 0 && live.length !== node.kids.length) node.dict.set(N("Kids"), ctx.obj(live.map((k) => k.raw)));
  if (span.first !== undefined && node.dict.has(N("Limits"))) node.dict.set(N("Limits"), ctx.obj([span.first, span.last as PDFObject]));
  return span;
}

/**
 * keep 이 거짓인 쌍을 뺀다. 뺀 쌍 수와 트리가 다 비었는가. 한도를 넘거나 순환이면 null(아무것도 바꾸지 않는다).
 * /Limits 는 노드 아래에 실제로 남은 첫·끝 열쇠로 다시 적는다(원래 /Limits 가 있던 노드만 — 뿌리에는 /Limits 가 없다).
 */
export function pruneTree(ctx: PDFContext, root: PDFObject | undefined, kind: TreeKind, keep: (key: PDFObject, value: PDFObject) => boolean): { removed: number; empty: boolean } | null {
  const tree = readTree(ctx, root);
  if (tree === null) return null;
  const counter = { removed: 0 };
  const empty = pruneNode(ctx, tree, kind, keep, counter).first === undefined;
  return { removed: counter.removed, empty };
}
