// 폼 호출 안의 가리기 판정과 사본 계획(5단계 B2 과제 8a — 계획 D12·D16·D17·D29·D33, 개정 1 I9·I13).
// 두 걸음: ① judgeFormCalls — 호출마다(아이부터) 쪽과 같은 판정 함수(글자 pickGlyphs "skip" → judgeArea: 그림·불투명·칠하기·sh·/OC 대체 글)로 영역을
// 판정해 막는 까닭을 모은다(어느 호출에서 막히든 그 영역은 막힌다 — 약속 17). 쪽 판정은 이 까닭과 "쪽이 부른 폼 Do 가운데 그 영역이 안에서 무엇이든
// 지우는 것"을 합치기만 한다(redact-page-judge.ts mergeReasons·FormSide). ② planFormCalls — 쪽·폼 모두에서 막히지 않은 영역들의 합집합으로, 호출마다
// 쪽과 같은 모으기(redact-collect.ts collect·applyDraws·countsOf)로 그 호출 내용(풀린 폼 바이트) 기준 패치를 만든다. 사본이 필요한 호출 = 자기 패치·다시
// 쓰기·이름 바꿈이 있거나 사본이 필요한 아이가 있는 호출. 사본 수가 REDACT_FORM_COPIES_PER_PAGE 를 넘으면 { limit } — 부르는 쪽이 B1 길로 물러선다(I9).
// 이 파일은 계획만 한다(사본 쓰기는 과제 8b — redact-form-write.ts, 구조·MCR 은 8c).
import { PDFName, PDFStream, type PDFContext, type PDFDict } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { REDACT_FORM_COPIES_PER_PAGE } from "../core/redact-limits.ts";
import { emptyWhole, type RedactBlockReason, type RedactCounts, type RedactWholeReason } from "../core/redact-report.ts";
import { subdict } from "./build-resource-graph.ts";
import { nestedDrawNames } from "./image-edit-names.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import type { Patch } from "./line-patch.ts";
import { applyDraws, collect, countsOf, namedMcid, propertyNames, type Span } from "./redact-collect.ts";
import { childrenOf, judgeBox } from "./redact-form-glyphs.ts";
import { fallbackGlyphBox, type FormCall } from "./redact-form-read.ts";
import { judgeOf, pickGlyphs } from "./redact-glyphs.ts";
import { CopyBudget, judgeDraws, type DecodeBook, type DrawVerdict } from "./redact-image-plan.ts";
import { altTextPatches, type AltTextOptions, type PropertyRename } from "./redact-marked.ts";
import type { ImageRewrite } from "./redact-page.ts";
import { judgeArea, mergeReasons, touchedRanges, type AreaWork, type PageFacts } from "./redact-page-judge.ts";
import type { ScanItem } from "./redact-scan.ts";

