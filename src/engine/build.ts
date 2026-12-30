// 결과 PDF 만들기(스펙 2.2·3.5, 2단계 스펙 5장).
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef, SecurityOptions } from "@cantoo/pdf-lib";
import { hasObjects, isPristine } from "../core/doc-state.ts";
import type { DocState, SourceId } from "../core/doc-state.ts";
import { EngineError } from "./errors.ts";
import { hasRestrictions, planReencryption } from "./encryption.ts";
import type { OpenedDocument } from "./open.ts";
import { reopenForRewrite, saveRewrite } from "./rewrite-io.ts";
import { rebuildPages } from "./build-pages.ts";
import type { PageRebuild } from "./build-pages.ts";
import { assertTargetsGone, pruneSharedResources } from "./build-resources.ts";
import { assertPageLinksAlive, hollowStrayPages, pageLinks, sweepWithReach } from "./build-sweep.ts";
import type { Reach } from "./build-sweep.ts";
import { settleDependents } from "./build-dependents.ts";
import { assertRemovedStreamsGone, pruneNamedAppearances, removedStreams } from "./build-remnant.ts";
import { countSignatures } from "./diagnose.ts";
import { stripPdfaIdentification } from "./build-pdfa.ts";
import { dropUsageRights } from "./build-doc-rights.ts";
import { EMPTY_DETAIL, dependentNotices } from "./build-notices.ts";
import type { BuildDetail, BuildNotice, RewriteReport } from "./build-notices.ts";
import { writePageObjects } from "./draw-objects.ts";
import type { WriteReport } from "./draw-objects.ts";
import type { PngSource } from "./image-prep.ts";
import { makeObjectAssets } from "./object-assets.ts";
import { objectTargets } from "./object-targets.ts";
import { dropOrphanedResources, resourceCandidates } from "./build-orphans.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { LineShelf } from "./line-shelf.ts";
import { requireNoLineEdits } from "./text-edit-write.ts";
import { requireNoImageEdits } from "./image-edit-write.ts";
import { dropGoneImages, keptCount } from "./image-edit-cleanup.ts";
import { dropGoneForms, formKeptCount } from "./redact-form-cleanup.ts";
import { writeAllPageEdits, type PageEditsReport } from "./page-edit-write.ts";
import { hasApplied } from "../core/redactions.ts";
import { scrubsInEffect } from "../core/scrubs.ts";
import { redactTargets, requireNoRedactions, writeRedactions, type RedactWriteResult } from "./redact-write.ts";
import type { AssetPayload } from "./protocol.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { makeBuildCtx } from "./build-context.ts";
import { scrubAfterSweep, withScrubSettled } from "./build-scrub-hook.ts";
import { fillForms } from "./form-fill.ts";
import { finishForms, NO_FINISH } from "./form-finish.ts";
import { withFormNotices } from "./form-notices.ts";

export type { BuildNotice, BuildDetail } from "./build-notices.ts";

export interface BuildResult {
  bytes: Uint8Array;
  identity: boolean;
  notices: BuildNotice[];
  /** 알림에 딸린 수치(원본 그대로면 0·빈 것) */
  detail: BuildDetail;
}

/** 바탕 문서의 서명 수(바꾸기 전에 센다). 서명 칸 구조를 읽지 못하면 null */
function baseSignatures(pdf: PDFDocument): number | null {
  try {
    return countSignatures(pdf.context, pdf.catalog);
  } catch {
    return null;
  }
}

/** 상태가 가리키는 원본이 모두 세션에 있는지. 없으면 internal */
function checkSources(sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState): OpenedDocument {
  const base = sources.get(state.base);
  if (base === undefined) throw new EngineError("internal", "바탕 문서가 세션에 없습니다");
  for (const id of Object.keys(state.sources)) {
    if (!sources.has(id)) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  }
  for (const page of Object.values(state.pages)) {
    if (page.kind === "source" && !sources.has(page.source)) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  }
  return base;
}

