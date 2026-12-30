// [찾은 것 지우기]의 대상 모으기(5단계 B3 과제 11 — 계획 D15 N7·D18): 지우기 **전** 문서의 DocScan 에서 출처별 곳과, 그 뜻을 미리 정한다 —
// 통째로 뺄 주석(/Contents·/RC 가 걸린 주인), 칸마다 지울 값·/Opt 항목·/TU 와 "비우는가"(뺀 /Opt 항목이 /V 인가를 지우기 전에 판정),
// 책갈피는 지우기 걷기(pruneOutline 의 readChildren — outlineReach)가 닿는 항목만 지울 대상으로 남긴다. 닿지 않는 걸린 항목(직접 사전으로 이어짐,
// 한도·순환)이 있으면 outlineLimited 로 두고 셈에서 뺀다 — 확인 창 셈 = 저장 셈, 조용히 남는 길 없음(고침 1 I5).
// 레이블 곳은 주인 사전마다 한 번만 둔다(떨어진 두 범위가 같은 사전을 쓰는 꼴 — 고침 1 M1).
// 이 앱이 이번에 써넣은 메모는 훑기가 annot 곳에 넣지 않았다(N8 — notes). 셈의 단위: 출처별 곳 수, annotsRemoved = 통째로 뺄 주석 수
// (짝 팝업은 그 주석의 일부라 세지 않는다), fieldsEmptied = 값을 비울 칸 수.
import type { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import type { RemnantDocSource, ScrubCounts } from "../core/remnant-report.ts";
import { outlineReach } from "./build-outline.ts";
import type { RemnantPlace } from "./remnant-place.ts";
import type { DocScan } from "./remnant-sources.ts";
import { destCounts, destTargets, type DestTargets } from "./scrub-dest-targets.ts";
import { optIsValue } from "./scrub-fields.ts";

/** 칸 하나에서 할 일 */
/** values: 걸린 값 곳마다 그 열쇠(겹칠 수 있다 — 배열 항목마다 하나) */
/** contents: 위젯 /Contents 곳(과제 13 판정 7 — 열쇠만 지우고 위젯·/AP·값은 둔다, 화소와 무관) */
export interface FieldPlan {
  readonly values: readonly ("V" | "DV" | "RV")[]; readonly opts: readonly number[]; readonly tu: boolean; readonly contents: boolean; readonly emptied: boolean;
}

export interface FoundTargets {
  readonly flag: "found";
  /** 출처별 모든 곳(FOUND_SOURCES 차례) */
  readonly places: readonly RemnantPlace[];
  /** 통째로 뺄 주석(/Contents·/RC 곳의 주인) */
  readonly annots: ReadonlySet<PDFDict>;
  readonly fields: ReadonlyMap<PDFDict, FieldPlan>;
  /** 지울 책갈피 항목(지우기 걷기가 닿는 걸린 항목) */
  readonly outline: ReadonlySet<PDFDict>;
  /** 걸린 책갈피 가운데 지우기 걷기가 닿지 못하는 것이 있다(그 곳은 지우지 않는다 — M13·고침 1 I5) */
  readonly outlineLimited: boolean;
  /** 목적지 이름 바꾸기의 대상(과제 12 — 한도면 places 에서 dest 곳을 뺐다) */
  readonly dests: DestTargets;
}

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/** 칸 곳들을 주인별 할 일로 */
function fieldPlans(pdf: PDFDocument, places: readonly RemnantPlace[]): Map<PDFDict, FieldPlan> {
  const by = new Map<PDFDict, RemnantPlace[]>();
  for (const p of places) {
    const list = by.get(p.owner); // 제자리에 더한다(최종 고침 I3)
    if (list === undefined) by.set(p.owner, [p]);
    else list.push(p);
  }
  const out = new Map<PDFDict, FieldPlan>();
  for (const [field, ps] of by) {
    // 값 곳은 곳마다 하나(여러 고른 /V 배열은 항목마다 — 셈 단위는 곳, 고침 3 I-R1)
    const values = ps.flatMap((p): ("V" | "DV" | "RV")[] => (p.key === "V" || p.key === "DV" || p.key === "RV" ? [p.key] : []));
    const opts = uniq(ps.flatMap((p) => (p.key === "Opt" && p.index !== undefined ? [p.index] : [])));
    const emptied = values.length > 0 || (opts.length > 0 && optIsValue(pdf.context, field, opts));
    out.set(field, { values, opts, tu: ps.some((p) => p.key === "TU"), contents: ps.some((p) => p.key === "Contents"), emptied });
  }
  return out;
}

/** found 의 대상(sources = FOUND_SOURCES — scrub-targets.ts 가 넘긴다) */
/** 위젯 표가 필요한가(재검토 N-M3): 값·/Opt 가 걸린 칸이 있을 때만 — 표는 모양 지우기(emptyField·clearAppearances)에만 쓰인다. 계획의 needsWidgets 와 같은 조건 */
export const fieldsNeedWidgets = (t: Pick<FoundTargets, "fields">): boolean => [...t.fields.values()].some((p) => p.values.length > 0 || p.opts.length > 0);

export function foundTargets(pdf: PDFDocument, scan: DocScan, sources: readonly RemnantDocSource[]): FoundTargets {
  const labels = new Set<PDFDict>();
  const reach = scan.scans.outline.places.length > 0 ? outlineReach(pdf.context, pdf.catalog) : null;
  const outline = new Set(scan.scans.outline.places.map((p) => p.owner).filter((o) => reach?.has(o) === true));
  const dests = destTargets(pdf, scan.scans.dest.places);
  const keep = (p: RemnantPlace): boolean =>
    p.source === "dest" ? !dests.limited : p.source === "outline" ? outline.has(p.owner) : p.source !== "label" || (!labels.has(p.owner) && labels.add(p.owner) !== undefined);
  const places = sources.flatMap((src) => scan.scans[src].places).filter(keep);
  const annots = new Set(scan.scans.annot.places.filter((p) => p.key === "Contents" || p.key === "RC").map((p) => p.owner));
  const outlineLimited = outline.size < new Set(scan.scans.outline.places.map((p) => p.owner)).size;
  return { flag: "found", places, annots, fields: fieldPlans(pdf, scan.scans.field.places), outline, outlineLimited, dests };
}

/** 모은 대상의 셈(출처별 곳 — 닿지 못하는 책갈피는 빠져 있다, 통째로 뺄 주석 수, 비울 칸 수) */
export function foundCounts(t: FoundTargets): { by: Partial<Record<RemnantDocSource, number>>; extra: Partial<Omit<ScrubCounts, "bySource">> } {
  const by: Partial<Record<RemnantDocSource, number>> = {};
  for (const p of t.places) by[p.source] = (by[p.source] ?? 0) + 1;
  return { by, extra: { destsRenamed: destCounts(t.dests).destsRenamed, annotsRemoved: t.annots.size, fieldsEmptied: [...t.fields.values()].filter((f) => f.emptied).length } };
}
