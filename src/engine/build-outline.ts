// 책갈피(스펙 5.2): 대상이 결과에 없는 쪽인 항목은 지우고 자식을 그 자리로 올린다(차례 유지, 올라온 자식에게도 같은 규칙).
// 대상이 없거나(URI 등) 풀리지 않는 항목은 그대로 둔다. 남은 항목으로 /First·/Last·/Next·/Prev·/Parent 를 다시 잇고 /Count 는
// 부호(열림·닫힘)를 지킨 채 다시 센다. 남은 항목이 없으면 /Outlines 와 /PageMode /UseOutlines 를 뺀다.
// 항목 100,000개·깊이 64 를 넘거나 순환이면 /Outlines 를 통째로 빼고 그때까지 센 항목 수를 지운 수로 돌려준다.
// 5단계 B3 과제 11(D18·M13): drop 술어를 주면([찾은 것 지우기]) 그 항목을 빼고, 한도에 걸리면 통째로 지우지 않고 "limited" 를 돌려준다.
import { PDFDict, PDFNumber, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { gotoDest, pointsToRemoved, type BuildCtx } from "./build-context.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

export const OUTLINE_MAX_ITEMS = 100_000;
export const OUTLINE_MAX_DEPTH = 64;

/** 읽은 항목: 사전, 참조, 원래 열림 여부, 정리한 자식 */
interface Item { readonly ref: PDFRef; readonly dict: PDFDict; readonly open: boolean; kids: Item[] }

class OutlineLimit extends Error {}

interface Walk {
  readonly ctx: PDFContext;
  /** 뺄 항목인가 */
  readonly drop: (item: PDFDict) => boolean;
  readonly leafOk: boolean; // 아이 없는 깊이 경계 항목을 받아들인다(지우기 길 — 훑기와 같은 경계)
  readonly seen: Set<PDFDict>; removed: number;
}

/** parent 의 자식 사슬(/First → /Next)을 읽고, 지울 항목은 그 자식들로 바꾼 목록 */
function readChildren(w: Walk, parent: PDFDict, depth: number): Item[] {
  let cur = parent.get(N("First"));
  // 지우기 길(leafOk)은 아이가 있을 때만 깊이를 본다 — 훑기 outlineEntries 와 같은 경계(B3 과제 11 고침 1 M4). 지우기 없는 정리는 예전 경계 그대로(고침 3 M-a)
  if (depth > OUTLINE_MAX_DEPTH && (cur !== undefined || !w.leafOk)) throw new OutlineLimit();
  const out: Item[] = [];
  while (cur instanceof PDFRef) {
    const dict = lookupAs(w.ctx, cur, PDFDict);
    if (dict === undefined) break;
    if (w.seen.has(dict) || w.seen.size >= OUTLINE_MAX_ITEMS) throw new OutlineLimit();
    w.seen.add(dict);
    const count = lookupAs(w.ctx, dict.get(N("Count")), PDFNumber)?.asNumber() ?? 0;
    const item: Item = { ref: cur, dict, open: count > 0, kids: readChildren(w, dict, depth + 1) };
    if (w.drop(dict)) {
      w.removed++;
      out.push(...item.kids);
    } else {
      out.push(item);
    }
    cur = dict.get(N("Next"));
  }
  return out;
}

/** 열렸을 때 보이는 자손 수 */
function visible(items: readonly Item[]): number {
  return items.reduce((n, it) => n + 1 + (it.open ? visible(it.kids) : 0), 0);
}

/** parent 아래를 items 로 다시 잇는다 */
function relink(parent: PDFDict, parentRef: PDFRef | undefined, items: readonly Item[]): void {
  for (const key of ["First", "Last"]) parent.delete(N(key));
  items.forEach((it, k) => {
    if (parentRef !== undefined) it.dict.set(N("Parent"), parentRef);
    const prev = items[k - 1], next = items[k + 1];
    if (prev) it.dict.set(N("Prev"), prev.ref); else it.dict.delete(N("Prev"));
    if (next) it.dict.set(N("Next"), next.ref); else it.dict.delete(N("Next"));
    relink(it.dict, it.ref, it.kids);
    if (it.kids.length === 0) it.dict.delete(N("Count"));
    else it.dict.set(N("Count"), PDFNumber.of(it.open ? visible(it.kids) : -visible(it.kids)));
  });
  if (items.length > 0) {
    parent.set(N("First"), (items[0] as Item).ref);
    parent.set(N("Last"), (items[items.length - 1] as Item).ref);
  }
}

function dropOutlines(ctx: BuildCtx): void {
  ctx.pdf.catalog.delete(N("Outlines"));
  if (hasName(ctx.pdf.catalog, "PageMode", "UseOutlines")) ctx.pdf.catalog.delete(N("PageMode"));
}

/** 뿌리 아래를 읽는다. 한도·순환이면 null */
function readAll(w: Walk, root: PDFDict): Item[] | null {
  try {
    return readChildren(w, root, 1);
  } catch (e) {
    if (e instanceof OutlineLimit) return null;
    throw e;
  }
}

/** drop 으로 pruneOutline 을 부를 때 그 걷기가 닿는 항목(한도·순환이면 null — 지우기의 대상 모으기가 미리 본다, B3 과제 11 고침 1 I5) */
export function outlineReach(c: PDFContext, catalog: PDFDict): ReadonlySet<PDFDict> | null {
  const root = lookupAs(c, catalog.get(N("Outlines")), PDFDict);
  const w: Walk = { ctx: c, drop: () => false, leafOk: true, seen: new Set(), removed: 0 };
  return root === undefined || readAll(w, root) !== null ? w.seen : null;
}

/** 바탕 문서의 책갈피에서 결과에 없는 쪽을 가리키는 항목(drop 을 주면 그 술어가 참인 항목)을 지운다. 지운 항목 수, drop 이 있고 한도면 "limited" */
export function pruneOutline(ctx: BuildCtx): number;
export function pruneOutline(ctx: BuildCtx, drop: (item: PDFDict) => boolean): number | "limited";
export function pruneOutline(ctx: BuildCtx, drop?: (item: PDFDict) => boolean): number | "limited" {
  const c = ctx.pdf.context;
  const rootValue = ctx.pdf.catalog.get(N("Outlines"));
  const root = lookupAs(c, rootValue, PDFDict);
  if (root === undefined) return 0;
  const w: Walk = { ctx: c, drop: drop ?? ((d) => pointsToRemoved(ctx, gotoDest(ctx, d))), leafOk: drop !== undefined, seen: new Set(), removed: 0 };
  const items = readAll(w, root);
  if (items === null) {
    if (drop !== undefined) return "limited"; // 찾은 것 지우기 — 나무를 그대로 두고 셈으로 알린다(M13)
    dropOutlines(ctx);
    return w.seen.size;
  }
  if (w.removed === 0) return 0;
  if (items.length === 0) {
    dropOutlines(ctx);
    return w.removed;
  }
  relink(root, rootValue instanceof PDFRef ? rootValue : undefined, items);
  root.set(N("Count"), PDFNumber.of(visible(items)));
  return w.removed;
}