/** 끼워 넣은 원본(쪽이 가리키는 것만)을 원본 바이트에서 새로 읽는다. 세션의 파싱본은 읽지도 바꾸지도 않는다 */
async function loadInserted(sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState): Promise<Map<SourceId, PDFDocument>> {
  const loaded = new Map<SourceId, PDFDocument>();
  for (const id of state.order) {
    const page = state.pages[id];
    if (page?.kind !== "source" || page.source === state.base || loaded.has(page.source)) continue;
    loaded.set(page.source, await reopenForRewrite(sources.get(page.source) as OpenedDocument));
  }
  return loaded;
}

/**
 * 지운 쪽의 내용 버리기(스펙 5.2·7장): 빈 껍데기 → 나눠 쓰는 자원 정리 → 닿지 않는 것 버리기 → 확인(자원·내용·주석 모양).
 * 쓸기의 닿음을 돌려준다(지우거나 간 그림 객체가 남았는지 — dataKept, 5단계 A 과제 4)
 */
function discardRemoved(pdf: PDFDocument, rebuilt: PageRebuild): Reach {
  const streams = removedStreams(pdf.context, rebuilt.removedBase); // 마지막 그물(build-remnant.ts)
  pruneNamedAppearances(pdf, streams, rebuilt.kept);
  hollowStrayPages(pdf, rebuilt.kept, rebuilt.removedBase);
  pruneSharedResources(pdf, rebuilt);
  const links = pageLinks(pdf, rebuilt.kept);
  const { reach } = sweepWithReach(pdf); // 버리기 뒤 확인도 이 닿음을 쓴다(트레일러를 한 번만 훑는다)
  assertPageLinksAlive(pdf, links);
  assertTargetsGone(reach, rebuilt.baseTargets);
  assertRemovedStreamsGone(pdf, reach, streams, rebuilt.kept);
  return reach;
}

/** 바탕 문서에 /Info 가 있으면 /ModDate 만 고친다(없으면 만들지 않는다 — 만든 프로그램·만든 날짜는 그대로) */
function touchModDate(pdf: PDFDocument, now: Date): void {
  const info = pdf.context.lookup(pdf.context.trailerInfo.Info);
  if (info instanceof PDFDict) info.set(PDFName.of("ModDate"), PDFString.fromDate(now));
}

/** 암호는 바탕 문서의 규칙만 따른다(스펙 5.3). 열기 암호가 있던 문서는 저장할 때마다 encrypt() 를 다시 부른다 */
function reencrypt(pdf: PDFDocument, base: OpenedDocument): BuildNotice[] {
  const notices: BuildNotice[] = [];
  const encryption = base.encryption;
  if (encryption === null) return notices;
  if (hasRestrictions(encryption)) notices.push("restrictions-removed");
  if (base.openPassword !== null) {
    const plan = planReencryption(encryption, base.openPassword);
    if (stripPdfaIdentification(pdf)) notices.push("pdfa-removed");
    pdf.encrypt(plan.options as SecurityOptions);
    if (plan.upgraded) notices.push("encryption-upgraded");
    // 한계: openPassword 가 권한 암호였을 수 있다. 원래 열기 암호를 되살리지 못하므로 입력한 암호를 건 사실을 알린다
    notices.push("entered-password-applied");
  }
  return notices;
}

/**
 * 새로 넣은 개체를 결과 쪽에 써넣는다(3단계 과제 6). 개체가 없는 상태는 아무것도 건드리지 않고 null — 그래서 개체 없는 저장은
 * 2단계와 바이트까지 같다(npm run verify 의 다시 쓰기 동일성). 대상은 rebuilt.kept[i] ↔ state.order[i] 짝 가운데 개체가 있는 쪽
 */
async function writeObjects(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, now: Date, assets: AssetPayload, pngs: PngSource | null, tails?: Map<PDFRef, PDFRef>): Promise<WriteReport | null> {
  if (!hasObjects(state)) return null;
  const targets = objectTargets(pdf.context, rebuilt.kept, state.order, state);
  const replaced = resourceCandidates(pdf.context, targets.map((t) => t.leaf)); // 써넣기가 바꿀 옛 자원 사전(재검토 M-F)
  const report = await writePageObjects(pdf, targets, await makeObjectAssets(pdf, assets, pngs), now, tails);
  dropOrphanedResources(pdf.context, replaced);
  return report;
}

