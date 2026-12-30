// 쪽 미리보기(3단계 계획 설계 결정 9, 덧붙임 A1 결정 S1·A6): 한 쪽짜리 상태(core/preview-state.ts — 더한 회전을 그대로 둔다)를 저장과
// **같은 써넣기 모듈**(draw-objects.ts writePageObjects)로 개체를 써넣은 한 쪽짜리 PDF 로 만든다. 길은 둘이고 쪽마다 하나만 탄다.
//  - copy: 워커가 원본마다 정규화본 파싱본을 들고(preview-shelf.ts) PDFDocument.create() → 원본 쪽이면 copyPages(정규화본, [원본 쪽 번호]),
//    빈 쪽이면 addPage([너비, 높이]) → 쪽 /Rotate 를 저장과 같게((원본 회전 + 더한 회전) mod 360, 0 이면 키 없음 — build-pages.ts)
//    → 써넣기 → saveRewrite.
//  - subset: 저장 경로(rewritePipeline) 그대로 → saveRewrite. 조건은 (1) 그 원본의 정규화본 카탈로그에 /OCProperties 또는 /AcroForm
//    이 있거나(copy 는 카탈로그의 층 설정·양식 기본값을 옮기지 않는다 — 사전 실험 (a-2)) (2) 그 쪽 /Annots 에 /Widget 이 하나라도 있을 때
//    (과제 6 검토 I2 — 저장은 끼워 넣은 위젯을 굳혀 내용으로 만들고 굳히기는 /AS 없는 상태별 위젯·돌린 쪽의 NoRotate 위젯을 그리지 않는다.
//    copy 는 위젯을 주석으로 두어 개체 위에 그리고 그 위젯들도 그린다. 바탕 쪽은 위젯을 그대로 두므로 두 길이 같지만 구분하지 않는다).
//    끼워 넣은 원본의 쪽은 바탕 자리에 **바탕 껍데기**(preview-shelf.ts — 빈 쪽 하나 + 바탕의 /D /BaseState)를 쓴다(과제 6 검토 I4):
//    끼워 넣은 쪽이 결과에서 바탕에 기대는 것은 층을 합칠 때의 /BaseState 뿐이다(build-layers.ts — 위젯은 굳히고, 층은 /ON·/OFF 에 적는다).
//    그래서 미리보기마다 큰 바탕 전체를 다시 열고 훑지 않는다. 바탕 쪽의 subset 길은 바탕을 다시 연다(한계 — 바탕이 크면 느리다).
// 어느 길이든 암호를 걸지 않고 /ModDate 는 고정 값(PREVIEW_NOW)이다 — 미리보기 바이트가 시간에 따라 바뀌지 않게. copy 길은 /Info 를
// 만들지 않는다(create 의 updateMetadata: false — 설치본 api/PDFDocument.ts create·updateInfoDict).
// 화면(과제 9)은 미리보기 PDF 의 첫 쪽을 그 PDF 자체의 회전으로(별도 회전 인자 없이) 그린다 — 쪽 크기·회전은 PDF 안에 있다.
// PNG 그림은 워커 세션의 준비물 캐시(image-prep.ts)를 거친다.
// 글 편집(4단계 A 과제 10, 스펙 6.3): 두 길 모두 저장과 같은 쓰기 모듈(text-edit-write.ts)을 쓴다. copy 길은 쪽을 옮기고 회전을 적은 뒤·개체
// 써넣기 앞에 새 문서의 그 쪽에 쓰고, 옮긴 쪽의 풀린 내용이 원본 모형의 것과 다르면("mismatch") copy 길을 버리고 subset 길로 다시 간다(copy 길은
// 새 문서만 고치므로 정규화본 선반의 문서는 그대로다). subset 길은 rewritePipeline 이 쪽 다시 짜기 앞에 쓴다. 그 쪽에 글 편집이 있으면 응답에
// 줄 정보(lines — 보이는 쪽의 읽는 차례)를 싣는다.
// 새 글자 조각(4단계 C 과제 8): copy 길에서 자원 이름 충돌(G6 — line-edit-refused)은 subset 길로 되돌아가지 않고 미리보기를 실패시킨다.
// 전제: 정규화본은 개체 없는 다시 쓰기라 원본 쪽에 없는 /Font 이름을 만들지 않는다 — 계획(원본 모형)과 copy 길이 같은 이름 집합을 본다.
// 정규화가 자원 이름을 바꾸게 되면 이 충돌도 mismatch 처럼 subset 길로 보내야 한다(과제 8 검토 M2).
// 기존 그림 편집(5단계 A 과제 4 — 계획 D12, 개정 1 D13′·D14′): copy 길도 같은 쓰기(writePageEdits)로 그림만 있는 쪽까지 쓴다. 갈기의 새 그림은 새 문서(out)의
// 그림 선반으로 만든다. 그림 거절(image-edit-refused)은 subset 길로 되돌아가지 않는다. copy 길은 쓸기가 없어 지운 그림 자료가 미리보기 바이트에 남는다
// (화소는 같다 — 알려진 것). subset 길은 저장 경로 그대로라 문서 전체 이름 정리·쓸기까지 한다.
// 가리기(5단계 B1 과제 6d — 계획 D17·D24, 개정 1 M9): subset 길은 rewritePipeline 이 저장과 똑같이 가린다. copy 길(빈 쪽 포함)은 개체 써넣기 뒤
// redactCopy 가 flush·같은 쓰기(redact-write.ts)를 줄 선반의 CMap 로더로 부른다 — 길을 바꾸지 않는다(copy 가 옮긴 쪽 하나에서 저장과 같은 계획이 서므로).
// 적용된 영역이 막히면 두 길 모두 redact-blocked 로 그 쪽 미리보기가 실패한다. 적용된 영역이 없으면 두 길의 호출·바이트가 지금과 같다(약속 16-①).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFPageLeaf, PDFRef } from "@cantoo/pdf-lib";
import { normalizeRotation } from "../core/coords.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { previewState } from "../core/preview-state.ts";
import { scrubsInEffect } from "../core/scrubs.ts";
import { rewritePipeline } from "./build.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { writePageObjects } from "./draw-objects.ts";
import type { WriteReport } from "./draw-objects.ts";
import { EngineError } from "./errors.ts";
import type { PngSource } from "./image-prep.ts";
import { makeObjectAssets } from "./object-assets.ts";
import { objectTargets } from "./object-targets.ts";
import type { OpenedDocument } from "./open.ts";
import { pageGeometry } from "./page-geometry.ts";
import type { AssetPayload, PreviewOutput } from "./protocol.ts";
import { saveRewrite } from "./rewrite.ts";
import type { Held } from "./session.ts";
import type { LineShelf } from "./line-shelf.ts";
import { dropUnreached, lineInfoFor, pageEditTargets, writePageEdits } from "./text-edit-write.ts";
import { redactPreviewLines } from "./redact-lines.ts";
import { ImageShelf } from "./draw-images.ts";
import { assetImages } from "./object-assets.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { hasApplied } from "../core/redactions.ts";
import { redactTargets, writeRedactions } from "./redact-write.ts";
import { dropGoneImages } from "./image-edit-cleanup.ts";
import { redactedOf } from "./build-redacted.ts";
import { settleAnnotPairs } from "./build-annots.ts";

