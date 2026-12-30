// [찾은 것 지우기](5단계 B3 과제 11 — 계획 D18): 과제 10 의 대상 모으기(collectTargets "found" — scrub-found-targets.ts)가 지우기 전에 정한 일을 한다.
//  - annot: /Contents·/RC 가 걸린 주석은 짝 팝업(/Popup 이 가리키는 것, /Parent 로 그것을 가리키는 Popup)과 함께 결과 쪽 /Annots 에서 뺀다
//    (쪽마다 새 배열 — 원래 배열은 고치지 않는다). 남은 주석의 /IRT·/Popup·/Parent 와 구조 OBJR·동작은 부르는 쪽의 정리 사슬(D26)이 끊는다.
//    /T·/Subj 만 걸리면 그 열쇠만 지운다(같은 주석을 여러 쪽이 달아도 결과 문서의 그 주석 하나라 제자리에서).
//  - field: scrub-fields.ts. 위젯 /Contents 곳(과제 13 판정 7)은 그 열쇠만 지운다. outline: pruneOutline(술어) — 지우기 걷기가 닿는 걸린 항목만 빼고 자식을 올린다. 닿지 못하는 것이 있거나 한도면 limited. label: /P 만. layer: scrub-layers.ts.
//  - dest(이름 있는 목적지)는 과제 12 몫이다 — 여기서 고치지 않고 셈에도 넣지 않는다.
// 셈은 실제로 처리한 곳으로 센다(확인 창 셈 = 대상의 셈과 같아야 한다 — 과제 10 판정, 시험이 출처마다 본다).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { EMPTY_SCRUB_COUNTS, type RemnantDocSource, type ScrubCounts } from "../core/remnant-report.ts";
import { annotsOn } from "./build-annots.ts";
import type { BuildCtx } from "./build-context.ts";
import { pruneOutline } from "./build-outline.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import { fieldsNeedWidgets, type FoundTargets } from "./scrub-found-targets.ts";
import { clearAppearances, dropOptItems, emptyField, NO_WIDGETS, widgetIndex } from "./scrub-fields.ts";
import { renameLayers } from "./scrub-layers.ts";

export interface FoundOutcome {
  readonly gone: Set<PDFDict>; readonly counts: ScrubCounts; readonly fieldsEmptied: number; readonly limited: number;
  /** 칸 곳(값·/Opt·/TU)을 하나라도 지웠다 — 정리 사슬이 XFA(칸 값·툴팁·항목의 사본)를 뺀다(고침 1 I3) */
  readonly fieldTouched: boolean;
}

/** 뺄 주석에 짝 팝업을 더한다(결과 쪽의 Popup 가운데 /Parent 가 뺄 주석인 것, 뺄 주석의 /Popup). 첨부 빼기(scrub-attachments.ts)도 쓴다 */
export function withPopups(c: PDFContext, kept: readonly PDFRef[], annots: ReadonlySet<PDFDict>): Set<PDFDict> {
  const gone = new Set(annots);
  for (const a of annots) {
    const pop = lookupAs(c, a.get(N("Popup")), PDFDict);
    if (pop !== undefined) gone.add(pop);
  }
  for (const a of annotsOn(c, kept).keys()) {
    const parent = lookupAs(c, a.get(N("Parent")), PDFDict);
    if (hasName(a, "Subtype", "Popup") && parent !== undefined && annots.has(parent)) gone.add(a);
  }
  return gone;
}

/** 결과 쪽마다 /Annots 에서 gone 을 뺀 새 배열을 단다(비면 열쇠를 뺀다). 실제로 뺀 사전 */
export function dropAnnotsFromPages(c: PDFContext, kept: readonly PDFRef[], gone: ReadonlySet<PDFDict>): Set<PDFDict> {
  const removed = new Set<PDFDict>();
  for (const ref of kept) {
    const leaf = lookupAs(c, ref, PDFDict);
    const list = lookupAs(c, leaf?.get(N("Annots")), PDFArray)?.asArray();
    if (leaf === undefined || list === undefined) continue;
    const left = list.filter((raw) => {
      const a = lookupAs(c, raw, PDFDict);
      return a === undefined || !gone.has(a) || (removed.add(a), false);
    });
    if (left.length === list.length) continue;
    if (left.length === 0) leaf.delete(N("Annots"));
    else leaf.set(N("Annots"), c.obj(left));
  }
  return removed;
}