/**
 * 가리기 걸음의 선택(개정 1 I6): mode 기본 "apply"(저장·미리보기 — 막히면 redact-blocked), "report" 는 과제 7 의 셈.
 * 진행(5단계 B2 과제 6b — D23): onPhase("survey") = 문서 열기·편집·개체 쓰기를 마치고 쪽 훑기를 시작함(쪽 하나 훑을 때마다 다시 부른다),
 * onTotal = 훑기 뒤 단위 총량(1 + 쪽 수 + 풀 그림 수 + 마무리 1 — 마무리는 결과가 나올 때 클라이언트가 채운다, 최종 고침 M7)과 그 가운데 풀 그림 수, onProgress = 끝낸 단위 수(그림 하나 풀 때·쪽 하나 쓸 때 1·2·…). 모두 돌려준 약속을 기다린다
 */
export interface RedactOptions {
  readonly mode: "apply" | "report";
  /** 화면 미리보기(5단계 D 과제 15 고침 1): 가려서 거절된 문단은 빼고 쓴다. report(가리기 계획)는 늘 뺀다. 저장은 쓰지 않는다(D35) */
  readonly dropRedactedParagraphs?: boolean;
  readonly onProgress?: (done: number) => void | Promise<void>;
  readonly onTotal?: (total: number, images: number) => void | Promise<void>;
  readonly onPhase?: (phase: "survey") => void | Promise<void>;
}

/** 선반 없이 다시 쓸 때(정규화본): 글·그림 편집·적용된 가리기 영역이 있으면 엔진의 잘못 */
function noShelf(state: DocState): PageEditsReport {
  requireNoRedactions(state);
  return { lines: requireNoLineEdits(state), images: requireNoImageEdits(state), baseGone: [] };
}

/**
 * 적용된 영역이 있을 때의 앞당긴 걸음(계획 D4): 개체 써넣기 → 글꼴·그림을 ctx 에 넣기(pdf.flush — 공개이고 두 번 불러도 안전하다: save 의 flush 는
 * 이미 넣은 것을 건너뛴다, PDFDocument.ts flush·PDFFont/PDFImage embed) → 가리기(redact-write.ts). 개체 덧붙임의 꼬리 스트림은 ownStart 로 넘긴다(개정 1 I2).
 * images = 세션의 그림 기억(5단계 B2 과제 6b). 주지 않으면 풀개 환경 없는 빈 기억 — 풀 그림이 생기면 internal(조용히 통째로 지우지 않는다)
 */
async function objectsThenRedact(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, now: Date, assets: AssetPayload, pngs: PngSource | null, lines: LineShelf, redact: RedactOptions | undefined, images: RedactImageStore | undefined) {
  const tails = new Map<PDFRef, PDFRef>();
  const objects = await writeObjects(pdf, rebuilt, state, now, assets, pngs, tails);
  await pdf.flush();
  const targets = redactTargets(pdf.context, rebuilt.kept, state.order, state, tails);
  const deps = { loadCMap: lines.cmapLoader, images: images ?? new RedactImageStore(null) };
  const redactions = await writeRedactions(pdf, targets, redact?.mode ?? "apply", deps, redact?.onProgress, redact?.onTotal, redact?.onPhase);
  // 그림 이름 둘째 걸음(D15 — A 와 같은 dropGoneImages): 다른 쪽이 나눠 쓰는 /XObject 사전에서도 더 그리지 않는 이름을 뺀다(남은 수는 쓸기 뒤 keptCount)
  const leaves = rebuilt.kept.map((ref) => pdf.context.lookup(ref, PDFDict));
  dropGoneImages(pdf.context, leaves, redactions.goneImages);
  // 폼 이름 둘째 걸음(5단계 B2 과제 8b — D17, 개정 1 C1): 사본을 뜬 원래 폼도 나눠 쓰는 /XObject 사전에서 뺀다(남은 수는 쓸기 뒤 formKeptCount)
  dropGoneForms(pdf.context, leaves, redactions.goneForms);
  return { objects, redactions };
}

