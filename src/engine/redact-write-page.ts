// 가리기 쓰기의 쪽 하나(5단계 B1 과제 6a 의 redact-write.ts 에서 나눔 — 5단계 B2 과제 6b). 차례: 내용 읽기 → 자원 보기 → planPageRedaction(셈과 같은 함수 —
// 그림 다시 쓰기·폼 사본, 과제 10 이 D34 의 모드 스위치를 지웠다) → 다시 쓸 그리기를 쪽 자원 사본에 쓰기(redact-image-write.ts) → 내용 패치 → 검은 상자 → 쪽 정리(redact-cleanup.ts)
// → 구조 트리 OBJR 바꾸기 목록(objSwaps — D18 ②: 그 쪽에 사본이 하나뿐이고 원래 그림이 그 쪽 자원에 남지 않으면 사본으로, 아니면 null = OBJR 을 뺀다)
// 과 MCR /Stm 바꾸기 목록(formSwaps — D18 ①, 과제 8c: 그 쪽에 폼 사본이 하나뿐이고 원래 폼을 그 쪽이 더 그리지 않으면 사본으로, 아니면 null = MCR 을 뺀다).
// 사본을 만들지 못한 그리기는 `Do` 를 지우고 셈을 "통째로 지움(decode-failed)"으로 옮긴다(원래 자료를 남기지 않는다 — 약속 17).
// 감쌀 수 없으면 /Contents·/Resources 를 되돌리고 그 쪽 영역을 모두 content-unbalanced 로 막는다.
import { PDFArray, PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import {
  addRewrite, emptyCounts, emptyPageFacts, redactAreaReport, type RedactBlockReason, type RedactPageReport, type RedactRewriteFacts,
} from "../core/redact-report.ts";
import { pageResources } from "./build-resource-graph.ts";
import { exact } from "./content-ops.ts";
import { EngineError } from "./errors.ts";
import type { GoneImage } from "./image-edit-write.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import type { FontReader } from "./line-font.ts";
import { resourceView, type ResourceView } from "./line-resources.ts";
import { cleanRedactedPage, stripImageExtras } from "./redact-cleanup.ts";
import type { GoneForm } from "./redact-form-cleanup.ts";
import { FormCopyFailed, writePageForms, type FormMcids, type FormSwap } from "./redact-form-write.ts";
import { drawnElsewhereSet } from "./image-draw-uses.ts";
import { writeImageRewrites, type ImageWriteDeps } from "./redact-image-write.ts";
import { sourceKey, type ImageNeed } from "./redact-image-plan.ts";
import { planPageRedaction, type ImageRewrite, type RedactPageInput, type RedactPagePlan } from "./redact-page.ts";
import type { RedactTarget } from "./redact-write.ts";
import { wrapAndAppend } from "./page-append.ts";
import { readPageContent, writePageContent, type PageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";
import { withDependents } from "./image-edit-masks.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 3단계 덧붙임이 시작하는 바이트(개정 1 I2): 꼬리 스트림의 이은 내용 안 시작 자리. 꼬리가 없거나 찾지 못하면 끝(모두 원래 부분 — 막는 쪽) */
export function ownStartOf(content: PageContent, tail: PDFRef | null): number {
  const part = tail === null ? undefined : content.parts.findLast((p) => p.raw === tail);
  return part?.start ?? content.bytes.length;
}

/** 검은 상자 연산(D16): 영역마다 `q 0 g x y w h re f Q` — 사용자 공간, 감싼 원래 내용 밖이라 CTM 은 단위 행렬 */
export function boxOps(boxes: readonly Box[]): string {
  return boxes.map(([x0, y0, x1, y1]) => `q 0 g ${exact(x0)} ${exact(y0)} ${exact(x1 - x0)} ${exact(y1 - y0)} re f Q`).join("\n");
}

/**
 * 패치를 쓰고 검은 상자를 덧붙인다. 감쌀 수 없으면 /Contents 를 쓰기 전 값으로 되돌리고 false. 상자 없이 패치·주석만 있는 계획은 셈과 파일이
 * 어긋나는 길이라(계획은 막히지 않은 영역에서만 둘 다 낸다) internal. export 는 시험용(계획으로는 일으킬 수 없는 길)
 */
export function paint(ctx: PDFContext, leaf: PDFDict, content: PageContent, plan: Pick<RedactPagePlan, "boxes" | "patches" | "annots">): boolean {
  if (plan.boxes.length === 0 && (plan.patches.length > 0 || plan.annots.length > 0)) throw new EngineError("internal", "검은 상자 없이 지울 것이 있는 가리기 계획");
  if (plan.boxes.length === 0) return true;
  const before = leaf.get(N("Contents"));
  writePageContent(ctx, leaf, content, plan.patches);
  if (wrapAndAppend(ctx, leaf, () => boxOps(plan.boxes))) return true;
  if (before === undefined) leaf.delete(N("Contents"));
  else leaf.set(N("Contents"), before);
  return false;
}

/** 자원 보기. 글꼴·폼을 읽다 던지면 null(그 쪽을 읽지 못한 것으로 막는다) */
async function viewOf(ctx: PDFContext, resources: PDFDict | undefined, reader: FontReader): Promise<ResourceView | null> {
  try {
    return await resourceView(ctx, resources, reader);
  } catch {
    return null;
  }
}

/** 쪽의 계획 입력과 내용. 내용·자원을 읽지 못하면 null(content-unreadable) */
export async function pageInput(ctx: PDFContext, reader: FontReader, t: RedactTarget, target: number): Promise<{ input: RedactPageInput; content: PageContent } | null> {
  const content = readPageContent(ctx, t.leaf);
  const resources = pageResources(ctx, t.leaf);
  const res = content === null ? null : await viewOf(ctx, resources, reader);
  if (content === null || res === null) return null;
  const annots = lookupAs(ctx, t.leaf.get(N("Annots")), PDFArray);
  const input = { ctx, content: content.bytes, resources, res, annots, areas: t.areas, ownStart: ownStartOf(content, t.tail), rotation: t.rotation, target };
  return { input, content };
}

/** 구조 트리 OBJR 바꾸기 하나(build-structure-swaps.ts): 쪽 page 에서 원래 그림 from 을 가리키는 OBJR 의 /Obj 를 to 로(null 이면 그 OBJR 을 뺀다) */
export interface ObjSwap { readonly page: PDFRef; readonly from: PDFRef; readonly to: PDFRef | null }

export interface PageWrite {
  readonly report: RedactPageReport;
  readonly plan: RedactPagePlan | null;
  readonly removedAnnots: readonly PDFRef[];
  readonly gone: readonly GoneImage[];
  readonly objSwaps: readonly ObjSwap[];
  /** 이 쪽에 건 다시 쓴 그림 사본(그림 — 마스크 사본은 빼고, 폼 사본 안 것 포함) */
  readonly copies: readonly PDFRef[];
  /** 사본을 뜬 원래 폼(둘째 걸음·formObjectsKept — 과제 8b) */
  readonly goneForms: readonly GoneForm[];
  /** 구조 트리 MCR /Stm 바꾸기(과제 8c — D18 ①: formSwapsOf 가 정한 사본 또는 null)와 사본마다의 구조 재료 */
  readonly formSwaps: readonly ObjSwap[];
  readonly formMcids: readonly FormMcids[];
}

const NOTHING = { removedAnnots: [], gone: [], objSwaps: [], copies: [], goneForms: [], formSwaps: [], formMcids: [] } as const;

export const blockedWrite = (t: RedactTarget, reason: RedactBlockReason): PageWrite => ({
  report: { page: t.page, areas: t.areas.map((a) => redactAreaReport(a.id, reason, emptyCounts())), pageBlocked: reason, extrasRemoved: [], ...emptyPageFacts() },
  plan: null, ...NOTHING,
});

/**
 * D18 ② 의 판정(과제 6c): 원래 그림마다 이 쪽의 사본이 하나뿐이고, 정리 뒤 이 쪽 /XObject 에 원래 그림을 가리키는 이름이 남지 않으면 그 사본, 아니면 null.
 * 남은 이름은 남은 그리기(또는 쓰지 않는 이름) — 어느 쪽이든 OBJR 이 어느 그리기를 뜻하는지 정할 수 없어 뺀다(더 지우는 쪽)
 */
function objSwapsOf(ctx: PDFContext, t: RedactTarget, swaps: readonly { from: PDFRef; to: PDFRef }[]): ObjSwap[] {
  const byFrom = new Map<PDFRef, Set<PDFRef>>();
  for (const s of swaps) byFrom.set(s.from, (byFrom.get(s.from) ?? new Set()).add(s.to));
  const xobjects = lookupAs(ctx, pageResources(ctx, t.leaf)?.get(N("XObject")), PDFDict);
  const left = new Set(xobjects?.values().map((v) => ctx.lookup(v)) ?? []);
  return [...byFrom].map(([from, tos]) => ({ page: t.ref, from, to: tos.size === 1 && !left.has(ctx.lookup(from)) ? [...tos][0]! : null }));
}

/**
 * D18 ① 의 판정(과제 8c — 8b 검토 M5): 원래 폼마다 이 쪽의 사본(안쪽 사본 포함)이 하나뿐이고, 칠한 뒤 이 쪽 내용(폼·Type3 글리프 안까지)이 원래 폼을
 * 더 그리지 않으면 그 사본, 아니면 null(MCR 을 뺀다 — 어느 그리기를 뜻하는지 정할 수 없다). 쪽을 다 읽지 못하면 남은 것으로 본다(null — 더 지우는 쪽)
 */
function formSwapsOf(ctx: PDFContext, t: RedactTarget, swaps: readonly FormSwap[]): ObjSwap[] {
  if (swaps.length === 0) return [];
  const byFrom = new Map<PDFRef, Set<PDFRef>>();
  for (const s of swaps) byFrom.set(s.from, (byFrom.get(s.from) ?? new Set()).add(s.to));
  const originals = new Set([...byFrom.keys()].flatMap((r) => lookupAs(ctx, r, PDFStream) ?? []));
  const left = drawnElsewhereSet(ctx, originals, [{ leaf: t.leaf, skip: new Set() }]);
  return [...byFrom].map(([from, tos]) => {
    const original = lookupAs(ctx, from, PDFStream);
    return { page: t.ref, from, to: tos.size === 1 && original !== undefined && !left.has(original) ? [...tos][0]! : null };
  });
}

/** 사본을 못 만든 그리기를 셈에서 일부 지움 → 통째로 지움(decode-failed)으로 옮긴다. 영역은 rect 객체로 찾는다(ImageRewrite.areas 는 입력 rect 그대로) */
function demote(report: RedactPagePlan["report"], t: RedactTarget, failed: readonly ImageRewrite[]): RedactPagePlan["report"] {
  if (failed.length === 0) return report;
  const areas = report.areas.map((a) => ({ ...a, counts: { ...a.counts } }));
  for (const r of failed) {
    for (const box of r.areas) {
      const k = t.areas.findIndex((a) => a.rect === box);
      if (k < 0) throw new EngineError("internal", "다시 쓸 그리기의 영역을 찾지 못함");
      areas[k]!.counts.imagesPartial--;
      areas[k]!.counts.imagesWhole++;
    }
  }
  return { ...report, areas, whole: { ...report.whole, "decode-failed": report.whole["decode-failed"] + failed.length } };
}

/**
 * 다시 쓸 그리기와 폼 사본(과제 8b)을 쪽 자원 사본에 쓰고, 합친 패치·사실·실패를 준다. 둘 다 없으면 쪽을 건드리지 않는다(약속 16-③).
 * 폼 사본을 안전하게 만들 수 없으면 FormCopyFailed 를 그대로 던진다(부르는 쪽이 자원을 되돌리고 쪽을 막는다)
 */
async function rewritesOf(ctx: PDFContext, t: RedactTarget, input: RedactPageInput, content: PageContent, plan: RedactPagePlan, deps: ImageWriteDeps) {
  if (plan.rewrites.length === 0 && plan.forms.length === 0) {
    return { patches: plan.patches, facts: null as RedactRewriteFacts | null, failed: [] as readonly ImageRewrite[], loaderFailed: false, swaps: [] as readonly { from: PDFRef; to: PDFRef }[], forms: null };
  }
  const resources = pageResources(ctx, t.leaf)?.clone(ctx) ?? ctx.obj({});
  t.leaf.set(N("Resources"), resources);
  const w = await writeImageRewrites(ctx, { resources, content: content.bytes }, plan.rewrites, deps);
  const forms = await writePageForms(ctx, t.ref, input, plan, resources, deps);
  const gone = w.failed.map((r) => tokenPatch(content.bytes, r.draw[0], r.draw[1], ""));
  const patches = [...plan.patches, ...w.patches, ...gone, ...(forms?.namePatches ?? [])].sort((a, b) => a.start - b.start);
  const facts = forms === null ? w.facts : addRewrite(w.facts, forms.images.facts);
  return { patches, facts, failed: [...w.failed, ...(forms?.images.failed ?? [])], loaderFailed: w.loaderFailed || forms?.images.loaderFailed === true, swaps: w.swaps, forms };
}

/** 쓰기 전 /Resources 로 되돌린다 */
function restoreResources(leaf: PDFDict, before: ReturnType<PDFDict["get"]>): void {
  if (before === undefined) leaf.delete(N("Resources"));
  else leaf.set(N("Resources"), before);
}

/** 그림·폼 사본을 쓴다. 폼 사본을 안전하게 만들 수 없으면 null(자원은 되돌렸다 — 쪽을 막는다) */
async function tryRewrites(ctx: PDFContext, t: RedactTarget, input: RedactPageInput, content: PageContent, plan: RedactPagePlan, deps: ImageWriteDeps) {
  const before = t.leaf.get(N("Resources"));
  try {
    return await rewritesOf(ctx, t, input, content, plan, deps);
  } catch (e) {
    if (!(e instanceof FormCopyFailed)) throw e;
    restoreResources(t.leaf, before);
    return null;
  }
}

/** 쪽 하나: 계획을 세워 쓰고 정리한다. needs = 이 쪽의 풀 그림(풀개 불러오기 실패를 쪽 보고에 단다 — M8). 쓴 것이 있으면 plan 을 함께 준다 */
export async function writePage(ctx: PDFContext, reader: FontReader, t: RedactTarget, target: number, needs: readonly ImageNeed[], deps: ImageWriteDeps): Promise<PageWrite> {
  const prepared = await pageInput(ctx, reader, t, target);
  if (prepared === null) return blockedWrite(t, "content-unreadable");
  const { input, content } = prepared;
  const plan = planPageRedaction(input, deps.book);
  const resourcesBefore = t.leaf.get(N("Resources"));
  const w = await tryRewrites(ctx, t, input, content, plan, deps);
  if (w === null) return blockedWrite(t, "content-unreadable"); // 폼 사본을 안전하게 만들 수 없음 — 원래 폼 내용을 남기지 않게 막는다
  if (!paint(ctx, t.leaf, content, { ...plan, patches: w.patches })) {
    restoreResources(t.leaf, resourcesBefore);
    return blockedWrite(t, "content-unbalanced");
  }
  const loaderFailed = w.loaderFailed || needs.some((n) => { const o = deps.book.get(sourceKey(n.source)); return o !== undefined && !o.ok && o.loader === true; });
  const base = demote(plan.report, t, w.failed);
  const report = { page: t.page, ...base, rewrite: w.facts ?? base.rewrite, loaderFailed };
  if (plan.boxes.length === 0) return { report: { ...report, extrasRemoved: [] }, plan: null, ...NOTHING };
  const c = cleanRedactedPage(ctx, t.leaf, plan);
  const formGone = withDependents(ctx, w.forms?.goneImages ?? []); // 딸린 그림(/Alternates 포함)은 지우기 전에 모은다(과제 12 앞 고침 — 검토 I2)
  stripImageExtras(formGone); // 폼 안에서 지운 그림(칠하기 성공 뒤에만 — 8b 검토 M1)
  const copies = [...new Set([...w.swaps.map((s) => s.to), ...(w.forms?.images.copies ?? [])])];
  const f = w.forms;
  return {
    report: { ...report, extrasRemoved: c.extrasRemoved }, plan, removedAnnots: c.removedAnnots, gone: [...c.gone, ...formGone], objSwaps: objSwapsOf(ctx, t, w.swaps), copies,
    goneForms: f?.goneForms ?? [], formSwaps: formSwapsOf(ctx, t, f?.swaps ?? []), formMcids: f?.formMcids ?? [],
  };
}
