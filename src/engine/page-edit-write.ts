// 저장·subset 미리보기의 글·그림 편집 쓰기 걸음(4단계 A 과제 10 의 writeAllLineEdits 를 5단계 A 과제 4 가 넓혔다 — 계획 D12, 개정 1 D13′·D14′).
// 다시 연 문서들(바탕 pdf + 끼워 넣은 loaded)의 쓰기 대상 쪽(pageEditTargets)마다 writePageEdits 를 부르고, 문서마다 한 번 옛 내용을 정리한 뒤
// 지우거나 간 그림 객체의 이름을 문서 전체에서 정리한다(image-edit-cleanup.ts). 쪽 다시 짜기 앞에서 부른다.
// 그림 선반은 문서마다 하나(갈기의 새 그림은 그 문서의 문맥에 만든다 — 끼워 넣은 사본의 것은 쪽 복사가 결과로 옮긴다), 자산 지도는 짐의 그림.
// dataKept: 끼워 넣은 사본은 복사 전에(복사기가 객체를 복제해 결과에서 알아볼 수 없다) 센다. 바탕은 쓸기 뒤 닿음으로 build.ts 가 센다(baseGone).
import type { PDFDict, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { DocState, SourceId } from "../core/doc-state.ts";
import { ImageShelf } from "./draw-images.ts";
import { EngineError } from "./errors.ts";
import { copyKeptCount, dropGoneImages } from "./image-edit-cleanup.ts";
import { withDependents } from "./image-edit-masks.ts";
import { imageRefused, type GoneImage, type ImageWriteReport } from "./image-edit-write.ts";
import type { PngSource } from "./image-prep.ts";
import type { LineShelf } from "./line-shelf.ts";
import { assetImages } from "./object-assets.ts";
import type { OpenedDocument } from "./open.ts";
import { EMPTY_ASSETS, type AssetPayload } from "./protocol.ts";
import { countLineEdits, dropUnreached, pageEditTargets, refused, writePageEdits, type LineWriteReport } from "./text-edit-write.ts";

/** 걸음의 보고: 글 편집 셈, 그림 편집 셈(dataKept 는 끼워 넣은 원본 몫만), 바탕 문서의 지우거나 간 그림 객체(쓸기 뒤 dataKept 셈) */
export interface PageEditsReport {
  readonly lines: LineWriteReport;
  readonly images: ImageWriteReport;
  readonly baseGone: readonly GoneImage[];
}

/** 결과에 들 그 원본의 쪽들(상태의 쪽 차례에 있는 것 — 그 문서의 잎) */
function keptLeaves(state: DocState, source: SourceId, doc: PDFDocument): PDFDict[] {
  const out: PDFDict[] = [];
  for (const id of state.order) {
    const p = state.pages[id];
    if (p?.kind === "source" && p.source === source && Number.isInteger(p.sourceIndex) && p.sourceIndex >= 0 && p.sourceIndex < doc.getPageCount()) out.push(doc.getPage(p.sourceIndex).node);
  }
  return out;
}

/**
 * 문서마다: 옛 내용 정리 → 지우거나 간 그림 이름 정리. 끼워 넣은 사본의 dataKept 합과 바탕 문서의 간 것 목록(build.ts 의 쓸기 뒤 셈 — 같은 목록이어야 한다).
 * 간 것에는 딸린 그림(마스크·대체 그림)을 문서마다 한 번 더한다(과제 12 앞 고침 검토 I1 — 쪽마다 더하면 다른 쪽의 maskOf 부모를 잃는다)
 */
function settleDocs(
  pdf: PDFDocument, state: DocState, dropped: Map<PDFDocument, PDFObject[]>, gone: Map<PDFDocument, { source: SourceId; list: GoneImage[] }>,
): { kept: number; baseGone: GoneImage[] } {
  for (const [doc, list] of dropped) dropUnreached(doc.context, list);
  let kept = 0, baseGone: GoneImage[] = [];
  for (const [doc, { source, list }] of gone) {
    const leaves = keptLeaves(state, source, doc);
    const all = withDependents(doc.context, list);
    dropGoneImages(doc.context, leaves, all);
    if (doc !== pdf) kept += copyKeptCount(doc.context, leaves, all);
    else baseGone = all;
  }
  return { kept, baseGone };
}

export async function writeAllPageEdits(
  pdf: PDFDocument,
  loaded: ReadonlyMap<SourceId, PDFDocument>,
  state: DocState,
  sources: ReadonlyMap<SourceId, OpenedDocument>,
  shelf: LineShelf,
  assets: AssetPayload = EMPTY_ASSETS,
  pngs: PngSource | null = null,
  /** 가려서 거절된 문단은 빼고 쓴다(가리기 계획·화면 미리보기만 — 5단계 D 과제 15 고침 1, text-edit-write.ts planTarget). 저장은 끈다 */
  dropRedacted = false,
): Promise<PageEditsReport> {
  const lines = { edits: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 };
  const counts = { transformed: 0, removed: 0, replaced: 0 };
  const dropped = new Map<PDFDocument, PDFObject[]>();
  const gone = new Map<PDFDocument, { source: SourceId; list: GoneImage[] }>();
  const shelves = new Map<PDFDocument, ImageShelf>();
  for (const target of pageEditTargets(state)) {
    const doc = target.source === state.base ? pdf : loaded.get(target.source);
    const opened = sources.get(target.source);
    if (doc === undefined || opened === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
    const source = await shelf.of(target.source, opened);
    if (!(Number.isInteger(target.index) && target.index >= 0 && target.index < doc.getPageCount())) throw new EngineError("internal", "원본 쪽 번호가 올바르지 않습니다");
    if (!shelves.has(doc)) shelves.set(doc, new ImageShelf(doc, assetImages(assets), pngs));
    const w = await writePageEdits(doc.context, doc.getPage(target.index).node, target, source, shelves.get(doc)!, dropRedacted);
    // 같은 함수로 같은 바이트를 읽었으므로 일어나지 않아야 한다 — 조용히 다른 길로 쓰지 않는다
    const line = target.edits[0]?.line ?? target.paragraphs[0]?.lines[0]; // 5단계 D: 문단만 있는 쪽은 문단 첫 줄
    if (w.status === "mismatch") throw line !== undefined ? refused(target, line, "verify") : imageRefused(target.images[0]!.draw, "print");
    dropped.set(doc, [...(dropped.get(doc) ?? []), ...w.dropped]);
    if (w.gone.length > 0) gone.set(doc, { source: target.source, list: [...(gone.get(doc)?.list ?? []), ...w.gone] });
    countLineEdits(lines, w.changed); // 거절(위의 throw)보다 뒤 — 실패한 저장에는 안내가 없다
    for (const k of ["transformed", "removed", "replaced"] as const) counts[k] += w.counts[k];
  }
  const settled = settleDocs(pdf, state, dropped, gone);
  return { lines, images: { ...counts, dataKept: settled.kept }, baseGone: settled.baseGone };
}
