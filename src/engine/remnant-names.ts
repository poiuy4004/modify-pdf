// 책갈피·이름 있는 목적지·쪽 레이블·층 이름 출처 찾기(5단계 B3 과제 7 — 계획 D10):
//  - outline: 책갈피 항목의 /Title(outlineEntries — 정리와 같은 한도. 한도·순환으로 건너뛰거나 걸린 항목에 지우기 걷기가 닿지 못하면 limited)
//  - dest: /Names /Dests 이름 트리의 열쇠(쌍 번호를 index 로 — 곳의 owner 는 트리 뿌리) + 카탈로그 /Dests 사전의 열쇠(이름 — owner 는 그 사전,
//    key 는 #xx 를 푼 날 열쇠 — build-dest-names.ts 의 destsRaw 와 같은 꼴), 그리고 이름 트리 노드 /Limits 의 문자열(낡은 /Limits 에만 남은 이름 — 고침 1 M2)
//  - label: /PageLabels 숫자 트리 값의 /P
//  - layer: remnant-layers.ts
// 이름·숫자 트리는 build-trees.ts 의 treeEntries(깊이 TREE_MAX_DEPTH·노드 TREE_MAX_NODES — 넘거나 순환이면 null → limited).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { outlineEntries } from "./build-outline-walk.ts";
import { outlineReach } from "./build-outline.ts";
import { TREE_MAX_NODES, treeEntries, type TreeKind } from "./build-trees.ts";
import { nameKey } from "./build-dest-names.ts";
import { decodePdfText } from "./pdf-text-string.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { scanLayers } from "./remnant-layers.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";

/** 트리의 쌍들. 트리가 없으면 빈 목록, 한도·순환이면 limit 을 부르고 빈 목록 */
function pairsOf(c: PDFContext, root: PDFObject | undefined, kind: TreeKind, t: SourceTally): [PDFObject, PDFObject][] {
  if (lookupAs(c, root, PDFDict) === undefined) return [];
  const entries = treeEntries(c, root, kind);
  if (entries === null) t.limit();
  return entries ?? [];
}

/**
 * 이름 트리의 노드마다 /Limits 문자열 가운데 살아 있는 열쇠(live — 날 열쇠)와 같지 않은 것만 센다(곳: 그 노드, key "Limits", index 0·1).
 * 살아 있는 열쇠와 같은 /Limits 는 그 열쇠의 곳이 이미 세고(한 이름을 두 곳으로 보이지 않게), D19 의 잎 다시 짓기가 함께 버린다.
 * treeEntries 가 받아들인 트리에만 부른다(본 노드 거름·노드 한도는 그대로 둔다)
 */
function scanLimits(c: PDFContext, root: PDFDict, live: ReadonlySet<string>, t: SourceTally): void {
  const seen = new Set<PDFDict>();
  const stack: PDFDict[] = [root];
  while (stack.length > 0 && seen.size < TREE_MAX_NODES) {
    const node = stack.pop() as PDFDict;
    if (seen.has(node)) continue;
    seen.add(node);
    lookupAs(c, node.get(N("Limits")), PDFArray)?.asArray().forEach((v, i) => {
      const raw = nameKey(c.lookup(v) as PDFObject);
      if (raw !== undefined && !live.has(raw)) t.add({ source: t.source, owner: node, key: "Limits", index: i }, textOf(c, v));
    });
    for (const k of lookupAs(c, node.get(N("Kids")), PDFArray)?.asArray() ?? []) {
      const kid = lookupAs(c, k, PDFDict);
      if (kid !== undefined) stack.push(kid);
    }
  }
}

function scanOutline(c: PDFContext, catalog: PDFDict, index: TermIndex): SourceScan {
  const t = new SourceTally("outline", index);
  for (const item of outlineEntries(c, catalog, () => t.limit())) t.add({ source: "outline", owner: item, key: "Title" }, textOf(c, item.get(N("Title"))));
  // 걸린 항목 가운데 지우기 걷기(outlineReach)가 닿지 못하는 것이 있으면 limited — 지우기의 limited 와 같은 판정(B3 과제 11 고침 3 M-b)
  const places = t.result().places;
  if (places.length > 0) {
    const reach = outlineReach(c, catalog);
    if (places.some((p) => reach?.has(p.owner) !== true)) t.limit();
  }
  return t.result();
}

function scanDests(c: PDFContext, catalog: PDFDict, index: TermIndex): SourceScan {
  const t = new SourceTally("dest", index);
  const root = lookupAs(c, catalog.get(N("Names")), PDFDict)?.get(N("Dests"));
  const rootDict = lookupAs(c, root, PDFDict);
  const pairs = pairsOf(c, root, "Names", t);
  pairs.forEach(([key], i) => t.add({ source: "dest", owner: rootDict as PDFDict, key: "Names", index: i }, textOf(c, key)));
  if (rootDict !== undefined && !t.result().limited) scanLimits(c, rootDict, new Set(pairs.map(([k]) => nameKey(c.lookup(k) as PDFObject) ?? "")), t);
  const dests = lookupAs(c, catalog.get(N("Dests")), PDFDict);
  for (const [k] of dests?.entries() ?? []) t.add({ source: "dest", owner: dests as PDFDict, key: k.decodeText() }, decodePdfText(k));
  return t.result();
}

function scanLabels(c: PDFContext, catalog: PDFDict, index: TermIndex): SourceScan {
  const t = new SourceTally("label", index);
  for (const [, value] of pairsOf(c, catalog.get(N("PageLabels")), "Nums", t)) {
    const label = lookupAs(c, value, PDFDict);
    if (label !== undefined) t.add({ source: "label", owner: label, key: "P" }, textOf(c, label.get(N("P"))));
  }
  return t.result();
}

/** 책갈피·목적지·레이블·층 이름에서 말을 찾는다 */
export function scanNames(pdf: PDFDocument, index: TermIndex): Record<"outline" | "dest" | "label" | "layer", SourceScan> {
  const c = pdf.context;
  const catalog = pdf.catalog;
  return { outline: scanOutline(c, catalog, index), dest: scanDests(c, catalog, index), label: scanLabels(c, catalog, index), layer: scanLayers(c, catalog, index) };
}
