// [찾은 것 지우기]의 레이어 갈래(5단계 B3 과제 11 — 계획 D18 layer): 층을 빼면 보이기가 바뀌므로 빼지 않고 걸린 이름만 바꾼다.
//  - OCG /Name → "레이어 n"(n = /OCProperties /OCGs 의 차례 + 1. 목록에 없는 층은 목록 뒤로 이어 센다)
//  - 구성(/D·/Configs)의 /Name → "레이어 구성 n"(n = [/D, …/Configs] 차례 + 1)
//  - 구성 /Order 의 문자열 이름표 → "레이어 묶음 n"(n = 훑기와 같은 깊이 우선 차례의 이름표 번호 + 1 — remnant-layers.ts 와 같은 차례·한도·본 배열 거름)
// 보이기(/ON·/OFF·/Order 의 층 참조)는 그대로다. 바꾼 이름 문자열 수를 돌려준다. 새 문자열은 평문 ctx 객체라 다시 잠그기가 암호화한다(B2-16 ④).
import { PDFArray, PDFDict, PDFHexString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { TREE_MAX_DEPTH } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { RemnantPlace } from "./remnant-place.ts";
import { textOf } from "./remnant-place.ts";

/** 구성 /Order 를 훑기와 같은 차례로 걸으며 번호가 wanted 에 든 이름표를 바꾼다. 바꾼 수 */
function renameOrder(c: PDFContext, order: PDFObject | undefined, wanted: ReadonlySet<number>): number {
  const seen = new Set<PDFArray>();
  let label = 0, renamed = 0;
  const walk = (raw: PDFObject | undefined, depth: number): void => {
    const arr = lookupAs(c, raw, PDFArray);
    if (arr === undefined || seen.has(arr) || depth > TREE_MAX_DEPTH) return;
    seen.add(arr);
    arr.asArray().forEach((item, i) => {
      const v = c.lookup(item);
      if (v instanceof PDFArray) return walk(item, depth + 1);
      if (v instanceof PDFDict || textOf(c, v) === undefined) return;
      if (wanted.has(label)) (arr.set(i, PDFHexString.fromText(`레이어 묶음 ${label + 1}`)), renamed++);
      label++;
    });
  };
  walk(order, 1);
  return renamed;
}

/** 걸린 층 이름·구성 이름·/Order 이름표를 바꾼다. 바꾼 문자열 수 */
export function renameLayers(c: PDFContext, catalog: PDFDict, places: readonly RemnantPlace[]): number {
  const props = lookupAs(c, catalog.get(N("OCProperties")), PDFDict);
  if (props === undefined || places.length === 0) return 0;
  const list = (key: string): PDFDict[] => (lookupAs(c, props.get(N(key)), PDFArray)?.asArray() ?? []).flatMap((r) => lookupAs(c, r, PDFDict) ?? []);
  const ocgs = list("OCGs");
  const configs = [lookupAs(c, props.get(N("D")), PDFDict), ...list("Configs")].filter((d): d is PDFDict => d !== undefined);
  let extra = ocgs.length, renamed = 0;
  // 차례 번호는 표로 한 번에(최종 고침 I3 — 곳마다 includes·indexOf 로 훑으면 제곱). 같은 사전이 두 번 나오면 첫 자리(indexOf 와 같다)
  const at = (list: readonly PDFDict[]): Map<PDFDict, number> => list.reduce((m, d, i) => (m.has(d) ? m : m.set(d, i)), new Map<PDFDict, number>());
  const ocgAt = at(ocgs), configAt = at(configs);
  const orders = new Map<PDFDict, Set<number>>();
  for (const p of places) {
    const cfg = configAt.get(p.owner);
    if (p.key === "Order") orders.set(p.owner, (orders.get(p.owner) ?? new Set()).add(p.index ?? -1));
    else if (cfg !== undefined) (p.owner.set(N("Name"), PDFHexString.fromText(`레이어 구성 ${cfg + 1}`)), renamed++);
    else {
      const n = ocgAt.get(p.owner) ?? -1;
      p.owner.set(N("Name"), PDFHexString.fromText(`레이어 ${n >= 0 ? n + 1 : ++extra}`));
      renamed++;
    }
  }
  for (const [cfg, wanted] of orders) renamed += renameOrder(c, cfg.get(N("Order")), wanted);
  return renamed;
}