/**
 * 칸마다 값·/Opt·/TU·위젯 /Contents 를 지운다. 실제로 지운 곳 수(값 열쇠·/Opt 항목·/TU — 고침 1 M3, 위젯 /Contents 는 described 로 따로 —
 * XFA 에 사본이 없어 정리 사슬의 XFA 빼기를 부르지 않는다)와 비운 칸 수
 */
function scrubFields(c: PDFContext, t: FoundTargets, kept: readonly PDFRef[]): { handled: number; emptied: number; described: number; limited: boolean } {
  // 값·/Opt 가 걸린 칸이 없으면 만들지 않는다(계획과 같은 조건 — 재검토 N-M3). 한도면 닿지 못한 위젯 모양이 남을 수 있다 — limited(최종 고침 I3)
  const index = fieldsNeedWidgets(t) ? widgetIndex(c, kept) : NO_WIDGETS;
  let handled = 0, emptied = 0, described = 0;
  for (const [field, plan] of t.fields) {
    handled += plan.values.filter((k) => field.has(N(k))).length;
    const opt = plan.opts.length > 0 ? dropOptItems(c, field, plan.opts) : { removed: 0, wasValue: false };
    handled += opt.removed;
    // 값 규칙은 하나다: /V·/DV·/RV 어디가 걸려도(/RV 의 꾸밈 속성 값만 걸려도) 값 전체와 모양을 지운다 — 셈이 같고 남는 사본이 없다(고침 3 M-c)
    if (plan.values.length > 0 || opt.wasValue) (emptyField(c, field, index), emptied++);
    else if (opt.removed > 0) clearAppearances(c, field, index); // 목록 상자 모양이 뺀 항목을 그린다(고침 1 I1)
    if (plan.tu && field.has(N("TU"))) (field.delete(N("TU")), handled++);
    if (plan.contents && field.has(N("Contents"))) (field.delete(N("Contents")), described++); // 위젯 설명 글(판정 7) — 위젯·/AP 는 그대로
  }
  return { handled, emptied, described, limited: index.limited };
}

/** [찾은 것 지우기]: 주석·양식·책갈피·레이블·레이어. gone = 결과 쪽에서 뺀 주석·팝업(정리 사슬의 재료) */
export function scrubFound(ctx: BuildCtx, t: FoundTargets, kept: readonly PDFRef[]): FoundOutcome {
  const c = ctx.pdf.context;
  const of = (src: RemnantDocSource) => t.places.filter((p) => p.source === src);
  const removed = dropAnnotsFromPages(c, kept, withPopups(c, kept, t.annots));
  let annot = 0;
  for (const p of of("annot")) {
    if (t.annots.has(p.owner)) annot += removed.has(p.owner) ? 1 : 0;
    else if (p.owner.has(N(p.key))) (p.owner.delete(N(p.key)), annot++);
  }
  const { handled, emptied: fieldsEmptied, described, limited: widgetsLimited } = scrubFields(c, t, kept);
  const field = handled + described;
  const outline = t.outline.size === 0 ? 0 : pruneOutline(ctx, (item) => t.outline.has(item));
  let label = 0;
  for (const p of of("label")) if (p.owner.has(N("P"))) (p.owner.delete(N("P")), label++);
  const layer = renameLayers(c, ctx.pdf.catalog, of("layer"));
  const limited = (t.outlineLimited || outline === "limited" ? 1 : 0) + (widgetsLimited ? 1 : 0);
  const bySource = { ...EMPTY_SCRUB_COUNTS.bySource, annot, field, outline: outline === "limited" ? 0 : outline, label, layer };
  const annotsRemoved = [...t.annots].filter((a) => removed.has(a)).length;
  return { gone: removed, counts: { ...EMPTY_SCRUB_COUNTS, bySource, annotsRemoved, fieldsEmptied }, fieldsEmptied, fieldTouched: handled > 0, limited };
}
