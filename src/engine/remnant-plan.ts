// 계획 요청의 남은 곳 걸음(5단계 B3 과제 9 — 계획 D14·D15·D25): redact-requests.ts 를 키우지 않게 따로 둔다.
// 말 목록 하나(planTermList) → searchRemnants 한 번(쪽 걸음 + 출처 걸음) → 그 DocScan 하나에서 깃발마다 셈(scrubsIf)·쪽(scrubPages).
// 말 목록(termList)은 [적용]이 state.scrubs.terms 로 싣는 값이다(D15) — 화면·로그·보고에 내지 않는다(GC29).
// 남은 곳 찾기의 예기치 않은 오류는 계획을 실패로 끝낸다 — 빈 보고로 낮추지 않는다(GC17: 찾지 못한 곳을 "없음"으로 보이지 않는다. 과제 9 검토 M1).
// 낱 부품(쪽 글·그림 걸음·대체 글·출처 글)은 안에서 잡아 unreadable·unlocated·limited 로 센다(B2-18) — 여기까지 올라오는 오류는 그 밖의 것이다.
import type { PDFDocument, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { DocState, PageId } from "../core/doc-state.ts";
import { REMNANT_TERMS_MAX } from "../core/redact-limits.ts";
import { pageRoomOf } from "../core/redact-fresh-rects.ts";
import { SCRUB_FLAGS, type RemnantReport, type RemnantSourceCount, type ScrubCounts, type ScrubFlag } from "../core/remnant-report.ts";
import { capTerms, remnantTermsAll, type RemovedLine } from "../core/remnant-text.ts";
import type { RewriteReport } from "./build-notices.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { searchRemnants } from "./remnant-search.ts";
import { NO_WIDGETS, widgetIndex } from "./scrub-fields.ts";
import { needsWidgets, notesOf, scrubPagesOf } from "./scrub-pages.ts";
import type { FoundTargets } from "./scrub-found-targets.ts";
import { collectTargets, countTargets, scrubCountsOf } from "./scrub-targets.ts";

/**
 * 말 목록(D15): 앞서 실은 말은 통째로 먼저 남기고, 남은 자리만큼 지금 뺀 글자의 새 말을 D3 ⑤ 차례로 자른다(m12). 겹침은 한 번만.
 * dropped = 길이 상한으로 버린 수 + 앞 말을 뺀 새 말을 남은 자리로 한 번 자른 수(미뤄 둔 T9 — 상한을 두 번 걸어 같은 말을 두 번 세지 않는다)
 */
export function planTermList(removed: readonly RemovedLine[], stored: readonly string[]): { terms: readonly string[]; dropped: number } {
  const keep = [...new Set(stored)].slice(0, REMNANT_TERMS_MAX);
  const have = new Set(keep);
  const fresh = remnantTermsAll(removed);
  const cut = capTerms(fresh.terms.filter((t) => !have.has(t.folded)), REMNANT_TERMS_MAX - keep.length);
  return { terms: [...keep, ...cut.terms.map((t) => t.folded)], dropped: fresh.long + cut.dropped };
}

/** 같은 그림의 다른 그리기 대상: 그리기를 지운 원래 그림 가운데 쓸기 뒤에도 닿는 것(D11 — imageObjectsKept 와 같은 닿음, 과제 9 판정 2) */
export const reachedGone = (report: Pick<RewriteReport, "redactions" | "reach">): ReadonlySet<PDFStream> =>
  new Set((report.redactions?.goneImages ?? []).map((g) => g.stream).filter((s) => report.reach.objects.has(s)));

/**
 * 계획 요청의 남은 곳 걸음: searchRemnants 한 번 → 깃발마다 셈·쪽. 진행 단계 "remnant" 알림과 tick(한 칸 + 그만두기)은 부르는 쪽(redact-requests.ts)이 맡는다.
 * scrubsIf = 깃발마다 scrubCountsOf(pdf, scan, flag) — 토글과 무관하게 넷 다(과제 10 — 저장의 지우기가 같은 대상을 처리하며 센 셈과 같다)
 */
export async function remnantStep(pdf: PDFDocument, report: RewriteReport, state: DocState, tick: () => Promise<void>, loadCMap: CMapLoader): Promise<RemnantReport> {
  const { terms, dropped } = planTermList(report.redactions?.removedLines ?? [], state.scrubs.terms);
  const kept = report.rebuilt.kept;
  const input = {
    pdf, kept, order: state.order, terms, termsDropped: dropped, unmapped: report.redactions?.unmapped ?? 0,
    goneImages: reachedGone(report), roomOn: (page: PageId) => pageRoomOf(state, page), loadCMap,
  };
  const { report: r, scan } = await searchRemnants(input, tick);
  const found = collectTargets(pdf, scan, "found"); // 목적지 계획을 한 번만 세운다 — 셈과 한도 표시가 같은 대상에서
  const scrubsIf = Object.fromEntries(SCRUB_FLAGS.map((f) => [f, f === "found" ? countTargets(found) : scrubCountsOf(pdf, scan, f)])) as Record<ScrubFlag, ScrubCounts>;
  const widgets = needsWidgets(scan) ? widgetIndex(pdf.context, kept) : NO_WIDGETS; // 위젯 표는 한 번(최종 고침 I3)
  const sources = withScrubLimits(r.sources, found, widgets.limited);
  return { ...r, sources, notes: notesOf(scan, kept, state.order), scrubsIf, scrubPages: scrubPagesOf(pdf, scan, kept, state.order, widgets) }; // notes·쪽 — 과제 11
}

/**
 * 지우기가 한도에 걸려 지우지 못할 출처를 보고에서 limited 로 표시한다(과제 13 조정자 판정 2 — 그 곳은 scrubsIf 에서 빠지고 sources 의 곳 수에 남아
 * "남음"으로 센다). 목적지: 트리·가리키는 자리 걷기 한도나 같은 쪽을 지킬 계획을 세우지 못함. 책갈피: 지우기 걷기가 닿지 못하는 걸린 항목(훑기가 이미 같은 판정).
 * 양식: 위젯 표가 한도(FORM_MAX_NODES)에 걸림(최종 고침 I3 — 닿지 못한 위젯 모양이 남을 수 있다)
 */
export function withScrubLimits(
  sources: RemnantReport["sources"], found: Pick<FoundTargets, "dests" | "outlineLimited">, widgetsLimited = false,
): RemnantReport["sources"] {
  const mark = (s: RemnantSourceCount, on: boolean): RemnantSourceCount => (on && !s.limited ? { ...s, limited: true } : s);
  const dest = mark(sources.dest, found.dests.limited), outline = mark(sources.outline, found.outlineLimited), field = mark(sources.field, widgetsLimited);
  return dest === sources.dest && outline === sources.outline && field === sources.field ? sources : { ...sources, dest, outline, field };
}
