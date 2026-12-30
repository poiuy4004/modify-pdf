// 층(선택적 내용 — OCG) 이름 출처 찾기(5단계 B3 과제 7 — 계획 D10 layer): /OCProperties /OCGs 의 층 /Name, 기본 구성 /D 와 /Configs 구성마다
// 그 /Name 과 /Order 안의 문자열 이름표(곳: owner 구성, key "Order", index 는 그 구성 /Order 를 깊이 우선으로 훑은 이름표 차례).
// /Order 에만 나오는 층 사전의 /Name 도 센다(같은 층은 한 번). D10 은 /D /Order 만 적었지만 /Configs 구성의 /Order 도 뷰어가 보이는
// 이름표라 함께 센다. /Order 중첩 배열은 깊이 TREE_MAX_DEPTH 까지, 본 배열은 다시 보지 않는다 — 넘거나 순환이면 limited.
// 범위 밖(검토 M7): 쪽 /Properties 나 OCMD /OCGs 로만 닿고 /OCGs·/Order 에 없는 층의 /Name 은 세지 않는다(D10 "OCG /Name" 을 /OCProperties 목록으로 읽음).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { TREE_MAX_DEPTH } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";

interface LayerWalk { readonly c: PDFContext; readonly t: SourceTally; readonly ocgs: Set<PDFDict> }
/** 구성 하나의 /Order 훑기 상태: 본 배열, 다음 이름표 번호 */
interface OrderWalk { readonly cfg: PDFDict; readonly seen: Set<PDFArray>; label: number }

/** /Order 배열 하나를 배열 차례대로 깊이 우선으로 훑어 이름표를 세고, 만난 층 사전을 w.ocgs 에 모은다(깊이 TREE_MAX_DEPTH 까지 — 재귀 깊이도 묶인다) */
function walkOrder(w: LayerWalk, o: OrderWalk, raw: PDFObject | undefined, depth: number): void {
  const arr = lookupAs(w.c, raw, PDFArray);
  if (arr === undefined) return;
  if (o.seen.has(arr) || depth > TREE_MAX_DEPTH) return w.t.limit();
  o.seen.add(arr);
  for (const item of arr.asArray()) {
    const v = w.c.lookup(item);
    if (v instanceof PDFArray) walkOrder(w, o, item, depth + 1);
    else if (v instanceof PDFDict) w.ocgs.add(v);
    else {
      const text = textOf(w.c, v);
      if (text !== undefined) w.t.add({ source: "layer", owner: o.cfg, key: "Order", index: o.label++ }, text);
    }
  }
}

/** 층 이름에서 말을 찾는다 */
export function scanLayers(c: PDFContext, catalog: PDFDict, index: TermIndex): SourceScan {
  const t = new SourceTally("layer", index);
  const props = lookupAs(c, catalog.get(N("OCProperties")), PDFDict);
  if (props === undefined) return t.result();
  const items = (key: string): PDFObject[] => lookupAs(c, props.get(N(key)), PDFArray)?.asArray() ?? [];
  const w: LayerWalk = { c, t, ocgs: new Set() };
  for (const raw of items("OCGs")) {
    const g = lookupAs(c, raw, PDFDict);
    if (g !== undefined) w.ocgs.add(g);
  }
  const configs = new Set<PDFDict>();
  for (const raw of [props.get(N("D")), ...items("Configs")]) {
    const cfg = lookupAs(c, raw, PDFDict);
    if (cfg === undefined || configs.has(cfg)) continue;
    configs.add(cfg);
    t.add({ source: "layer", owner: cfg, key: "Name" }, textOf(c, cfg.get(N("Name"))));
    walkOrder(w, { cfg, seen: new Set(), label: 0 }, cfg.get(N("Order")), 1);
  }
  for (const g of w.ocgs) t.add({ source: "layer", owner: g, key: "Name" }, textOf(c, g.get(N("Name"))));
  return t.result();
}