/** 미리보기의 /ModDate(subset 길 — 바탕에 /Info 가 있을 때만 적힌다)와 주석 날짜 */
export const PREVIEW_NOW = new Date(0);

/** 한 쪽짜리 상태의 그 쪽. 쪽이 하나가 아니면 internal */
function onlyPage(state: DocState): PageId {
  if (state.order.length !== 1) throw new EngineError("internal", "미리보기 상태는 쪽이 하나여야 합니다");
  return state.order[0] as PageId;
}

function outputOf(bytes: Uint8Array, report: WriteReport | null, lines: LinePageInfo | null = null, unfilled: readonly string[] = []): PreviewOutput {
  const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
  const out = { bytes: own.buffer as ArrayBuffer, fallbackChars: report?.fallbackChars ?? 0, missingChars: report?.missingChars ?? 0 };
  const withLines = lines === null ? out : { ...out, lines };
  return unfilled.length === 0 ? withLines : { ...withLines, unfilled };
}

/** copy 길의 덧붙임: PNG 준비물 캐시, 글·그림 편집을 계산할 선반과 그 쪽의 원본(편집이 있는 쪽이면 둘 다 있어야 한다) */
export interface CopyOptions {
  readonly pngs?: PngSource | null;
  readonly lines?: LineShelf | null;
  readonly doc?: OpenedDocument | null;
  /** 세션의 가리기 그림 기억(5단계 B2 과제 6b). 없으면 풀개 환경 없는 빈 기억 — 풀 그림이 생기면 internal */
  readonly redactImages?: RedactImageStore | null;
}

/** 쪽 /Rotate 를 (그 쪽의 상속 포함 회전 + 더한 회전) mod 360 으로(0 이면 키를 지운다 — build-pages.ts 와 같은 결과) */
function addRotation(leaf: PDFPageLeaf, added: number): void {
  const r = normalizeRotation(pageGeometry(leaf).rotation + added);
  if (r === 0) leaf.delete(PDFName.of("Rotate"));
  else leaf.set(PDFName.of("Rotate"), PDFNumber.of(r));
}