export interface FormCallPlan {
  /** FormCall.id */
  readonly call: number;
  /** 이 호출 내용(풀린 폼 바이트) 기준 — 찍기 다시 쓰기·그림 Do·인라인 BI~EI 지움·칠하기 n·sh 지움·대체 글. 겹치지 않음 */
  readonly patches: readonly Patch[];
  /** 이 폼 안의 다시 쓸 그리기(item 은 call.items 색인, 이름은 이 폼 사본의 자원에 — 인라인이면 inline 자리가 이 호출 내용 기준) */
  readonly rewrites: readonly ImageRewrite[];
  /** 사본이 필요한 안쪽 호출(호출 차례) */
  readonly children: readonly FormCallPlan[];
  /** 이 폼 사본 자원의 /Properties 에 넣을 복제 */
  readonly propertyRenames: readonly PropertyRename[];
  /** 이 폼 내용의 MCID(폼 /StructParents 열쇠로 찾는다 — 과제 8c) */
  readonly touchedMcids: readonly number[];
  /** 이 폼 자원에서 더 그리지 않을 그림·폼 이름(지운 그림, 사본으로 바꿀 아이 폼 — 남은 Do·안쪽에서 되짚는 이름은 남김, D17) */
  readonly removedNames: readonly string[];
  /** 그리기를 하나라도 지우거나 다시 쓴 그림 이름(남든 안 남든 — 쪽 계획의 removedImageNames 와 같다. 사본 쓰기가 그 그림의 /Alternates·/OPI·/Metadata 를 뺀다, 과제 8b) */
  readonly removedImageNames: readonly string[];
}
/** 뺀 폼 안 글자와 그 판정 상자(호출 읽기의 글자 k — D33) */
export interface RemovedGlyph { readonly call: number; readonly glyph: number; readonly box: Box }
export interface FormPlans {
  /** 쪽이 직접 부른 호출 가운데 사본이 필요한 것(호출 차례) */
  readonly plans: readonly FormCallPlan[];
  /** 영역 id → 폼 안에서 지운 것의 셈(쪽 셈에 더한다) */
  readonly counts: ReadonlyMap<number, Partial<RedactCounts>>;
  readonly removedGlyphs: readonly RemovedGlyph[];
  /** 폼 안에서 통째로 지운 그리기의 까닭별 수 */
  readonly whole: Readonly<Record<RedactWholeReason, number>>;
  /** 표시 내용을 건드린 호출(marks — 글자·그림을 빼거나 다시 쓰거나, 그런 아이가 있음). 부른 Do 를 감싼 대체 글·MCID 를 뺄 호출이다 */
  readonly marked: ReadonlySet<number>;
}
/** "unreadable" = 어느 호출의 패치를 안전하게 적을 수 없음(쪽 전체 content-unreadable — 쪽 collect 와 같다) */
export type FormPlanResult = FormPlans | { readonly limit: readonly Box[] } | "unreadable";

type Areas = readonly { readonly id: number; readonly rect: Box }[];
/**
 * marks = 이 영역이 이 호출(과 아이들)에서 표시 내용을 건드리는가 — 글자·그림을 빼거나 다시 쓸 때와 marks 인 아이가 있을 때만(고침 1 I1 — 쪽 B1 I13 의
 * touchedRanges 와 같은 규칙: 칠하기 n·sh 지움은 감싼 대체 글·MCID·/OC 판정에 들지 않는다). 사본이 필요한지는 이것과 따로 계획 걸음이 정한다
 */
interface AreaCall { readonly reasons: readonly RedactBlockReason[]; readonly work: AreaWork | null; readonly altTexts: number; readonly marks: boolean }
interface CallJudged {
  readonly call: FormCall;
  readonly facts: PageFacts;
  readonly kids: readonly FormCall[];
  readonly alt: AltTextOptions;
  readonly byArea: ReadonlyMap<number, AreaCall>;
}
/** 첫 걸음의 결과 */
export interface FormJudgement {
  readonly ctx: PDFContext;
  readonly areas: Areas;
  /** 호출 차례 */
  readonly calls: readonly CallJudged[];
  /** 영역 id → 폼 호출들이 막는 까닭(D29 차례, 없으면 빈 목록) */
  readonly reasons: ReadonlyMap<number, readonly RedactBlockReason[]>;
  /** 영역 id → 쪽이 부른 폼 Do 가운데 그 영역이 안에서 표시 내용을 건드리는(marks) 것의 범위(쪽 대체 글·/OC 판정 — FormSide.touched) */
  readonly pageTouched: ReadonlyMap<number, readonly Span[]>;
}

const doSpan = (c: FormCall): Span => [c.doStart, c.doEnd];

