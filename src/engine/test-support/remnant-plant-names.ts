// 엔진 시험 전용(5단계 B3 과제 7): plantDoc 의 책갈피(2단)·이름 있는 목적지(두 단 이름 트리 + 카탈로그 /Dests)·쪽 레이블 /P·
// 선택적 내용 층(OCG /Name, /D /Order 이름표, /Configs 의 /Name) 심기. 제품 코드가 import 하지 않는다.
import type { PDFDict, PDFRef } from "@cantoo/pdf-lib";
import { PDFName } from "@cantoo/pdf-lib";
import { NEUTRAL, nameOf, type Planter, type Plants } from "./remnant-plant.ts";

/** 책갈피 두 단: 1단 항목 "plain" 아래 2단 항목에 글 */
function plantOutline(p: Planter, catalog: PDFDict, text: string): void {
  const { c } = p;
  const root = c.register(c.obj({ Type: "Outlines" }));
  const top = c.register(c.obj({ Title: p.s(NEUTRAL), Parent: root }));
  const kid = c.register(c.obj({ Title: p.s(text), Parent: top, Dest: [p.page, "Fit"] }));
  setAll(p, top, { First: kid, Last: kid, Count: 1 });
  setAll(p, root, { First: top, Last: top, Count: 2 });
  catalog.set(PDFName.of("Outlines"), root);
}

/** 이름 있는 목적지: /Names /Dests 두 단 나무(뿌리 → 잎) 또는 카탈로그 /Dests 열쇠에 글 */
function plantDest(p: Planter, catalog: PDFDict, text: string): void {
  const { c } = p;
  const dest = c.obj([p.page, "Fit"]);
  const inTree = (p.at.dest ?? "tree") === "tree";
  const pairs = [p.s("aaa"), dest, ...(inTree ? [p.s(text), dest] : [])];
  const leaf = c.register(c.obj({ Names: pairs, Limits: [p.s("aaa"), inTree ? p.s(text) : p.s("aaa")] }));
  catalog.set(PDFName.of("Names"), c.obj({ Dests: c.register(c.obj({ Kids: [leaf] })) }));
  const dests = c.obj({ other: dest });
  if (!inTree) dests.set(nameOf(text), dest);
  catalog.set(PDFName.of("Dests"), dests);
}

/** 쪽 레이블 숫자 트리의 /P */
function plantLabel(p: Planter, catalog: PDFDict, text: string): void {
  catalog.set(PDFName.of("PageLabels"), p.c.obj({ Nums: [0, p.c.obj({ S: "D", P: p.s(text) })] }));
}

/** 층 하나: 글은 OCG /Name, /D /Order 의 이름표, /Configs 구성의 /Name 가운데 한 곳 */
function plantLayer(p: Planter, catalog: PDFDict, text: string): void {
  const { c } = p;
  const at = p.at.layer ?? "Name";
  const pick = (k: typeof at): ReturnType<Planter["s"]> => p.s(at === k ? text : NEUTRAL);
  const ocg = c.register(c.obj({ Type: "OCG", Name: pick("Name") }));
  const d = c.obj({ Name: p.s(NEUTRAL), Order: [c.obj([pick("Order"), ocg])], OFF: [] });
  const config = c.obj({ Name: pick("Config"), Order: [ocg] });
  catalog.set(PDFName.of("OCProperties"), c.obj({ OCGs: [ocg], D: d, Configs: [config] }));
}

function setAll(p: Planter, ref: PDFRef, entries: Readonly<Record<string, PDFRef | number>>): void {
  const d = p.c.lookup(ref) as PDFDict;
  for (const [k, v] of Object.entries(entries)) d.set(PDFName.of(k), typeof v === "number" ? p.c.obj(v) : v);
}

/** plants 가운데 outline·dest·label·layer 를 카탈로그에 심는다 */
export function plantNames(p: Planter, catalog: PDFDict, plants: Plants): void {
  if (plants.outline !== undefined) plantOutline(p, catalog, plants.outline);
  if (plants.dest !== undefined) plantDest(p, catalog, plants.dest);
  if (plants.label !== undefined) plantLabel(p, catalog, plants.label);
  if (plants.layer !== undefined) plantLayer(p, catalog, plants.layer);
}