/** 정규화본의 그 쪽 /Annots 에 /Widget 이 있는가 */
function hasWidget(pdf: PDFDocument, index: number): boolean {
  const c = pdf.context;
  const annots = c.lookup(pdf.getPage(index).node.get(PDFName.of("Annots")));
  if (!(annots instanceof PDFArray)) return false;
  return annots.asArray().some((a) => {
    const d = c.lookup(a);
    return d instanceof PDFDict && c.lookup(d.get(PDFName.of("Subtype"))) === PDFName.of("Widget"); // 간접 이름도 — 굳히기와 같은 판정
  });
}

/**
 * copy 길의 가리기(5단계 B1 과제 6d — 계획 D17·D24, 개정 1 M9): 개체를 쓴 뒤 글꼴·그림을 새 문서에 넣고(flush — 3단계 글상자 글꼴과 새 그림이 ctx 에 있어야
 * 읽고 지운다) 저장과 같은 쓰기(redact-write.ts — 내용 패치·검은 상자·쪽 정리)를 CMap 로더(줄 선반의 것)와 함께 부른다. 막히면 redact-blocked 를 던져
 * 그 쪽 미리보기가 실패한다(가리지 않은 내용을 보이지 않는다). 이어 그림 이름 둘째 걸음(dropGoneImages)과 지운 주석의 짝(settleAnnotPairs).
 * 쓸기가 없어 가린 옛 스트림·그림 자료가 미리보기 바이트에 남는다(M9 — 화면 표시용이라 밖으로 나가지 않는다). 구조 트리·양식은 copy 가 옮기지 않는다
 */
async function redactCopy(out: PDFDocument, ref: PDFRef, id: PageId, state: DocState, tails: ReadonlyMap<PDFRef, PDFRef>, lines: LineShelf | null | undefined, images: RedactImageStore | null | undefined): Promise<void> {
  if (lines == null) throw new EngineError("internal", "가리기를 쓸 선반이 없습니다");
  await out.flush();
  const deps = { loadCMap: lines.cmapLoader, images: images ?? new RedactImageStore(null) };
  const result = await writeRedactions(out, redactTargets(out.context, [ref], [id], state, tails), "apply", deps);
  dropGoneImages(out.context, [out.context.lookup(ref, PDFDict)], result.goneImages);
  const redacted = redactedOf(out.context, result, [ref]);
  if (redacted !== null && redacted.annots.size > 0) settleAnnotPairs(out.context, [ref], redacted.annots);
}

/**
 * copy 길: 새 문서에 정규화본의 그 쪽(빈 쪽이면 새 쪽)을 넣고 회전을 저장과 같게 한 뒤 글 편집·개체를 써넣는다. norm 은 원본 쪽일 때만 쓴다.
 * 옮긴 쪽의 내용이 선반 쪽(원본 모형)과 달라 글·그림 편집을 옮길 수 없으면 null(부르는 쪽이 subset 길로 간다)
 */
export async function previewByCopy(norm: PDFDocument | null, state: DocState, assets: AssetPayload, opts: CopyOptions = {}): Promise<PreviewOutput | null> {
  const id = onlyPage(state);
  const page = state.pages[id];
  if (page === undefined) throw new EngineError("internal", "상태의 쪽 차례에 없는 쪽이 있습니다");
  const out = await PDFDocument.create({ updateMetadata: false });
  let added;
  if (page.kind === "blank") {
    added = out.addPage([page.width, page.height]);
  } else {
    if (norm === null) throw new EngineError("internal", "정규화본이 없습니다");
    if (!Number.isInteger(page.sourceIndex) || page.sourceIndex < 0 || page.sourceIndex >= norm.getPageCount()) {
      throw new EngineError("internal", "원본 쪽 번호가 올바르지 않습니다");
    }
    const [copied] = await out.copyPages(norm, [page.sourceIndex]);
    added = out.addPage(copied);
  }
  addRotation(added.node, page.rotation);
  let lines: LinePageInfo | null = null;
  const target = pageEditTargets(state)[0];
  if (target !== undefined) {
    if (opts.lines == null || opts.doc == null) throw new EngineError("internal", "글 편집을 쓸 선반이 없습니다");
    const shelf = new ImageShelf(out, assetImages(assets), opts.pngs ?? null);
    const source = await opts.lines.of(target.source, opts.doc);
    const w = await writePageEdits(out.context, added.node, target, source, shelf, true); // 가려서 거절된 문단은 빼고 그린다(과제 15 고침 1 — 받아지지 않는 표시)
    if (w.status === "mismatch") return null;
    dropUnreached(out.context, w.dropped);
    lines = await redactPreviewLines(w.info, state, id, source, target.index); // 5단계 B1 C2: 적용 영역에 걸친 줄은 줄 정보 요청과 같이 가린다
  }
  const ref: PDFRef = added.ref;
  const targets = objectTargets(out.context, [ref], [id], state);
  const tails = hasApplied(state) ? new Map<PDFRef, PDFRef>() : undefined; // 적용된 영역이 없으면 지금과 같은 호출(약속 16-①)
  const report = targets.length === 0 ? null : await writePageObjects(out, targets, await makeObjectAssets(out, assets, opts.pngs ?? null), PREVIEW_NOW, tails);
  if (tails !== undefined) await redactCopy(out, ref, id, state, tails, opts.lines, opts.redactImages);
  return outputOf(await saveRewrite(out), report, lines);
}

