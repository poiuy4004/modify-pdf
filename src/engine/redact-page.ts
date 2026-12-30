// 한 쪽의 가리기 계획(5단계 B1 과제 5 — 스펙 6.3, 계획 D9~D16·D26, 개정 1 I5·C1·D29·M6·M7·M11. 5단계 B2 과제 6a — D3·D21·D34). 적용 때의 셈(확인 창)과
// 내려받기·미리보기 만들기가 **같은 이 함수**를 쓴다. 차례: 훑기(redact-survey.ts surveyPage — 글자 읽기·쪽 훑기·글자 고르기·쪽 막음) → 영역마다 판정
// (redact-page-judge.ts — 모든 까닭) → 영역별 대체 글 셈 → 안 막힌 영역들로 그림 판정(redact-image-plan.ts judgeDraws — 풀기 결과는 책에서만, 동기) →
// 안 막힌 영역의 합집합으로 패치(찍기 다시 쓰기·그림 Do·인라인 BI~EI 지움·칠하기 `n`·sh 지움·대체 글) → 주석 → 셈. 다시 쓸 그리기는 rewrites 로 넘긴다(쓰기는 redact-image-write.ts — 과제 6b).
// 막힌 영역은 아무것도 지우지 않고 검은 상자도 없다(약속 17). 단 다른(안 막힌) 영역이 같은 글자·그림·주석을 지우면 그것은 지워진다.
// 쪽 전체를 막는 경우: 내용을 읽지 못함·훑지 못함 → content-unreadable, 과제 2 의 쪽 막음(glyph-*), 찍기를 다시 쓸 수 없음(M11)·대체 글 사전을
// 다시 쓸 수 없음·패치가 겹침(방어) → content-unreadable. 쪽 막음이면 패치·주석·상자가 하나도 없다.
// 5단계 B2 과제 8a(D12·D16·D29, I9): 폼 호출 안의 판정·계획은 redact-form-plan.ts 가 하고, 여기서는 그 까닭·셈을 쪽 것과 합친다.
// 계획 forms = 사본이 필요한 쪽 수준 호출의 계획. 사본 수 상한을 넘으면 폼 사본 없이 다시 계획한다(겹치는 영역만 form-limit). 모으기는 redact-collect.ts.
// 과제 10 이 D34 의 중간 상태 스위치(RedactPageInput.mode)를 지웠다 — 셈과 쓰기가 늘 같은 길(그림 다시 쓰기·폼 사본)이다.
import type { PDFArray, PDFContext, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "../core/coords.ts";
import { REDACT_COPY_SAMPLE_BYTES_PER_PAGE, REDACT_IMAGE_COPIES_PER_PAGE } from "../core/redact-limits.ts";
import {
  emptyCounts, emptyPageFacts, emptyWhole, redactAreaReport,
  type RedactBlockReason, type RedactCounts, type RedactPageReport, type RedactWholeReason,
} from "../core/redact-report.ts";
import type { Patch } from "./line-patch.ts";
import type { ResourceView } from "./line-resources.ts";
import type { GlyphPickResult } from "./redact-glyphs.ts";
import { nestedDrawNames } from "./image-edit-names.ts";
import { applyDraws, collect, countsOf, namedMcid, propertyNames } from "./redact-collect.ts";
import { planFormCalls, type FormCallPlan, type FormPlanResult } from "./redact-form-plan.ts";
import type { FormCall } from "./redact-form-read.ts";
import { CopyBudget, judgeDraws, type DecodeBook, type ImageSource } from "./redact-image-plan.ts";
import { altTextPatches, type AltTextOptions, type PropertyRename } from "./redact-marked.ts";
import { fallbackForms, pageForms, type PageForms } from "./redact-page-forms.ts";
import { goneDependentNames } from "./image-edit-masks.ts";
import { judgeArea, mergeReasons, touchedRanges, type AreaWork, type PageFacts } from "./redact-page-judge.ts";
import { collectRemoved, NO_REMOVED, type RemovedGlyphs } from "./redact-removed-runs.ts";
import { surveyPage, type PageSurvey } from "./redact-survey.ts";

export { collect };
export type { Collected } from "./redact-collect.ts";

export interface RedactArea { readonly id: number; readonly rect: Box /* 사용자 공간 */ }
/**
 * 다시 쓸 그리기 하나(쓰기는 과제 6b·6c). item = 훑은 항목 색인, draw = 그리기 연산 자리(쓰기에 실패하면 지운다 — 과제 6b), nameAt = XObject `Do` 의 이름 자리,
 * inline = 인라인 BI~EI 자리와 헤더 사전 내용 자리(과제 6c — 다시 쓴 인라인이 헤더를 허용 목록으로 옮긴다), areas = 걸친 안 막힌 영역(입력 areas 의 rect 와 같은 객체)
 */
export interface ImageRewrite {
  readonly item: number;
  readonly draw: readonly [number, number];
  readonly source: ImageSource;
  readonly nameAt: readonly [number, number] | null;
  readonly inline: { readonly span: readonly [number, number]; readonly header: readonly [number, number] } | null;
  readonly ctm: Matrix;
  readonly areas: readonly Box[];
}
export interface RedactPagePlan {
  readonly report: Omit<RedactPageReport, "page" | "extrasRemoved">;
  /** 쪽 내용(이은 전체) 기준, 겹치지 않음 — 막힌 영역의 것은 없음 */
  readonly patches: readonly Patch[];
  /** 그 쪽 /Annots 에서 뺄 것 */
  readonly annots: readonly PDFRef[];
  /** 그 쪽 자원에서 더 그리지 않을 그림 이름(같은 이름의 다른 Do 가 이 쪽에 남으면 빼지 않음 — 지운 그림의 원래 마스크를 가리키는 그리지 않는 이름 포함) */
  readonly goneImageNames: readonly string[];
  /** 그리기를 하나라도 지운 모든 그림 이름(남든 안 남든 — 과제 6 이 그 그림의 /Alternates·/OPI·/Metadata 를 뺀다, 개정 1 M8) */
  readonly removedImageNames: readonly string[];
  /** 쪽 자원 사본의 /Properties 에 넣을 복제(from 사전에서 dropKeys 를 뺀 것을 to 이름으로) */
  readonly propertyRenames: readonly PropertyRename[];
  /** 검은 상자(적용되고 막히지 않은 영역) */
  readonly boxes: readonly Box[];
  /** 뺀 글자·지운(다시 쓴) 그림을 감싼 묶음의 MCID(이 쪽 — 그 MCID 를 아이로 가진 구조 요소의 대체 글을 뺀다, 개정 1 I13/D13′) */
  readonly touchedMcids: readonly number[];
  /** 다시 쓸 그리기(내용 차례) */
  readonly rewrites: readonly ImageRewrite[];
  /** 통째로 지운 그리기의 까닭별 수(그리기 단위 — report.whole 과 같은 값, 폼 안 것 포함) */
  readonly whole: Readonly<Record<RedactWholeReason, number>>;
  /** 사본이 필요한 쪽 수준 폼 호출의 계획(상한으로 물러서면 빈 목록) */
  readonly forms: readonly FormCallPlan[];
  /** forms 가 가리키는 호출 나무(FormTree.calls — 사본 쓰기가 호출 내용·자원·이름 자리를 읽는다, 과제 8b). forms 가 비면 빈 목록 */
  readonly formCalls: readonly FormCall[];
  /** 막히지 않은 영역이 뺀 글자(쪽 읽기 글자 번호 — 폼 안 글자 포함)와 그 쪽 읽기·회전(남은 곳 찾기의 재료 — 5단계 B3 과제 4, redact-removed-runs.ts) */
  readonly removed: RemovedGlyphs;
}
export interface RedactPageInput {
  readonly ctx: PDFContext;
  readonly content: Uint8Array;
  readonly resources: PDFDict | undefined;
  /** 결과 문서 ctx 에서 resourceView 로 미리 만든 자원 보기(개정 1 I5 — 이 함수는 동기) */
  readonly res: ResourceView;
  readonly annots: PDFArray | undefined;
  readonly areas: readonly RedactArea[];
  /** 3단계 개체 덧붙임이 시작하는 바이트(개정 1 I2) — 없으면 content.length */
  readonly ownStart: number;
  /** 쪽 /Rotate(NoRotate 주석의 돌린 상자 — M7). 주지 않으면 모든 회전을 본다 */
  readonly rotation?: number;
  /** 쓰기 대상 차례(인라인 그림 출처 열쇠 — 개정 1 I4/D31) */
  readonly target: number;
}

/** 모든 영역이 같은 까닭으로 막힌 계획(패치·주석·상자 없음) */
function blockedPlan(areas: readonly RedactArea[], reason: RedactBlockReason | null): RedactPagePlan {
  const report = { areas: areas.map((a) => redactAreaReport(a.id, reason, emptyCounts())), pageBlocked: reason, ...emptyPageFacts() };
  return { report, patches: [], annots: [], goneImageNames: [], removedImageNames: [], propertyRenames: [], boxes: [], touchedMcids: [], rewrites: [], whole: report.whole, forms: [], formCalls: [], removed: NO_REMOVED };
}

interface Judged { readonly area: RedactArea; readonly reasons: readonly RedactBlockReason[]; readonly work: AreaWork | null; readonly altTexts: number }

/**
 * 영역마다 판정하고(모든 까닭 — D21), 안 막힌 영역은 대체 글을 다시 쓸 수 있는지까지 본다(못 쓰면 그 영역을 막는다).
 * 폼 쪽 까닭을 D29 차례로 합치고(과제 8a), 사본을 그릴 폼 Do 도 손댄 범위로 본다
 */
function judgeAll(f: PageFacts, input: RedactPageInput, picks: GlyphPickResult, alt: AltTextOptions, forms: PageForms): Judged[] {
  return input.areas.map((area) => {
    const side = forms.side(area);
    const j = judgeArea(f, area.rect, picks.byArea.get(area.id)!, side);
    const reasons = mergeReasons(j.reasons, forms.reasons(area));
    if (j.work === null || reasons.length > 0) return { area, reasons, work: null, altTexts: 0 };
    const r = altTextPatches(input.content, f.items, [...touchedRanges(f, j.work.glyphs, [...j.work.images, ...j.work.partial]), ...side.touched], alt);
    if (r === "unreadable") return { area, reasons: ["content-unreadable" as const], work: null, altTexts: 0 };
    return { area, reasons: [], work: j.work, altTexts: r.count };
  });
}

/** 영역 셈 두 개(쪽 + 폼 안)의 합 */
function addCounts(a: RedactCounts, b: Partial<RedactCounts> | undefined): RedactCounts {
  if (b === undefined) return a;
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + (v ?? 0);
  return out as unknown as RedactCounts;
}

/** 통째로 지운 까닭별 수의 합 */
function addWhole(a: Record<RedactWholeReason, number>, b: Readonly<Record<RedactWholeReason, number>> | undefined): Record<RedactWholeReason, number> {
  for (const [k, v] of Object.entries(b ?? {})) a[k as RedactWholeReason] += v;
  return a;
}

/** 폼 쪽 계획(둘째 걸음). 물러섬(판정 없음)이면 null */
function formPlansOf(forms: PageForms, judged: readonly Judged[], input: RedactPageInput, book: DecodeBook, budget: CopyBudget): FormPlanResult | null {
  if (forms.judgement === null) return null;
  const open = new Set(judged.flatMap((j) => (j.work === null ? [] : [j.area.id])));
  return planFormCalls(forms.judgement, open, input.target, book, budget);
}

/** 한 쪽의 가리기 계획(스펙 6.3 — 셈과 만들기가 함께 쓴다). book = 이 쪽의 redactNeeds 출처를 푼 결과(D3) */
export function planPageRedaction(input: RedactPageInput, book: DecodeBook): RedactPagePlan {
  const { areas } = input;
  if (areas.length === 0) return blockedPlan(areas, null);
  const s = surveyPage(input);
  if ("blocked" in s) return blockedPlan(areas, s.blocked);
  const first = planWith(input, book, s, pageForms(input, s));
  // 사본 수 상한(I9): 폼 사본 없이 물러서 다시 계획한다(겹치는 영역만 form-limit, 예산도 새로)
  return "limit" in first ? (planWith(input, book, s, fallbackForms(input, s.facts, first.limit)) as RedactPagePlan) : first;
}

/** 폼 쪽(forms)을 정한 뒤의 계획. 폼 사본 수가 상한을 넘으면 { limit } */
function planWith(input: RedactPageInput, book: DecodeBook, s: PageSurvey, forms: PageForms): RedactPagePlan | { readonly limit: readonly Box[] } {
  const { ctx, content, resources, areas } = input;
  const f = s.facts;
  const alt: AltTextOptions = { propsMarked: f.propsMarked, taken: propertyNames(ctx, resources) };
  const judged = judgeAll(f, input, s.picks, alt, forms);
  const budget = new CopyBudget(REDACT_IMAGE_COPIES_PER_PAGE, REDACT_COPY_SAMPLE_BYTES_PER_PAGE);
  const fp = formPlansOf(forms, judged, input, book, budget);
  if (fp === "unreadable") return blockedPlan(areas, "content-unreadable");
  if (fp !== null && "limit" in fp) return fp;
  const open = judged.flatMap((j) => (j.work === null ? [] : [{ id: j.area.id, rect: j.area.rect, work: j.work }]));
  const draws = judgeDraws(f.items, open, { target: input.target, call: 0, ownStart: input.ownStart }, book, budget);
  const { works, whole, rewrites } = applyDraws(f, open.map((o) => o.work), draws);
  const workOf = new Map(open.map((o, k) => [o.id, works[k]!]));
  const plans = fp?.plans ?? [];
  const calls = forms.judgement?.calls ?? [];
  // 감싼 대체 글·MCID 는 표시 내용을 건드린(marks) 쪽 수준 호출의 Do 만 — 칠하기·sh 만 지운 폼은 쪽에 직접 둔 칠하기처럼 손대지 않은 것(고침 1 I1)
  const extra = plans.filter((p) => fp?.marked.has(p.call)).map((p) => calls.find((cj) => cj.call.id === p.call)!.call).map((c): readonly [number, number] => [c.doStart, c.doEnd]);
  const nested = nestedDrawNames(ctx, content, resources);
  const got = collect(f, content, works, alt, nested, (name) => namedMcid(ctx, resources, name), rewrites.map((r) => r.item), extra);
  if (got === "unreadable") return blockedPlan(areas, "content-unreadable");
  const report = {
    areas: judged.map((j) => {
      const w = workOf.get(j.area.id);
      const counts = w === undefined ? emptyCounts() : addCounts(countsOf(f, w, draws, j.altTexts, got.keptNames), fp?.counts.get(j.area.id));
      return { ...redactAreaReport(j.area.id, j.reasons[0] ?? null, counts), reasons: j.reasons };
    }),
    pageBlocked: null,
    ...emptyPageFacts(),
    whole: addWhole(whole, fp?.whole),
  };
  const boxes = judged.flatMap((j) => (j.work === null ? [] : [j.area.rect]));
  const { patches, annots, removedImageNames, propertyRenames, touchedMcids } = got;
  // 첫 걸음에 지운(다시 쓴) 그림의 딸린 그림(마스크·대체 그림)을 가리키는 그리지 않는 이름도 뺀다(과제 12 앞 고침 — image-edit-masks.ts)
  const goneImageNames = [...got.goneImageNames, ...goneDependentNames(ctx, resources, removedImageNames, got.keptNames, nested)];
  const removed = collectRemoved(f.read, input.rotation, works, fp?.removedGlyphs ?? [], calls.map((cj) => cj.call));
  return { report, patches, annots, goneImageNames, removedImageNames, propertyRenames, boxes, touchedMcids, rewrites, whole: report.whole, forms: plans, formCalls: plans.length === 0 ? [] : calls.map((cj) => cj.call), removed };
}