/**
 * 호출 하나의 사실 — 쪽과 같은 판정 함수를 쓰려고 PageFacts 꼴로(주석 없음). ownStart: Infinity = 폼 안 그리기는 모두 원래 그림(3단계 새 그림이 아님).
 * 전제 확인(고침 1 M5): 3단계 개체 써넣기가 쪽 내용에 넣는 Do 는 그림뿐이고(draw-content.ts imageOps), 3단계가 만드는 Form XObject 는 주석 모양 스트림
 * (draw-annots.ts appearance — /AP /N)뿐이라 쪽 내용·폼 호출로 그려지지 않는다. 그래서 폼 호출은 늘 원본 내용의 것이다
 */
const factsOf = (call: FormCall): PageFacts => ({ read: call.read, items: call.items, annots: [], ownStart: Infinity, propsMarked: (n) => call.res.propsMarked(n) });

/** 짝 없는 폼 Do(/Subtype 없는 XObject·고리로 건너뛴 폼)의 상자 — 겹치면 form(D16). kids = 그 내용이 부른 호출 */
export function unmatchedFormBoxes(items: readonly ScanItem[], kids: readonly FormCall[]): Box[] {
  const matched = new Set(kids.map((k) => k.nameAt[0]));
  return items.flatMap((it) => (it.kind === "form" && !matched.has(it.nameAt[0]) ? [it.box] : []));
}

/** /Subtype /Form 이 아닌 XObject Do 의 상자(호출을 펼치지 않은 물러섬 길 — 그 자원으로 직접 본다) */
export function subtypeLessBoxes(ctx: PDFContext, resources: PDFDict | undefined, items: readonly ScanItem[]): Box[] {
  const xo = subdict(ctx, resources, "XObject");
  return items.flatMap((it) => {
    if (it.kind !== "form") return [];
    const s = ctx.lookup(xo?.get(PDFName.of(it.name)));
    return s instanceof PDFStream && s.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Form") ? [] : [it.box];
  });
}

/** 영역 하나의 호출 안 판정: 까닭, 일, 대체 글 수, 표시 내용을 건드리는가(marks). touched = marks 인 아이 Do 의 범위 */
function judgeOne(cj: Omit<CallJudged, "byArea">, rect: Box, pick: Parameters<typeof judgeArea>[2], opaque: readonly Box[], touched: readonly Span[]): AreaCall {
  const j = judgeArea(cj.facts, rect, pick, { opaque, touched });
  if (j.work === null) return { reasons: j.reasons, work: null, altTexts: 0, marks: false };
  const w = j.work;
  const r = altTextPatches(cj.call.content, cj.facts.items, [...touchedRanges(cj.facts, w.glyphs, [...w.images, ...w.partial]), ...touched], cj.alt);
  if (r === "unreadable") return { reasons: ["content-unreadable"], work: null, altTexts: 0, marks: false };
  return { reasons: [], work: w, altTexts: r.count, marks: w.glyphs.length + w.images.length + w.partial.length > 0 || touched.length > 0 };
}

/** 호출 하나를 모든 영역에 대해 판정한다(아이들의 판정이 judged 에 이미 있다) */
function judgeCall(ctx: PDFContext, call: FormCall, kids: readonly FormCall[], areas: Areas, judged: ReadonlyMap<number, CallJudged>): CallJudged {
  const facts = factsOf(call);
  const base = { call, facts, kids, alt: { propsMarked: facts.propsMarked, taken: propertyNames(ctx, call.resources) } };
  const picks = pickGlyphs(call.read, areas);
  const opaque = unmatchedFormBoxes(call.items, kids);
  const byArea = new Map<number, AreaCall>();
  for (const a of areas) {
    const touched = kids.filter((k) => judged.get(k.id)!.byArea.get(a.id)!.marks).map(doSpan);
    byArea.set(a.id, judgeOne(base, a.rect, picks.byArea.get(a.id)!, opaque, touched));
  }
  return { ...base, byArea };
}