/**
 * 다시 쓰기의 몸통(저장·화면용 정규화본·쪽 미리보기의 subset 길이 함께 쓴다 — rewrite.ts, page-preview.ts): 새로 읽기 → 쪽 다시 짜기 →
 * 딸린 것 정리(과제 7, build-dependents.ts) → 지운 내용 버리기 → 개체 써넣기 → 문서 정보.
 * 글·그림 편집(4단계 A 과제 10, 5단계 A 과제 4 — page-edit-write.ts)은 새로 읽기 바로 뒤·쪽 다시 짜기 앞 — 바탕·끼워 넣은 사본이 선반의 사본과 같은
 * 바이트일 때 원래 내용 스트림에 고친다(끼워 넣은 쪽의 굳히기·개체 감싸기 앞, 스펙 6.3). 지우거나 간 그림의 이름은 그 걸음 끝에 문서 전체에서 정리하고
 * 쓸기가 자료를 버린다(dataKept = 쓸기 뒤에도 닿는 그 그림 객체 수). lines 가 null(정규화본)이면 글·그림 편집·적용된 가리기 영역이 없어야 한다.
 * 암호를 걸기 전, 쓰기 전의 문서와 알림 재료를 돌려준다.
 * 개체 써넣기는 지운 내용 버리기 뒤·/ModDate 앞이다(3단계 계획 설계 결정 10 — 버리기가 save() 때에야 만들어질 그림·글꼴 객체를 보지 않게).
 * 가리기(5단계 B1 — 계획 D4): 적용된 영역이 있는 상태에서만 개체 써넣기를 쪽 다시 짜기 바로 뒤로 앞당기고 flush·가리기를 잇는다(objectsThenRedact).
 * 그래서 가리기는 개체·줄·그림을 다 쓴 뒤의 쪽에, 다시 잠그기 앞의 평문 객체 위에서 한다(약속 16-④). 적용된 영역이 없으면 차례·바이트가 그대로다(약속 16-①).
 */
export async function rewritePipeline(
  sources: ReadonlyMap<SourceId, OpenedDocument>,
  state: DocState,
  now: Date,
  assets: AssetPayload = EMPTY_ASSETS,
  pngs: PngSource | null = null,
  lines: LineShelf | null = null,
  redact?: RedactOptions,
  redactImages?: RedactImageStore,
  flatten = false,
): Promise<{ pdf: PDFDocument; report: RewriteReport }> {
  const base = checkSources(sources, state);
  const pdf = await reopenForRewrite(base);
  const signatures = baseSignatures(pdf);
  const loaded = await loadInserted(sources, state);
  const edits: PageEditsReport = lines === null ? noShelf(state) : await writeAllPageEdits(pdf, loaded, state, sources, lines, assets, pngs, redact?.mode === "report" || redact?.dropRedactedParagraphs === true);
  const rebuilt = await rebuildPages(pdf, state, loaded);
  const forms = await fillForms(pdf, rebuilt, state, assets); // 5단계 C D8: 가리기·남은 곳 찾기·저장이 채운 뒤의 같은 문서를 본다
  const early = lines !== null && hasApplied(state) ? await objectsThenRedact(pdf, rebuilt, state, now, assets, pngs, lines, redact, redactImages) : null;
  const settled = settleDependents(pdf, rebuilt, state, early?.redactions ?? null);
  const usageRightsRemoved = dropUsageRights(pdf); // 다시 쓴 파일에서는 맞지 않는 서명(build-doc-rights.ts)
  const swept = discardRemoved(pdf, rebuilt);
  const scrub = redact?.mode === "report" ? null : await scrubAfterSweep(makeBuildCtx(pdf, rebuilt), state); // D15 — 계획 요청은 remnantStep 이 한 번 훑는다
  const reach = scrub?.reach ?? swept; // 지웠으면 두 번째 쓸기의 닿음
  const images = { ...edits.images, dataKept: edits.images.dataKept + keptCount(reach.objects, edits.baseGone) };
  const objects = early === null ? await writeObjects(pdf, rebuilt, state, now, assets, pngs) : early.objects;
  const formsFinish = redact?.mode === "report" ? NO_FINISH : await finishForms(pdf, rebuilt, forms, flatten); // D29·D31 — 새 개체 뒤, report 모드 밖(개정 2 m5). flatten = 칸 굳히기(과제 11)
  touchModDate(pdf, now);
  const tagged = pdf.context.lookup(pdf.catalog.get(PDFName.of("StructTreeRoot"))) instanceof PDFDict;
  const redactions: RedactWriteResult | null = early?.redactions ?? null;
  const redactionsKept = redactions === null ? 0 : keptCount(reach.objects, redactions.goneImages);
  const redactionFormsKept = redactions === null ? 0 : formKeptCount(reach.objects, redactions.goneForms);
  return { pdf, report: { settled: withScrubSettled(settled, scrub), rebuilt, baseSignatures: signatures, usageRightsRemoved, objects, tagged, lineEdits: edits.lines, images, redactions, redactionsKept, redactionFormsKept, reach, scrubs: scrub, forms, formsFinish } };
}