/** 미리보기의 다시 쓰기: 저장과 같은 가리기(apply)에, 가려서 거절된 문단은 빼고 그린다(5단계 D 과제 15 고침 1 — 검토 I1) */
const PREVIEW_REWRITE = { mode: "apply", dropRedactedParagraphs: true } as const;

/** subset 길: 저장 경로(rewritePipeline) 그대로, 암호 없이. 줄 정보는 다시 쓰기 뒤 원본 모형에서 한 번 더 계산한다(쪽 모형은 선반의 LRU 에 있다) */
async function previewBySubset(sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState, assets: AssetPayload, pngs: PngSource | null, lines: LineShelf, images: RedactImageStore): Promise<PreviewOutput> {
  const { pdf, report } = await rewritePipeline(sources, state, PREVIEW_NOW, assets, pngs, lines, PREVIEW_REWRITE, images);
  const bytes = await saveRewrite(pdf);
  const page = onlyPage(state);
  return outputOf(bytes, report.objects, await redactedInfoFor(lines, sources, state, page), report.forms.unfilled);
}

/** subset 길의 줄 정보(lineInfoFor) + 가린 줄 가리기(5단계 B1 C2 — 줄 정보 요청과 같은 redactLines) */
async function redactedInfoFor(lines: LineShelf, sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState, page: PageId): Promise<LinePageInfo | null> {
  const info = await lineInfoFor(lines, sources, state, page, true);
  const p = state.pages[page];
  if (info === null || p === undefined || p.kind !== "source") return info;
  const doc = sources.get(p.source);
  return doc === undefined ? info : redactPreviewLines(info, state, page, await lines.of(p.source, doc), p.sourceIndex);
}

/** subset 길의 원본들: 바탕 쪽이면 세션의 원본 그대로, 끼워 넣은 쪽이면 바탕 자리에 껍데기 */
async function subsetSources(held: Held, state: DocState, source: SourceId, doc: OpenedDocument): Promise<ReadonlyMap<SourceId, OpenedDocument>> {
  if (source === state.base) return held.sources;
  const base = held.sources.get(state.base);
  if (base === undefined) throw new EngineError("internal", "바탕 문서가 세션에 없습니다");
  return new Map([[state.base, await held.normalized.shell(state.base, base)], [source, doc]]);
}

/**
 * 한 쪽짜리 상태의 미리보기. 받은 상태에 previewState 를 다시 건다(바탕·그 쪽의 원본만 남긴다 — 회전은 그대로).
 * 원본 쪽은 그 원본·그 쪽의 길(preview-shelf.ts 의 카탈로그 판정 + 그 쪽 위젯), 빈 쪽은 copy 길(카탈로그에 기대는 그림이 없다).
 */
export async function buildPreview(held: Held, state: DocState, assets: AssetPayload): Promise<PreviewOutput> {
  const one = previewState(state, onlyPage(state));
  const page = one.pages[one.order[0] as PageId];
  if (page === undefined) throw new EngineError("internal", "상태의 쪽 차례에 없는 쪽이 있습니다");
  if (page.kind === "blank") return (await previewByCopy(null, one, assets, { pngs: held.images, lines: held.lines, redactImages: held.redactImages })) as PreviewOutput; // 빈 쪽에는 글 편집이 없다 — null 이 아니다
  const doc = held.sources.get(page.source);
  if (doc === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  const norm = await held.normalized.get(page.source, doc);
  // 지우기가 걸린 쪽(one 은 previewState 가 좁힌 상태 — 건드리는 쪽에서만 효력)은 subset 길: 걸이가 저장과 같이 주석·위젯을 지운다(5단계 B3 D25 ⑤)
  const copy = norm.path === "copy" && !scrubsInEffect(one) && !(page.sourceIndex >= 0 && page.sourceIndex < norm.pdf.getPageCount() && hasWidget(norm.pdf, page.sourceIndex));
  if (copy && norm.path === "copy") {
    const out = await previewByCopy(norm.pdf, one, assets, { pngs: held.images, lines: held.lines, doc, redactImages: held.redactImages });
    if (out !== null) return out; // null: 정규화본의 그 쪽 내용이 원본과 달라 글·그림 편집을 옮길 수 없다 — subset 길로
  }
  return previewBySubset(await subsetSources(held, one, page.source, doc), one, assets, held.images, held.lines, held.redactImages);
}