/** 첫 걸음: 모든 영역을 모든 호출에서 판정한다(D29·D21 — 영역마다 모든 까닭). calls 는 FormTree.calls(호출 차례) */
export function judgeFormCalls(ctx: PDFContext, calls: readonly FormCall[], areas: Areas): FormJudgement {
  const children = childrenOf(calls);
  const judged = new Map<number, CallJudged>();
  for (const call of [...calls].reverse()) judged.set(call.id, judgeCall(ctx, call, children.get(call.id) ?? [], areas, judged));
  const ordered = calls.map((c) => judged.get(c.id)!);
  const top = children.get(0) ?? [];
  const reasons = new Map(areas.map((a) => [a.id, mergeReasons(...ordered.map((cj) => cj.byArea.get(a.id)!.reasons))]));
  const pageTouched = new Map(areas.map((a) => [a.id, top.filter((c) => judged.get(c.id)!.byArea.get(a.id)!.marks).map(doSpan)]));
  return { ctx, areas, calls: ordered, reasons, pageTouched };
}

/** 사본으로 바꿀 아이 폼의 이름 가운데 이 내용이 더 그리지 않는 것(같은 이름의 다른 Do·안쪽에서 되짚는 이름이 있으면 남김, nested 를 모르면 남김) */
function goneForms(cj: CallJudged, kidPlans: readonly FormCallPlan[], nested: ReadonlySet<string> | null): string[] {
  if (nested === null) return [];
  const copied = new Set(cj.kids.filter((k) => kidPlans.some((p) => p.call === k.id)).map((k) => k.nameAt[0]));
  const names = new Set(cj.kids.filter((k) => copied.has(k.nameAt[0])).map((k) => k.name));
  const kept = new Set(cj.facts.items.flatMap((it) => (it.kind === "form" && !copied.has(it.nameAt[0]) ? [it.name] : [])));
  return [...names].filter((n) => !kept.has(n) && !nested.has(n));
}

/** 계획 걸음이 모으는 것 */
class PlanTotals {
  readonly counts = new Map<number, Partial<RedactCounts>>();
  readonly removedGlyphs: RemovedGlyph[] = [];
  readonly whole = emptyWhole();
  add(id: number, c: RedactCounts): void {
    const sum: Record<string, number> = { ...this.counts.get(id) };
    for (const [k, v] of Object.entries(c)) if (v !== 0) sum[k] = (sum[k] ?? 0) + v;
    this.counts.set(id, sum as Partial<RedactCounts>);
  }
  glyphs(cj: CallJudged, works: readonly AreaWork[]): void {
    const frames = new GlyphFrames(cj.call.read);
    for (const k of [...new Set(works.flatMap((w) => w.glyphs))].sort((a, b) => a - b)) {
      const g = cj.call.read.glyphs[k]!;
      this.removedGlyphs.push({ call: cj.call.id, glyph: k, box: judgeBox(judgeOf(g, frames.inkFrame(g))) });
    }
  }
}

/**
 * 호출 하나의 계획(아이들 계획이 plans, 아이들 marks 가 marked 에 이미 있다). 사본이 필요 없으면 null. 표시 내용을 건드렸으면(글자·그림을 빼거나 다시 쓰거나
 * marks 인 아이) marked 에 넣는다 — 감싼 대체 글 빼기(extra)는 marks 인 아이 Do 만(고침 1 I1)
 */
