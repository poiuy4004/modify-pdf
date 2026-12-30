// 동작(action) 정리(과제 7 고침 1, 검토 I2): 동작 사슬(/A 또는 /AA 의 값 → /Next — 사전 하나 또는 배열)을 판정(Judge)대로 고친다.
// 뺀 동작의 /Next 는 그 자리에 이어 붙인다(차례 유지 — 앞 동작 뒤에 그 /Next 들이 차례로 온다). 사슬이 다 빠지면 키를 지운다.
// 동작 사전은 다른 주석과 나눠 쓸 수 있으므로 바꿀 때는 사본을 단다. 순환(같은 사전이 자기 사슬 안에 다시 나옴)은 거기서 끊되
// 뺀 수에는 세지 않는다(재검토 r4 Minor 6 — 동작 사전은 하나도 빠지지 않으므로 "동작을 뺐다" 알림은 사실이 아니다).
// 노드 한도(사슬 하나 256)를 넘는 나머지는 빼고 뺀 수에 센다.
// 끼워 넣은 쪽의 판정(sourceJudge): URI·GoToR 와 맨 앞 GoTo 만 남긴다(맨 앞 GoTo 는 build-link-remap.ts 가 결과 쪽으로 다시 적는다 —
// 사슬 안쪽 GoTo 는 다시 적을 길이 없어 뺀다). 끼워 넣은 원본의 스크립트·양식 동작·실행 등은 따라오지 않는다(스펙 5.2).
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** "keep": 그대로, "drop": 뺀다, PDFDict: 이 사본으로 바꾼다(/Next 는 정리기가 다시 적는다) */
export type Verdict = "keep" | "drop" | PDFDict;
/** primary: 사슬의 맨 앞(/A·/AA 값 자체)인가 */
export type Judge = (action: PDFDict, primary: boolean) => Verdict;

const CHAIN_MAX_NODES = 256;

interface Cleaned {
  /** 그 자리에서 차례로 돌 동작들 */
  readonly list: PDFObject[];
  readonly removed: number;
  readonly changed: boolean;
}

interface Walk {
  readonly c: PDFContext;
  readonly judge: Judge;
  readonly onPath: Set<PDFDict>;
  left: number;
}

const nextItems = (c: PDFContext, d: PDFDict): PDFObject[] => {
  const raw = d.get(N("Next"));
  if (raw === undefined) return [];
  const v = c.lookup(raw);
  return v instanceof PDFArray ? v.asArray() : [raw];
};

function setNext(c: PDFContext, d: PDFDict, next: readonly PDFObject[]): void {
  if (next.length === 0) d.delete(N("Next"));
  else d.set(N("Next"), next.length === 1 ? (next[0] as PDFObject) : c.obj([...next]));
}

function clean(w: Walk, raw: PDFObject, primary: boolean): Cleaned {
  const d = lookupAs(w.c, raw, PDFDict);
  if (d === undefined) return { list: [raw], removed: 0, changed: false }; // 사전이 아닌 값(목적지 배열 등)은 손대지 않는다
  if (w.onPath.has(d)) return { list: [], removed: 0, changed: true };
  if (w.left-- <= 0) return { list: [], removed: 1, changed: true };
  w.onPath.add(d);
  const next: PDFObject[] = [];
  let removed = 0, changed = false;
  for (const n of nextItems(w.c, d)) {
    const r = clean(w, n, false);
    next.push(...r.list);
    removed += r.removed;
    changed ||= r.changed;
  }
  w.onPath.delete(d);
  const v = w.judge(d, primary);
  if (v === "drop") return { list: next, removed: removed + 1, changed: true };
  if (v === "keep" && !changed) return { list: [raw], removed, changed: false };
  const copy = v === "keep" ? d.clone(w.c) : v;
  setNext(w.c, copy, next);
  return { list: [copy], removed, changed: true };
}

/** 차례로 돌 동작 목록을 한 값으로(첫 동작의 사본에 나머지를 /Next 로 잇는다) */
function join(c: PDFContext, list: readonly PDFObject[]): PDFObject | undefined {
  if (list.length <= 1) return list[0];
  const first = (lookupAs(c, list[0], PDFDict) as PDFDict).clone(c);
  setNext(c, first, [...nextItems(c, first), ...list.slice(1)]);
  return first;
}

/** holder[key](동작 하나 또는 사슬)를 정리한다. 바뀌었으면(사본·뺌·순환 끊기) changed */
function cleanAt(c: PDFContext, holder: PDFDict, key: string, judge: Judge): { removed: number; changed: boolean } {
  const raw = holder.get(N(key));
  if (raw === undefined) return { removed: 0, changed: false };
  const r = clean({ c, judge, onPath: new Set(), left: CHAIN_MAX_NODES }, raw, true);
  if (!r.changed) return { removed: 0, changed: false };
  const v = join(c, r.list);
  if (v === undefined) holder.delete(N(key));
  else holder.set(N(key), v);
  return { removed: r.removed, changed: true };
}

/** holder[key](동작 하나 또는 사슬)를 정리한다. 뺀 동작 수 */
export const cleanActionAt = (c: PDFContext, holder: PDFDict, key: string, judge: Judge): number => cleanAt(c, holder, key, judge).removed;

/** holder 의 /AA(추가 동작 사전)의 동작마다 정리한다. 다 빠진 열쇠·빈 /AA 는 지운다. 뺀 동작 수.
 *  대상 일부만 거른 사본(뺀 수 0)도 바뀐 것이므로 사본 /AA 를 단다(재검토 r4 I1) */
export function cleanAdditionalActions(c: PDFContext, holder: PDFDict, judge: Judge): number {
  const aa = lookupAs(c, holder.get(N("AA")), PDFDict);
  if (aa === undefined) return 0;
  const copy = aa.clone(c);
  let removed = 0, changed = false;
  for (const key of copy.keys()) {
    const r = cleanAt(c, copy, key.decodeText(), judge);
    removed += r.removed;
    changed ||= r.changed;
  }
  if (!changed) return 0;
  if (copy.keys().length === 0) holder.delete(N("AA"));
  else holder.set(N("AA"), copy);
  return removed;
}

/** 동작 종류(/S 이름). 없거나 이름이 아니면 "" */
export const actionKind = (action: PDFDict): string => {
  const s = action.lookup(N("S")); // 간접 이름도 풀어서(수정 3회차)
  return s instanceof PDFName ? s.decodeText() : "";
};

/** 모두 뺀다(끼워 넣은 쪽의 /AA) */
export const dropAll: Judge = () => "drop";

const SOURCE_KEPT = new Set(["URI", "GoToR"]);

/** 끼워 넣은 쪽의 판정: URI·GoToR, 맨 앞 GoTo 만 */
export const sourceJudge: Judge = (action, primary) => {
  const kind = actionKind(action);
  if (SOURCE_KEPT.has(kind) || (primary && kind === "GoTo")) return "keep";
  return "drop";
};
