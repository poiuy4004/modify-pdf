// 가리기 쓰기(5단계 B1 과제 6a — 스펙 6.1·6.3, 계획 D4·D10′·D16·D17, 개정 1 I2·I3·I5·M1). 저장·subset 미리보기의 다시 쓰기(build.ts rewritePipeline)가
// 개체 써넣기와 글꼴·그림 넣기(pdf.flush) 뒤·딸린 것 정리와 쓸기 앞에 부른다 — 3단계 글상자 글꼴과 새 그림이 ctx 에 있어야 읽고 지울 수 있다.
// 5단계 B2 과제 6b: 두 걸음(D3) — 모든 대상 쪽을 먼저 훑어 일부만 걸친 원래 그림을 모으고(redactNeeds), 그것들을 풀어 책을 만든 뒤(redact-image-decode.ts),
// 쪽마다 쓴다(redact-write-page.ts: 내용 읽기 → 자원 보기 → planPageRedaction(셈과 같은 함수) → 그림 사본 → 내용 패치 → 검은 상자(사용자 공간 —
// UserUnit 은 곱하지 않는다)). 감쌀 수 없으면 패치를 되돌리고 그 쪽 영역을 모두 content-unbalanced 로 막는다(조용히 일부만 지우지 않는다 — 약속 17).
// 내용을 쓴 쪽은 이어서 정리한다(redact-cleanup.ts: 그림 이름 첫 걸음·대체 판, /Properties 복제, /Annots 사본, 쪽 딸린 자료).
// 문서 전체 그림 이름 정리(dropGoneImages)와 남은 그림 수(keptCount)는 모든 쪽을 쓴 뒤 build.ts 가 goneImages 로 한다.
// 5단계 B2 과제 8b: 폼 사본(redact-form-write.ts — 쪽 쓰기 안)과 원래 폼의 둘째 걸음(dropGoneForms·formKeptCount — build.ts 가 goneForms 로).
// 딸린 것 정리(주석 짝·양식 칸·구조 트리·XFA)는 build-dependents.ts 가 이 결과(removedAnnots·goneImages·written 의 touchedMcids·objSwaps·copies)로 한다(과제 6c).
// 약속: mode "report" 도 apply 와 똑같이 문서를 고친다(내용 패치·검은 상자·쪽 정리 — 나눠 쓰는 그림의 대체 판 삭제 포함). 그래서 report 는
// **버릴 사본에서만** 부른다(과제 7 redact-plan 도 세션의 살아 있는 문서가 아니라 다시 연 사본으로 — 과제 6b 검토 Minor 5).
import { PDFPageLeaf } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { Box, Rotation } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { pageRectToUser } from "../core/redact-geometry.ts";
import { REDACT_DECODE_RUN_BYTES } from "../core/redact-limits.ts";
import type { RedactPageReport } from "../core/redact-report.ts";
import type { RemovedLine } from "../core/remnant-text.ts";
import { hasApplied, isRedactionList, type Redaction } from "../core/redactions.ts";
import { EngineError, MALFORMED_REQUEST_TEXT, type RedactFault } from "./errors.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { createFontReader, type FontReader } from "./line-font.ts";
import { uniqueGone } from "./image-edit-cleanup.ts";
import { stripImageExtras } from "./redact-cleanup.ts";
import type { GoneImage } from "./image-edit-write.ts";
import { pageGeometry } from "./page-geometry.ts";
import { decodeNeeds, resolveInline, resolveRef, type ImageResolve, type ResolvedImage, type SourceKeys } from "./redact-image-decode.ts";
import { mergeNeeds, sourceKey, type ImageNeed } from "./redact-image-plan.ts";
import { SampleCache, type RedactImageStore } from "./redact-image-store.ts";
import type { ImageWriteDeps } from "./redact-image-write.ts";
import type { RedactArea, RedactPagePlan } from "./redact-page.ts";
import type { GoneForm } from "./redact-form-cleanup.ts";
import { withDependents } from "./image-edit-masks.ts";
import type { FormMcids } from "./redact-form-write.ts";
import { removedLinesOfWrites } from "./redact-removed-runs.ts";
import { redactNeedsAndCalls } from "./redact-survey.ts";
import { pageInput, writePage, type ObjSwap } from "./redact-write-page.ts";