/**
 * 상태가 원본 그대로면(forceRewrite 아님) 바탕 문서 원본 바이트의 복사본을 그대로 준다(암호·제한·전자서명이 남는다).
 * 그 밖에는 전체 다시 쓰기(증분 저장 금지): rewritePipeline → 암호 → 저장.
 *
 * 다시 쓸 때는 원본 바이트에서 문서를 새로 연다(화면 정규화본과 같은 읽기 — rewrite-io.ts). pdf-lib 의 save 는 encrypt() 뒤 스트림을
 * 제자리에서 암호화하지만(core/writers/PDFWriter 의 encrypt → updateContents) 엔진의 암호 저장은 그 대신 저장 시점 사본을 쓴다
 * (encrypt-strings.ts — 저장 뒤 메모리 문서는 평문 그대로). 그래도 저장마다 새로 연다(정리 단계가 문서를 고치므로).
 * 암호: pdf-lib 는 풀어서 연 문서를 저장하면 암호를 경고 없이 버린다. 권한 암호를 모르므로 편집 제한은 다시 걸지 않고 알린다.
 */
export async function buildDocument(
  sources: ReadonlyMap<SourceId, OpenedDocument>,
  state: DocState,
  opts?: { forceRewrite?: boolean; now?: Date; assets?: AssetPayload; pngs?: PngSource; lines?: LineShelf; redactImages?: RedactImageStore; flattenForms?: boolean },
): Promise<BuildResult> {
  const base = checkSources(sources, state);
  // 원본 그대로 갈래: 지우기가 효력이 있으면 쪽이 원본 그대로여도 다시 쓴다(떼어 낸 상태가 바탕 원본의 쪽 전부일 수 있다 — 최종 고침 판정 2)
  const pristine = isPristine(state) && !scrubsInEffect(state);
  if (pristine && opts?.forceRewrite !== true && opts?.flattenForms !== true) { // 칸 굳히기를 고르면 쪽이 원본 그대로여도 다시 쓴다(D16)
    return { bytes: base.original.slice(), identity: true, notices: [], detail: { ...EMPTY_DETAIL, unprotectedSources: [], signatureCauses: { signedFields: false, usageRights: false } } };
  }
  const { pdf, report } = await rewritePipeline(sources, state, opts?.now ?? new Date(), opts?.assets ?? EMPTY_ASSETS, opts?.pngs ?? null, opts?.lines ?? null, undefined, opts?.redactImages, opts?.flattenForms === true);
  const { notices, detail } = withFormNotices(dependentNotices(report, sources, state), report); // 양식 채우기 알림(5단계 C 과제 10)
  // 편집한 저장의 PDF/A 표시는 암호와 무관하게 뺀다(편집 뒤 적합성을 보장할 수 없다 — build-pdfa.ts). 고치지 않은 저장은 그대로
  // 문서 정보 지우기가 카탈로그 XMP 를 이미 뺐으면 그 걸음이 빼기 전에 판정한 값(N6 — 알림은 한 번)
  const flattened = report.formsFinish.flatten.flattened + report.formsFinish.flatten.lost > 0; // 굳힌 문서는 편집한 것이다
  if ((!pristine || flattened) && (stripPdfaIdentification(pdf, false) || report.scrubs?.pdfaStripped === true)) notices.push("pdfa-removed");
  notices.unshift(...reencrypt(pdf, base));
  const bytes = await saveRewrite(pdf); // 정규화본과 같은 쓰기 옵션
  return { bytes, identity: false, notices, detail };
}