function planCall(ctx: PDFContext, cj: CallJudged, open: Areas, draws: ReadonlyMap<number, DrawVerdict>, plans: ReadonlyMap<number, FormCallPlan | null>, totals: PlanTotals, marked: Set<number>) {
  const { call, facts } = cj;
  const { works, whole, rewrites } = applyDraws(facts, open.map((a) => cj.byArea.get(a.id)!.work!), draws);
  const children = cj.kids.flatMap((k) => (plans.get(k.id) ? [plans.get(k.id)!] : []));
  const nested = nestedDrawNames(ctx, call.content, call.resources);
  const extra = cj.kids.filter((k) => marked.has(k.id)).map(doSpan);
  const got = collect(facts, call.content, works, cj.alt, nested, (n) => namedMcid(ctx, call.resources, n), rewrites.map((r) => r.item), extra);
  if (got === "unreadable") return "unreadable";
  open.forEach((a, i) => totals.add(a.id, countsOf(facts, works[i]!, draws, cj.byArea.get(a.id)!.altTexts, got.keptNames)));
  for (const [r, n] of Object.entries(whole)) totals.whole[r as RedactWholeReason] += n;
  totals.glyphs(cj, works);
  if (works.some((w) => w.glyphs.length + w.images.length > 0) || rewrites.length > 0 || extra.length > 0) marked.add(call.id);
  if (got.patches.length + rewrites.length + got.propertyRenames.length + children.length === 0) return null;
  const removedNames = [...new Set([...got.goneImageNames, ...goneForms(cj, children, nested)])].sort();
  return { call: call.id, patches: got.patches, rewrites, children, propertyRenames: got.propertyRenames, touchedMcids: got.touchedMcids, removedNames, removedImageNames: got.removedImageNames };
}

/**
 * 물러설 때 막을 상자: 쪽이 부른 폼 상자들 ∪ 폼 안 글자마다 판정 상자(호출 읽기의 행렬 — judgeOf) ∪ 대체 상자(D12 — formLimitBoxes 의 상자).
 * 고침 1 M1: 호출 읽기로 판정 상자를 얻을 수 있으니 더 막는 쪽으로 넓힌다(/FontBBox 가 1em 보다 높아도 그 띠에 걸친 영역이 막힌다). 나무 수준 form-limit
 * (과제 7 — 호출 읽기가 없다)은 쪽 읽기의 대체 상자만이라 그대로다
 */
function limitBoxes(calls: readonly CallJudged[]): Box[] {
  const boxes = calls.filter((cj) => cj.call.parent === 0).map((cj) => cj.call.box);
  for (const cj of calls) {
    const frames = new GlyphFrames(cj.call.read);
    for (const g of cj.call.read.glyphs) if (!g.inForm) boxes.push(judgeBox(judgeOf(g, frames.inkFrame(g))), fallbackGlyphBox(g));
  }
  return boxes;
}

/**
 * 둘째 걸음: open(쪽·폼 모두에서 막히지 않은 영역 id)의 합집합으로 호출마다 계획한다. 그림 판정은 호출 차례로 같은 예산(budget — 쪽과 나눔)을 쓴다.
 * 사본 수가 상한을 넘으면 { limit }(I9)
 */
export function planFormCalls(j: FormJudgement, open: ReadonlySet<number>, target: number, book: DecodeBook, budget: CopyBudget): FormPlanResult {
  const areas = j.areas.filter((a) => open.has(a.id));
  const draws = new Map(j.calls.map((cj) => [cj.call.id, judgeDraws(cj.call.items, areas, { target, call: cj.call.id, ownStart: Infinity }, book, budget)]));
  const plans = new Map<number, FormCallPlan | null>();
  const totals = new PlanTotals();
  const marked = new Set<number>();
  for (const cj of [...j.calls].reverse()) {
    const p = planCall(j.ctx, cj, areas, draws.get(cj.call.id)!, plans, totals, marked);
    if (p === "unreadable") return "unreadable";
    plans.set(cj.call.id, p);
  }
  if ([...plans.values()].filter((p) => p !== null).length > REDACT_FORM_COPIES_PER_PAGE) return { limit: limitBoxes(j.calls) };
  const top = j.calls.flatMap((cj) => (cj.call.parent === 0 && plans.get(cj.call.id) ? [plans.get(cj.call.id)!] : []));
  const removedGlyphs = totals.removedGlyphs.sort((a, b) => a.call - b.call || a.glyph - b.glyph);
  return { plans: top, counts: totals.counts, removedGlyphs, whole: totals.whole, marked };
}
