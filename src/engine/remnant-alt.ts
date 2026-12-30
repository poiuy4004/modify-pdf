// 구조 대체 글 출처 찾기(5단계 B3 과제 8 — 계획 D10 alt): 카탈로그 /StructTreeRoot 아래 구조 요소의 /Alt·/ActualText·/E(ALT_KEYS — 곳: 그 요소, 그 열쇠).
// 요소는 뿌리 /K 로 닿는 것, /ParentTree 값(요소 또는 요소 배열)·/IDTree 값(고침 1 M1)으로 닿는 것을 합친다(build-structure-parents.ts 와 같은
// 까닭 — /K 와 어긋난 파일).
// 반복문으로 훑고 본 요소는 다시 보지 않는다(고리·나눠 쓰는 요소). 깊이 STRUCT_MAX_DEPTH·요소 수 STRUCT_MAX_NODES 를 넘거나 /ParentTree·/IDTree 를
// 다 읽지 못하면 limited(GC17·GC18). MCR·OBJR 사전과 수(MCID)는 요소가 아니라 건너뛴다.
import { PDFArray, PDFDict, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { STRUCT_MAX_DEPTH, STRUCT_MAX_NODES } from "./build-structure-walk.ts";
import { treeEntries } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import { ALT_KEYS } from "./redact-marked.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";

/** 값(요소 하나 또는 요소 배열)을 [항목, 깊이] 로 펼친다 */
function itemsOf(c: PDFContext, v: PDFObject | undefined, depth: number): [PDFObject, number][] {
  if (v === undefined) return [];
  const arr = lookupAs(c, v, PDFArray);
  return (arr === undefined ? [v] : arr.asArray()).map((x) => [x, depth]);
}

/** /ParentTree(숫자 트리)·/IDTree(이름 트리) 값들의 요소(깊이 1). 트리를 다 읽지 못하면 limit */
function treeSeeds(c: PDFContext, root: PDFDict, key: "ParentTree" | "IDTree", t: SourceTally): [PDFObject, number][] {
  const tree = root.get(N(key));
  if (tree === undefined) return [];
  const entries = treeEntries(c, tree, key === "ParentTree" ? "Nums" : "Names");
  if (entries === null) {
    t.limit();
    return [];
  }
  return entries.flatMap(([, v]) => itemsOf(c, v, 1));
}

const isElement = (c: PDFContext, v: PDFObject): v is PDFDict =>
  v instanceof PDFDict && !hasName(v, "Type", "MCR") && !hasName(v, "Type", "OBJR") && !(c.lookup(v.get(N("Type"))) === N("StructTreeRoot"));

/** 구조 요소의 대체 글에서 말을 찾는다 */
export function scanStructAlt(pdf: PDFDocument, index: TermIndex): SourceScan {
  const c = pdf.context;
  const t = new SourceTally("alt", index);
  const root = lookupAs(c, pdf.catalog.get(N("StructTreeRoot")), PDFDict);
  if (root === undefined) return t.result();
  const stack: [PDFObject, number][] = [...treeSeeds(c, root, "ParentTree", t), ...treeSeeds(c, root, "IDTree", t), ...itemsOf(c, root.get(N("K")), 1)];
  const seen = new Set<PDFDict>();
  while (stack.length > 0) {
    const [raw, depth] = stack.pop() as [PDFObject, number];
    const elem = c.lookup(raw);
    if (elem instanceof PDFNumber || elem === undefined || !isElement(c, elem) || seen.has(elem)) continue;
    if (depth > STRUCT_MAX_DEPTH || seen.size >= STRUCT_MAX_NODES) {
      t.limit();
      continue;
    }
    seen.add(elem);
    for (const key of ALT_KEYS) t.add({ source: "alt", owner: elem, key }, textOf(c, elem.get(N(key))));
    stack.push(...itemsOf(c, elem.get(N("K")), depth + 1));
  }
  return t.result();
}
