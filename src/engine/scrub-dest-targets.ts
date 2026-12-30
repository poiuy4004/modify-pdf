// 목적지 이름 바꾸기의 대상 모으기(5단계 B3 과제 12 — 계획 D15 N7·D19): 지우기 **전** 문서의 dest 곳(과제 7 — 트리 쌍 "Names"+차례,
// 낡은 /Limits "Limits"+차례, 카탈로그 /Dests 열쇠)에서 바꿀 트리 쌍 차례·카탈로그 날 열쇠와, 이름으로 가리키는 자리(scrub-dest-refs.ts)를 모으고,
// 그것으로 바꾸기 계획(scrub-dest-plan.ts — 새 이름·다시 지은 잎·자리마다 새 날 열쇠)까지 세운다. 확인 창 셈과 저장 셈이 같은 계획에서 난다:
// bySource.dest = 모든 dest 곳(낡은 /Limits 곳은 평평한 잎 다시 짓기가 버린다 — 과제 7 판정), destsRenamed = 바꿀 이름 수(트리 쌍 + 카탈로그 열쇠).
// 트리 읽기·가리키는 자리 걷기가 한도에 걸리거나, 가리키는 곳을 다 같은 쪽으로 남길 계획을 세우지 못하면 limited — 아무것도 바꾸지 않고 셈에서 뺀다.
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { treeEntries } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { RemnantPlace } from "./remnant-place.ts";
import { planDestRenames, type DestPlan } from "./scrub-dest-plan.ts";
import { destRefSlots } from "./scrub-dest-refs.ts";
import type { destResolver } from "./scrub-dest-resolve.ts";

export interface DestTargets {
  /** 모든 dest 곳(차례 그대로) */
  readonly places: readonly RemnantPlace[];
  /** 바꾸기 계획(곳이 없거나 limited 면 null) */
  readonly plan: DestPlan | null;
  /** 바꿀 이름 수(트리 쌍 + 카탈로그 열쇠) */
  readonly renames: number;
  readonly limited: boolean;
}

export const NO_DEST_TARGETS: DestTargets = { places: [], plan: null, renames: 0, limited: false };

/** dest 곳들의 대상과 계획. 곳이 없으면 걷지 않는다(NO_DEST_TARGETS). max·resolve 는 시험용(가리키는 자리 걷기의 한도, 이름 풀개) */
export function destTargets(pdf: PDFDocument, places: readonly RemnantPlace[], max?: number, resolve?: typeof destResolver): DestTargets {
  if (places.length === 0) return NO_DEST_TARGETS;
  const c = pdf.context;
  const root = lookupAs(c, lookupAs(c, pdf.catalog.get(N("Names")), PDFDict)?.get(N("Dests")), PDFDict);
  const dests = lookupAs(c, pdf.catalog.get(N("Dests")), PDFDict);
  const inTree = (p: RemnantPlace): boolean => p.index !== undefined && (p.key === "Names" || p.key === "Limits");
  const treeIdx = new Set(places.filter((p) => p.index !== undefined && p.key === "Names" && p.owner === root).map((p) => p.index as number));
  const catalogKeys = new Set(places.filter((p) => !inTree(p) && p.owner === dests).map((p) => p.key));
  const pairs = root === undefined ? null : treeEntries(c, root, "Names");
  const rebuildTree = places.some(inTree);
  const treeLimited = (root !== undefined || rebuildTree) && pairs === null; // 읽지 못한 트리의 열쇠와 새 이름이 겹칠 수 있다
  const known = treeIdx.size + catalogKeys.size + places.filter((p) => p.key === "Limits" && p.index !== undefined).length === places.length;
  const limited = { places, plan: null, renames: 0, limited: true };
  if (treeLimited || !known) return limited;
  const walk = destRefSlots(c, max);
  if (walk.limited) return limited;
  const catalog = (dests?.entries() ?? []).map(([k, v]) => [k.decodeText(), v] as const);
  const plan = planDestRenames(c, { pairs, catalog, treeIdx, catalogKeys, rebuildTree, slots: walk.slots }, resolve);
  return plan === null ? limited : { places, plan, renames: treeIdx.size + catalogKeys.size, limited: false };
}

/** 모은 대상의 셈(한도면 0 — 그 곳은 지우지 않는다) */
export const destCounts = (t: DestTargets): { dest: number; destsRenamed: number } =>
  t.limited ? { dest: 0, destsRenamed: 0 } : { dest: t.places.length, destsRenamed: t.renames };
