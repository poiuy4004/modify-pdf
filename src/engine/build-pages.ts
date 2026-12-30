// 결과의 쪽 목록을 상태대로 다시 짠다(스펙 5.2 순서·삭제·회전·끼워 넣은 쪽·빈 쪽, 결정 P1 = flat-rewrite).
// 쪽 트리는 한 층: 새 /Pages 의 /Kids 가 모두 쪽, /Count = 쪽 수, 각 쪽의 /Parent = 새 뿌리.
// 바탕 문서의 쪽은 떼기 전에 상속되던 MediaBox·CropBox·Resources 를 그 쪽에 내려 적는다(가장 가까운 조상의 값 — page-geometry 의
// 상속 규칙. 쪽에 이미 있으면 그대로). /Rotate 는 (원본의 상속 포함 회전 + 상태의 회전) mod 360, 0 이면 키를 지운다.
// 끼워 넣은 원본은 새로 읽은 사본에서 필요한 쪽만 오름차순으로 copyPages 한 번(같은 원본의 쪽들이 글꼴·그림을 한 벌만 갖는다 —
// 설치본 PDFDocument.copyPages 가 호출 하나에 PDFObjectCopier 하나, 복사기가 traversedObjects 로 같은 객체를 한 번만 복사).
// 복사기는 상속 값을 쪽에 적고 /Parent 를 뗀다(설치본 core/PDFObjectCopier.ts copyPDFPage).
// pdf-lib 설치본(2.11.1) 확인한 것과 함정:
//  - 새 /Pages 노드는 PDFPageTree.withContext 로 만든다. 평범한 사전이면 그 아래 쪽의 상속 조회(ascend)가 "Parent.ascend is not a
//    function" 으로 죽는다(core/structures/PDFPageLeaf.ts ascend → Parent().ascend).
//  - 다시 짠 뒤 PDFDocument.getPages()·getPageCount() 는 옛 목록을 준다(private pageCache·pageCount, api/PDFDocument.ts:292-293·322).
//    이 파일과 뒤 단계는 getPages() 를 다시 부르지 않고 여기서 만든 ref 목록(kept)만 쓴다. private 캐시는 건드리지 않는다
//    (save 는 addDefaultPage: false·updateFieldAppearances: false 라 쪽 캐시를 읽지 않는다 — api/PDFDocument.ts:2189-2200).
import { PDFDict, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { normalizeRotation } from "../core/coords.ts";
import type { DocState, PageState, SourceId } from "../core/doc-state.ts";
import { EngineError } from "./errors.ts";
import { inheritedRaw, pageGeometry } from "./page-geometry.ts";
import { pruneSourceCopy, resourceTargets } from "./build-resources.ts";
import type { ResourceTargets } from "./build-resources.ts";
import type { ScanOptions } from "./scan-shared.ts";
import { finishInserted, prepareInserted } from "./build-inserted.ts";
import type { InsertedNote } from "./build-inserted.ts";
import { N } from "./pdf-name.ts";

export interface PageRebuild {
  /** 결과 쪽 차례의 쪽 객체 ref */
  readonly kept: readonly PDFRef[];
  /** 결과에서 빠진 바탕 문서의 쪽 객체 ref */
  readonly removedBase: readonly PDFRef[];
  /** 끼워 넣은 쪽 ref: 결과에 든 것만 */
  readonly inserted: readonly PDFRef[];
  /** 결과에 든 바탕 문서의 쪽 ref(결과 차례) */
  readonly basePlaced: readonly PDFRef[];
  /** 원본 번호 → 원본 쪽 번호 → 결과 쪽 ref(결과에 든 쪽만, 바탕·끼워 넣은 원본 모두). 과제 7 이 링크·책갈피를 다시 적을 때 */
  readonly placed: ReadonlyMap<SourceId, ReadonlyMap<number, PDFRef>>;
  /**
   * 원본 번호 → 다시 짜기·복사 전의 원본 쪽 ref 차례(바탕은 결과 문서 자신의 ref, 끼워 넣은 원본은 loaded 의 사본의 ref).
   * 과제 7 이 복사 전 원본에서 "링크 대상 ref → 원본 쪽 번호"를 읽을 때(source-remap). 사본(loaded)은 복사 뒤에도 그대로다.
   */
  readonly sourcePageRefs: ReadonlyMap<SourceId, readonly PDFRef[]>;
  /** 바탕 문서의 자원 정리 대상(원본 쪽 트리 기준 — 빠진 바탕 쪽이 쓰던 하위 사전). pruneSharedResources 가 쓴다 */
  readonly baseTargets: ResourceTargets;
  /** 끼워 넣은 원본에서 복사 전에 정리한 자원 이름 수 */
  readonly insertedPruned: number;
  /** 끼워 넣은 원본마다 복사 전 딸린 것 정리의 결과(굳힌 위젯·뺀 링크·서명 수 — build-inserted.ts). 결과에 쪽이 든 원본만 */
  readonly insertedNotes: ReadonlyMap<SourceId, InsertedNote>;
}

const ROTATE = N("Rotate");
const PARENT = N("Parent");

/** 상태의 쪽 차례를 원본별로 나눈다. 원본 쪽 번호가 범위 밖이거나 같은 원본 쪽이 두 번 나오면 internal */
function planOrder(state: DocState, pageCounts: ReadonlyMap<SourceId, number>): { pages: PageState[]; bySource: Map<SourceId, number[]> } {
  const pages: PageState[] = [];
  const bySource = new Map<SourceId, number[]>();
  const seen = new Set<string>();
  for (const id of state.order) {
    const page = state.pages[id];
    if (page === undefined) throw new EngineError("internal", "상태의 쪽 차례에 없는 쪽이 있습니다");
    pages.push(page);
    if (page.kind !== "source") continue;
    const count = pageCounts.get(page.source);
    if (count === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
    const key = `${page.source}:${page.sourceIndex}`;
    if (!Number.isInteger(page.sourceIndex) || page.sourceIndex < 0 || page.sourceIndex >= count || seen.has(key)) {
      throw new EngineError("internal", "원본 쪽 번호가 올바르지 않습니다");
    }
    seen.add(key);
    const list = bySource.get(page.source) ?? [];
    list.push(page.sourceIndex);
    bySource.set(page.source, list);
  }
  return { pages, bySource };
}

/** 쪽의 원래 보이는 회전(상속 포함 — 화면의 PDF.js 와 같은 규칙). 쪽 트리가 망가져 못 읽으면 internal */
function originalRotation(leaf: PDFDict): number {
  try {
    return pageGeometry(leaf).rotation;
  } catch (e) {
    throw new EngineError("internal", `쪽 회전을 읽을 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 바탕 쪽에 상속되던 MediaBox·CropBox·Resources 를 내려 적는다. 직접 객체로 상속되던 자원 사전은 한 번만 간접 객체로 만든다 */
function writeDownInherited(ctx: PDFContext, leaf: PDFDict, registered: Map<PDFObject, PDFRef>): void {
  for (const key of ["MediaBox", "CropBox", "Resources"]) {
    if (leaf.get(N(key), true) !== undefined) continue;
    const raw = inheritedRaw(leaf, key);
    if (raw === undefined) continue;
    let value: PDFObject = raw;
    if (raw instanceof PDFDict) {
      value = registered.get(raw) ?? ctx.register(raw);
      registered.set(raw, value as PDFRef);
    }
    leaf.set(N(key), value);
  }
}

function setRotation(leaf: PDFDict, rotation: number): void {
  const r = normalizeRotation(rotation);
  if (r === 0) leaf.delete(ROTATE);
  else leaf.set(ROTATE, PDFNumber.of(r));
}

/** 빈 쪽: /Type /Page, /MediaBox [0 0 w h], 내용 없음, 빈 /Resources */
function blankPage(ctx: PDFContext, parent: PDFRef, width: number, height: number, rotation: number): PDFRef {
  const leaf = PDFPageLeaf.withContextAndParent(ctx, parent);
  leaf.set(N("MediaBox"), ctx.obj([0, 0, width, height]));
  setRotation(leaf, rotation);
  return ctx.register(leaf);
}

interface Placed {
  ref: PDFRef;
  /** 원본의 보이는 회전 */
  rotation: number;
}

/**
 * 끼워 넣은 원본 하나: 복사 전 딸린 것 정리(build-inserted.ts — 자원 정리보다 먼저: 굳힌 위젯 모양을 쪽이 쓰는 이름으로 센다) →
 * 자원 정리 → 오름차순으로 copyPages 한 번 → 링크 대상 다시 적기. 원본 쪽 번호 → 결과 쪽. added: 원본 쪽 번호 → 상태가 더한 회전
 */
async function copySource(pdf: PDFDocument, src: PDFDocument, indices: readonly number[], added: ReadonlyMap<number, number>, options: ScanOptions | undefined): Promise<{ map: Map<number, Placed>; pruned: number; note: InsertedNote }> {
  const sorted = [...indices].sort((a, b) => a - b);
  const leaves = src.getPages();
  const rotations = sorted.map((i) => originalRotation((leaves[i] as (typeof leaves)[number]).node));
  const finalRotation = new Map(sorted.map((i, k) => [i, normalizeRotation((rotations[k] as number) + (added.get(i) ?? 0))]));
  const note = prepareInserted(src, sorted, finalRotation);
  const pruned = pruneSourceCopy(src, sorted, options);
  const copied = await pdf.copyPages(src, sorted);
  const map = new Map<number, Placed>();
  sorted.forEach((index, k) => map.set(index, { ref: (copied[k] as (typeof copied)[number]).ref, rotation: rotations[k] as number }));
  finishInserted(pdf, copied.map((p) => p.ref), new Map([...map].map(([i, p]) => [i, p.ref])));
  return { map, pruned, note };
}

/** 바탕 문서의 쪽: 내려 적기와 원래 회전(쪽 트리를 바꾸기 전에) */
function placeBase(pdf: PDFDocument, keptIndices: readonly number[]): { map: Map<number, Placed>; refs: PDFRef[]; removed: PDFDict[]; removedRefs: PDFRef[] } {
  const ctx = pdf.context;
  const pages = pdf.getPages();
  const keep = new Set(keptIndices);
  const registered = new Map<PDFObject, PDFRef>();
  const map = new Map<number, Placed>();
  const removed: PDFDict[] = [];
  const removedRefs: PDFRef[] = [];
  pages.forEach((page, i) => {
    if (!keep.has(i)) {
      removed.push(page.node);
      removedRefs.push(page.ref);
      return;
    }
    const rotation = originalRotation(page.node);
    writeDownInherited(ctx, page.node, registered);
    map.set(i, { ref: page.ref, rotation });
  });
  return { map, refs: pages.map((p) => p.ref), removed, removedRefs };
}

/**
 * pdf: 바탕 문서를 새로 읽은 사본(결과가 된다). loaded: 끼워 넣은 원본마다 새로 읽은 사본(복사 전에 자원 정리로 바뀐다).
 * 쪽 수와 원본 쪽 번호는 pdf·loaded 의 getPages() 기준이다.
 */
export async function rebuildPages(pdf: PDFDocument, state: DocState, loaded: ReadonlyMap<SourceId, PDFDocument>, options?: ScanOptions): Promise<PageRebuild> {
  const ctx = pdf.context;
  const counts = new Map<SourceId, number>([[state.base, pdf.getPageCount()]]);
  for (const [id, doc] of loaded) if (id !== state.base) counts.set(id, doc.getPageCount());
  const plan = planOrder(state, counts);

  const base = placeBase(pdf, plan.bySource.get(state.base) ?? []);
  const baseTargets = resourceTargets(ctx, base.removed);
  const placedBySource = new Map<SourceId, Map<number, Placed>>([[state.base, base.map]]);
  const sourcePageRefs = new Map<SourceId, readonly PDFRef[]>([[state.base, base.refs]]);
  let insertedPruned = 0;
  const insertedNotes = new Map<SourceId, InsertedNote>();
  for (const [id, indices] of plan.bySource) {
    if (id === state.base) continue;
    const src = loaded.get(id) as PDFDocument;
    sourcePageRefs.set(id, src.getPages().map((p) => p.ref));
    const added = new Map(plan.pages.flatMap((p) => (p.kind === "source" && p.source === id ? [[p.sourceIndex, p.rotation] as const] : [])));
    const copied = await copySource(pdf, src, indices, added, options);
    placedBySource.set(id, copied.map);
    insertedPruned += copied.pruned;
    insertedNotes.set(id, copied.note);
  }
  return assemble(pdf, plan.pages, state.base, { placedBySource, sourcePageRefs, baseTargets, insertedPruned, insertedNotes, removedBase: base.removedRefs });
}

interface Collected {
  placedBySource: Map<SourceId, Map<number, Placed>>;
  sourcePageRefs: Map<SourceId, readonly PDFRef[]>;
  baseTargets: ResourceTargets;
  insertedPruned: number;
  insertedNotes: Map<SourceId, InsertedNote>;
  removedBase: PDFRef[];
}

/**
 * 같은 쪽 객체가 결과에 이미 들었으면(원본 쪽 트리에 같은 잎이 두 자리 — 과제 6 검토 I3, 또는 그런 원본에서 복사한 것) 잎 사전을
 * 얕게 복제해 새 ref 로 등록하고 그 자리를 사본으로 바꾼다 — 자리마다 /Parent·/Rotate 가 따로다(/Contents·/Resources 등은 참조 공유).
 */
function ownLeaf(ctx: PDFContext, placed: Placed, used: Set<PDFRef>): PDFRef {
  if (used.has(placed.ref)) placed.ref = ctx.register(ctx.lookup(placed.ref, PDFDict).clone(ctx));
  used.add(placed.ref);
  return placed.ref;
}

/** 한 층짜리 새 /Pages 를 만들어 카탈로그에 걸고, 쪽마다 /Parent·/Rotate 를 적는다 */
function assemble(pdf: PDFDocument, pages: readonly PageState[], baseId: SourceId, c: Collected): PageRebuild {
  const ctx = pdf.context;
  const rootRef = ctx.nextRef();
  const kept: PDFRef[] = [];
  const inserted: PDFRef[] = [];
  const basePlaced: PDFRef[] = [];
  const used = new Set<PDFRef>();
  for (const page of pages) {
    if (page.kind === "blank") {
      kept.push(blankPage(ctx, rootRef, page.width, page.height, page.rotation));
      continue;
    }
    const placed = c.placedBySource.get(page.source)?.get(page.sourceIndex) as Placed;
    const leaf = ctx.lookup(ownLeaf(ctx, placed, used), PDFDict);
    leaf.set(PARENT, rootRef);
    setRotation(leaf, placed.rotation + page.rotation);
    kept.push(placed.ref);
    (page.source === baseId ? basePlaced : inserted).push(placed.ref);
  }
  const tree = PDFPageTree.withContext(ctx);
  tree.set(N("Kids"), ctx.obj(kept));
  tree.set(N("Count"), PDFNumber.of(kept.length));
  ctx.assign(rootRef, tree);
  pdf.catalog.set(N("Pages"), rootRef);
  const placed = new Map<SourceId, ReadonlyMap<number, PDFRef>>();
  for (const [id, map] of c.placedBySource) placed.set(id, new Map([...map].map(([i, p]) => [i, p.ref])));
  return {
    kept, removedBase: c.removedBase, inserted, basePlaced, placed,
    sourcePageRefs: c.sourcePageRefs, baseTargets: c.baseTargets, insertedPruned: c.insertedPruned, insertedNotes: c.insertedNotes,
  };
}