export { boxOps, ownStartOf, paint } from "./redact-write-page.ts";

/** 적용된 영역이 있는 결과 쪽 하나. areas 는 사용자 공간(상자 원점을 더함 — M1) */
export interface RedactTarget {
  readonly page: PageId;
  readonly leaf: PDFDict;
  readonly ref: PDFRef;
  /** 쪽 상자(pageGeometry(leaf).box — object-targets.ts 와 같은 규칙) */
  readonly box: Box;
  readonly rotation: Rotation;
  /** 개체 써넣기가 덧붙인 꼬리 스트림(그 쪽 /Contents 의 마지막 원소 — 개정 1 I2). 개체를 쓰지 않은 쪽이면 null */
  readonly tail: PDFRef | null;
  readonly areas: readonly RedactArea[];
}
/** 내용을 쓴 쪽과 그 계획(딸린 것 정리 — 과제 6c 가 쓴다), 그 쪽에서 그리기를 지운(다시 쓴) 그림(구조 트리 OBJR 을 쪽으로 좁혀 뺀다 — 과제 8c, 6c 재검토 N1) */
export interface RedactPageWrite { readonly target: RedactTarget; readonly plan: RedactPagePlan; readonly gone: readonly GoneImage[] }
export interface RedactWriteResult {
  readonly reports: readonly RedactPageReport[];
  readonly written: readonly RedactPageWrite[];
  /** 그 쪽 /Annots 사본에서 뺀 주석(중복 없음) */
  readonly removedAnnots: readonly PDFRef[];
  /** 그리기를 지운 그림 객체(중복 없음 — 문서 전체 이름 정리·남은 수 셈). 그 그림들의 딸린 그림(/SMask·/Mask·/Alternates — 재귀)도 maskOf 와 함께 든다(image-edit-masks.ts) */
  readonly goneImages: readonly GoneImage[];
  /** 구조 트리 OBJR 바꾸기(쪽마다 — 과제 6c, D18 ②) */
  readonly objSwaps: readonly ObjSwap[];
  /** 다시 쓴 그림 사본(중복 없음 — OBJR 이 가리키지 않게 된 사본의 /StructParent 를 뺀다, 과제 5 N2) */
  readonly copies: readonly PDFRef[];
  /** 사본을 뜬 원래 폼(중복 없음 — 둘째 걸음 dropGoneForms·formObjectsKept, 과제 8b) */
  readonly goneForms: readonly GoneForm[];
  /** 폼 사본의 구조 재료(쪽마다 — 과제 8c 의 MCR /Stm 바꾸기(to null 이면 뺀다)·폼 MCID 대체 글·사본 /StructParents) */
  readonly formSwaps: readonly ObjSwap[];
  readonly formMcids: readonly FormMcids[];
  /** 막히지 않은 영역에서 실제로 뺀 글자의 글(쪽 차례로 이은 줄의 조각들)과 대응표 없어 뺀 글자 수(남은 곳 찾기 — 5단계 B3 과제 4, D2). 엔진·세션 메모리에만 둔다. report 갈래만 — apply 는 빈 값 */
  readonly removedLines: readonly RemovedLine[];
  readonly unmapped: number;
}

/** 선반 없이 다시 쓸 때(정규화본): 적용된 영역이 있으면 엔진의 잘못(개정 1 I5) */
export function requireNoRedactions(state: DocState): void {
  if (hasApplied(state)) throw new EngineError("internal", "가리기를 쓸 선반이 없습니다");
}

