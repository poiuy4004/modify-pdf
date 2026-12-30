// 목적지 이름 바꾸기의 계획(5단계 B3 과제 12 고침 1 — 계획 D19·조정자 판정 2·8): 지우기 **전**에, 문서를 고치지 않고 다음을 다 정한다.
//  - 새 이름: 기존 열쇠(트리·카탈로그)와 **모든 가리키는 자리의 이름**(풀리지 않는 것 포함 — 죽은 링크가 새 항목으로 살아나지 않게)을
//    날 바이트로도 푼 글로도 피한다(판정 8).
//  - 다시 지은 트리(바이트순 평평한 잎)와 카탈로그 열쇠로 가리키는 자리를 다시 풀어, 바꾸기 전에 풀리던 항목(값)과 견준다(판정 2). 다시 짓기의 정렬이
//    2차 표(푼 글)의 승자를 바꿀 수 있어서다. 달라진 자리는 바꾸기 전 항목을 1차 정확 일치로 가리키게 다시 적고(exactRaw), 그래도 같지 않으면
//    계획 전체가 null — 부르는 쪽이 limited 로 두고 아무것도 바꾸지 않는다. 바꾸기 전에 풀리지 않던 자리는 바꾼 뒤에도 풀리지 않아야 한다.
// 계획은 확인 창의 셈(collectTargets)과 저장(renameDests)이 같은 것을 쓴다 — 셈 = 저장.
import { PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { nameKey } from "./build-dest-names.ts";
import { decodeRawText } from "./pdf-text-string.ts";
import type { DestRefSlot } from "./scrub-dest-refs.ts";
import { destResolver, type DestEntry, type Resolve } from "./scrub-dest-resolve.ts";

/** 계획의 재료(scrub-dest-targets.ts 가 모은다) */
export interface DestPlanInput {
  readonly pairs: readonly [PDFObject, PDFObject][] | null;
  readonly catalog: readonly (readonly [string, PDFObject])[];
  readonly treeIdx: ReadonlySet<number>;
  readonly catalogKeys: ReadonlySet<string>;
  readonly rebuildTree: boolean;
  readonly slots: readonly DestRefSlot[];
}
/** 계획: 새 잎의 [열쇠, 값](다시 짓지 않으면 null), 카탈로그 날 열쇠 → 새 이름, 가리키는 자리마다 새 날 열쇠 */
export interface DestPlan {
  readonly leaf: readonly [PDFObject, PDFObject][] | null;
  readonly catalogNames: ReadonlyMap<string, string>;
  readonly writes: readonly { readonly slot: DestRefSlot; readonly raw: string }[];
}

/** 겹치지 않는 새 이름 n 개(dest-1 부터, 날 열쇠·푼 글 어느 쪽에 있어도 건너뜀) */
export function newDestNames(taken: ReadonlySet<string>, takenDecoded: ReadonlySet<string>, n: number): string[] {
  const out: string[] = [];
  for (let k = 1; out.length < n; k++) {
    const name = `dest-${k}`;
    if (!taken.has(name) && !takenDecoded.has(name)) out.push(name);
  }
  return out;
}

/** 푼 글이 날 열쇠 k 와 같은 날 열쇠 — 1차 정확 일치로 k 항목에 닿는다(BOM 없는 PDFDoc 글이면 그대로, 아니면 UTF-16BE 로 글자마다 감싼다) */
export function exactRaw(k: string): string {
  if (decodeRawText(k) === k) return k;
  let s = "\xFE\xFF";
  for (const ch of k) s += `\x00${ch}`; // 날 열쇠의 글자는 모두 0xFF 이하
  return s;
}

/**
 * 자리 하나의 새 날 열쇠: 바꾸기 전 항목(before)이 바꾼 뒤에도 같은 값으로 풀리게. first = 우선 쓸 날 열쇠(바꾼 이름 또는 그대로),
 * keyOf = 그 항목의 바꾼 뒤 날 열쇠. 같게 만들 수 없으면 null
 */
export function settleSlot(first: string, before: ReturnType<Resolve>, after: Resolve, keyOf: (e: DestEntry) => string): string | null {
  if (after(first)?.value === before?.value) return first;
  if (before === undefined) return null;
  const exact = exactRaw(keyOf(before.entry));
  return after(exact)?.value === before.value ? exact : null;
}

/** 항목의 바꾸기 전 날 열쇠 */
function oldKey(c: PDFContext, p: DestPlanInput, e: DestEntry): string {
  if (e.startsWith("c:")) return e.slice(2);
  const key = p.pairs?.[Number(e.slice(2))]?.[0];
  return (key === undefined ? undefined : nameKey(c.lookup(key) as PDFObject)) ?? "";
}

/** 바꿀 항목마다 새 이름(트리 쌍 차례 → 카탈로그 열쇠 차례) */
function planNames(c: PDFContext, p: DestPlanInput): Map<DestEntry, string> {
  const raws = [...(p.pairs ?? []).flatMap(([k]) => nameKey(c.lookup(k) as PDFObject) ?? []), ...p.catalog.map(([k]) => k), ...p.slots.map((s) => s.raw)];
  const entries: DestEntry[] = [...[...p.treeIdx].sort((a, b) => a - b).map((i): DestEntry => `t:${i}`), ...[...p.catalogKeys].map((k): DestEntry => `c:${k}`)];
  const names = newDestNames(new Set(raws), new Set(raws.map(decodeRawText)), entries.length);
  return new Map(entries.map((e, i) => [e, names[i]!]));
}

/** 바꾼 뒤의 트리 쌍(다시 지으면 바이트순 — 같은 열쇠는 원래 차례)과 항목마다 바꾼 뒤 날 열쇠 */
function newTree(c: PDFContext, p: DestPlanInput, renamed: ReadonlyMap<DestEntry, string>): { pairs: [PDFObject, PDFObject][] | null; keys: Map<DestEntry, string> } {
  const keys = new Map<DestEntry, string>();
  if (p.pairs === null) return { pairs: null, keys };
  const rows = p.pairs.map(([k, v], i): [PDFObject, PDFObject, string] => {
    const name = renamed.get(`t:${i}`);
    const raw = name ?? nameKey(c.lookup(k) as PDFObject) ?? "￿";
    keys.set(`t:${i}`, raw);
    return [name === undefined ? k : PDFString.of(name), v, raw];
  });
  if (p.rebuildTree) rows.sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  return { pairs: rows.map(([k, v]) => [k, v]), keys };
}

/**
 * 계획을 세운다. 가리키는 곳을 다 같게 만들 수 없으면 null(아무것도 바꾸지 않는다 — 자리 하나라도 null 이면 계획 전체를 버린다).
 * 정상 문서로는 닿지 않는 방어 갈래다 — resolve 는 시험이 끼워 이 갈래를 끝까지 지나게 본다(미뤄 둔 T12 m8)
 */
export function planDestRenames(c: PDFContext, p: DestPlanInput, resolve: typeof destResolver = destResolver): DestPlan | null {
  const renamed = planNames(c, p);
  const tree = newTree(c, p, renamed);
  const catalogNames = new Map([...p.catalogKeys].map((k) => [k, renamed.get(`c:${k}`)!]));
  const keyOf = (e: DestEntry): string => (e.startsWith("t:") ? tree.keys.get(e)! : catalogNames.get(e.slice(2)) ?? e.slice(2));
  const before = resolve(c, p.pairs, p.catalog);
  const after = resolve(c, tree.pairs, p.catalog.map(([k, v]) => [catalogNames.get(k) ?? k, v]));
  const byRaw = new Map<string, string>(); // 풀리지 않던 자리: 날 열쇠가 바꾼 항목과 같으면 그 새 이름(트리 먼저 — 뒤에 적어 이긴다)
  for (const [e, name] of [...renamed].reverse()) byRaw.set(oldKey(c, p, e), name);
  const writes: { slot: DestRefSlot; raw: string }[] = [];
  for (const slot of p.slots) {
    const b = before(slot.raw);
    const first = b === undefined ? byRaw.get(slot.raw) ?? slot.raw : renamed.get(b.entry) ?? slot.raw;
    const raw = settleSlot(first, b, after, keyOf);
    if (raw === null) return null;
    if (raw !== slot.raw) writes.push({ slot, raw });
  }
  return { leaf: p.rebuildTree ? tree.pairs : null, catalogNames, writes };
}