/** 그 쪽 영역 목록의 꼴(배열·영역마다 isRedaction·id 오름차순·쪽당 상한). 어긋나면 화면이 보낸 상태가 잘못이다(MALFORMED) */
function checkedAreas(state: DocState, page: PageId): readonly Redaction[] {
  if (typeof state.redactions !== "object" || state.redactions === null) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  if (!Object.hasOwn(state.redactions, page)) return [];
  const list: unknown = state.redactions[page];
  if (!isRedactionList(list)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return list;
}

/**
 * refs[i] 는 상태 order[i] 쪽의 결과 쪽 객체(objectTargets 와 같은 짝 — 개정 1 I3). 적용된 영역이 있는 쪽만 대상이 된다.
 * tails: 결과 쪽 ref → 개체 써넣기의 꼬리 스트림(draw-objects.ts writePageObjects 가 채운다)
 */
export function redactTargets(ctx: PDFContext, refs: readonly PDFRef[], order: readonly PageId[], state: DocState, tails: ReadonlyMap<PDFRef, PDFRef>): RedactTarget[] {
  if (refs.length !== order.length) throw new EngineError("internal", "결과 쪽 수가 상태와 다릅니다");
  if (new Set(refs).size !== refs.length) throw new EngineError("internal", "결과의 두 쪽이 같은 쪽 객체를 가리킵니다");
  const out: RedactTarget[] = [];
  order.forEach((page, i) => {
    const applied = checkedAreas(state, page).filter((r) => r.applied);
    if (applied.length === 0) return;
    const ref = refs[i]!;
    const leaf = ctx.lookup(ref);
    if (!(leaf instanceof PDFPageLeaf)) throw new EngineError("internal", "결과 쪽 객체가 쪽이 아닙니다");
    const { box, rotation } = pageGeometry(leaf);
    out.push({ page, leaf, ref, box, rotation, tail: tails.get(ref) ?? null, areas: applied.map((r) => ({ id: r.id, rect: pageRectToUser(r.rect, box) })) });
  });
  return out;
}

/** 막힌 영역(쪽·영역 id·까닭)들 — 없으면 null */
function blockedFault(reports: readonly RedactPageReport[]): RedactFault | null {
  const pages = reports.flatMap((r) => {
    const areas = r.areas.flatMap((a) => (a.blocked === null ? [] : [{ id: a.id, reason: a.blocked }]));
    return areas.length === 0 ? [] : [{ page: r.page, areas }];
  });
  return pages.length === 0 ? null : { pages };
}

/**
 * 훑기: 대상마다 풀 그림을 모은다(쪽 차례, 출처 열쇠로 중복 없이 — 탐침은 합친다). 인라인 출처는 그 쪽 내용에서 재료를 만들어 둔다(과제 6c — 열쇠에 쓰기 대상 차례가
 * 들어 쪽마다 따로다, I4). 쪽 하나 훑을 때마다 onPhase("survey") — 양보·그만두기(D23)
 */
async function survey(ctx: PDFContext, reader: FontReader, targets: readonly RedactTarget[], onPhase?: (phase: "survey") => void | Promise<void>) {
  const perPage: (readonly ImageNeed[])[] = [];
  const all: ImageNeed[] = [];
  const inline = new Map<string, ResolvedImage | null>();
  for (const [i, t] of targets.entries()) {
    const p = await pageInput(ctx, reader, t, i);
    const { needs, calls } = p === null ? { needs: [], calls: [] } : redactNeedsAndCalls(p.input);
    perPage.push(needs);
    for (const n of needs) {
      all.push(n);
      const src = n.source;
      if (p === null || n.inline === undefined || src.kind !== "inline") continue;
      // 폼 호출 안 인라인(과제 8b — 6c 검토 M7): 헤더·데이터 자리와 이름 색 공간은 그 호출 내용·자원 기준(호출을 찾지 못하면 재료 없음 — unsupported)
      const owner = src.call === 0 ? p.input : calls.find((c) => c.id === src.call);
      inline.set(sourceKey(src), owner === undefined ? null : resolveInline(ctx, owner.content, owner.resources, n.inline.header, n.inline.data));
    }
    await onPhase?.("survey");
  }
  return { perPage, all: mergeNeeds(all), inline }; // 같은 출처는 한 번, 탐침은 쪽을 넘어 합친다(검토 I5)
}

/**
 * 대상 쪽마다 가리기를 쓴다(D3·D23): onPhase("survey") → 모든 대상을 먼저 훑어 풀 그림을 모음 → onTotal(1 + 쪽 수 + 풀 그림 수 + 마무리 1, 풀 그림 수) → 그림을 하나씩 풀고
 * (decodeNeeds — 그림 하나 끝날 때 progress) → 쪽 차례로 계획·쓰기(쪽 하나 끝날 때 progress). progress 는 끝낸 단위 수(문서 열기는 빼고 센다)이고
 * 돌려준 약속을 기다린다(과제 7 의 계획이 양보해 진행 묻기·그만두기를 받는다 — 그만두면 거기서 던진다).
 * mode "apply"(저장·미리보기): 적용된 영역이 하나라도 막히면 EngineError("redact-blocked", …, { redact }) — 그 문서는 쓰지 않는다(D17).
 * "report"(과제 7 의 셈): 던지지 않고 보고만 한다(안 막힌 영역은 쓴다). deps.images = 세션의 그림 기억(풀개 환경이 없으면 풀 때 internal)
 */
export async function writeRedactions(
  pdf: PDFDocument,
  targets: readonly RedactTarget[],
  mode: "apply" | "report",
  deps: { readonly loadCMap: CMapLoader; readonly images: RedactImageStore },
  progress?: (done: number) => void | Promise<void>,
  onTotal?: (total: number, images: number) => void | Promise<void>,
  onPhase?: (phase: "survey") => void | Promise<void>,
): Promise<RedactWriteResult> {
  const ctx = pdf.context;
  const reader = createFontReader(ctx, deps.loadCMap);
  await onPhase?.("survey");
  const needs = await survey(ctx, reader, targets, onPhase);
  // images = needs.all.length: 풀 대상으로 모은 출처 수 — decodeNeeds 의 거르기에서 실제로 풀지 않는 것도 든다(protocol.ts RedactPlanProgress, 고침 1 M4)
  // 총량 = 문서 열기 1 + 쪽 수 + 풀 그림 수 + 마무리 1(최종 고침 — 과제 10 M7). 마무리(이 함수 뒤의 쓸기·남은 수 셈)는 엔진이 세지 않는다 —
  // 결과가 나올 때 클라이언트가 채운다(client.ts redactPlanVia). 그래서 진행은 결과가 준비되기 전에 100% 에 닿지 않는다
  await onTotal?.(2 + targets.length + needs.all.length, needs.all.length);
  let done = 0;
  const step = async (): Promise<void> => {
    done++;
    await progress?.(done);
  };
  const resolve: ImageResolve = (s) => (s.kind === "xobject" ? resolveRef(ctx, s.ref) : needs.inline.get(sourceKey(s)) ?? null);
  const samples = new SampleCache(REDACT_DECODE_RUN_BYTES), keys = new Map<string, SourceKeys>();
  const book = await decodeNeeds(ctx, needs.all, resolve, deps.images, samples, step, keys);
  const wdeps: ImageWriteDeps = { store: deps.images, samples, resolve, keys, book, made: new Map() };
  const reports: RedactPageReport[] = [], written: RedactPageWrite[] = [], gone: GoneImage[] = [], objSwaps: ObjSwap[] = [], goneForms: GoneForm[] = [];
  const formSwaps: ObjSwap[] = [], formMcids: FormMcids[] = [];
  const removedAnnots = new Set<PDFRef>(), copies = new Set<PDFRef>();
  for (const [i, target] of targets.entries()) {
    const w = await writePage(ctx, reader, target, i, needs.perPage[i]!, wdeps);
    reports.push(w.report);
    if (w.plan !== null) written.push({ target, plan: w.plan, gone: w.gone });
    for (const a of w.removedAnnots) removedAnnots.add(a);
    gone.push(...w.gone);
    goneForms.push(...w.goneForms);
    objSwaps.push(...w.objSwaps);
    formSwaps.push(...w.formSwaps);
    formMcids.push(...w.formMcids);
    for (const c of w.copies) copies.add(c);
    await step();
  }
  const fault = mode === "apply" ? blockedFault(reports) : null;
  if (fault !== null) throw new EngineError("redact-blocked", "가린 영역을 다시 지울 수 없게 되었습니다", { redact: fault });
  // 지운(다시 쓴) 그림의 딸린 그림도 간 것에 든다(과제 12 앞 고침 — image-edit-masks.ts). 그 딸린 자료도 그림처럼 뺀다(M8)
  const goneImages = withDependents(ctx, uniqueGone(gone));
  stripImageExtras(goneImages.filter((g) => g.maskOf !== undefined));
  return { reports, written, removedAnnots: [...removedAnnots], goneImages, objSwaps, copies: [...copies], goneForms: uniqueGone(goneForms), formSwaps, formMcids, ...removedLinesOfWrites(written, mode) };
}
