// 기존 그림 편집을 출력 문서의 쪽에 쓰는 부품(5단계 A 과제 4 — 계획 D12·D13·D14·D15, 개정 1 D2′·D13′·D14′ (a)).
// 계획(planImageEdits)은 늘 선반 문서(lines.doc)의 그 쪽에서 하고, 출력 문서(저장의 바탕·끼워 넣은 사본, copy 미리보기의 새 문서)에는 바이트 패치와
// 이름만 옮긴다. 글 패치와 그림 패치는 모두 원본 바이트 기준이라 이어 붙여 한 번에 적용한다(겹치면 line-overlap 거절 — image-edit-overlap.ts).
// 자원: 쪽 /Resources·/XObject 의 얕은 사본(공유 사전을 고치지 않는다 — page-append.ts PageNames·line-glyph-write.ts 와 같은 꼴)에 갈기의 새 이름을
// 달고 그 쪽이 더 쓰지 않는 원래 이름을 뺀다. 자기 자원 없는 폼·Type3 글리프의 `Do` 가 쓰는 이름은 빼지 않는다(image-edit-names.ts).
// 문서 전체에서의 이름 정리(D14′ (b))는 image-edit-cleanup.ts.
import { PDFDict, PDFRef, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import type { ImageRefusal } from "../core/image-draw-info.ts";
import { hasImageEdits, type ImageEdit } from "../core/image-edits.ts";
import type { AssetId } from "../core/objects.ts";
import { resourceCandidates } from "./build-orphans.ts";
import { pageResources, subdict } from "./build-resource-graph.ts";
import type { ImageShelf } from "./draw-images.ts";
import { EngineError } from "./errors.ts";
import { goneDependentNames } from "./image-edit-masks.ts";
import { nestedDrawNames } from "./image-edit-names.ts";
import { patchesClash } from "./image-edit-overlap.ts";
import { planPageImages } from "./image-edit-page.ts";
import type { Patch } from "./line-patch.ts";
import type { SourceLines } from "./line-shelf.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { N } from "./pdf-name.ts";

/** 쓴 그림 편집 수(D15): 옮김·크기·돌림(delta), 지움, 갈아 끼움, 그리고 지우거나 갈았는데 쓸기 뒤에도 그림 객체가 닿는 수 */
export interface ImageWriteReport { readonly transformed: number; readonly removed: number; readonly replaced: number; readonly dataKept: number }
export const NO_IMAGE_WRITES: ImageWriteReport = Object.freeze({ transformed: 0, removed: 0, replaced: 0, dataKept: 0 });

/** 선반 없이 다시 쓸 때(정규화본 — 원본 그대로인 상태): 그림 편집이 있으면 엔진의 잘못 */
export function requireNoImageEdits(state: DocState): ImageWriteReport {
  if (hasImageEdits(state)) throw new EngineError("internal", "그림 편집을 쓸 선반이 없습니다");
  return NO_IMAGE_WRITES;
}

export const imageRefused = (draw: number, why: ImageRefusal): EngineError =>
  new EngineError("image-edit-refused", "그림 편집을 저장할 수 없습니다", { image: { draw, why } });

/**
 * 출력 문서에서 지우거나 간 원래 그림 객체(간접이면 ref). maskOf 는 딸린 그림(image-edit-masks.ts withDependents — 마스크·대체 그림)에만 있다 — 그것이 딸린 지운 그림들
 * (남은 수 셈에서 그 그림이 함께 남으면 마스크를 따로 세지 않는다). overflow 는 깊이 상한 밖 딸린 그림 — 이름을 빼지 않고(남김) 남은 수에만 센다(재검토 N5)
 */
export interface GoneImage { readonly ref: PDFRef | null; readonly stream: PDFStream; readonly maskOf?: readonly PDFStream[]; readonly overflow?: true }

/** 쪽 하나의 그림 쓰기 계획: 원본 기준 패치, 빼는 이름, 갈기(새 이름·자산·그리기), 지우거나 간 원래 이름, 선반 쪽 내용, 셈 */
export interface PageImageWrite {
  readonly patches: readonly Patch[];
  readonly dropNames: readonly string[];
  readonly replacements: readonly { readonly draw: number; readonly name: string; readonly asset: AssetId }[];
  readonly goneNames: readonly string[];
  readonly content: Uint8Array;
  readonly counts: Omit<ImageWriteReport, "dataKept">;
}

const isGone = (e: ImageEdit): boolean => e.removed === true || e.replacement !== undefined;

/**
 * 선반 문서의 쪽 index 에서 그림 편집(꼴은 부르는 쪽이 본다)을 계획한다. 쪽 회전은 받지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1).
 * 거절이면 EngineError("image-edit-refused", …, { image })
 */
export function planPageImageWrite(lines: SourceLines, index: number, edits: readonly ImageEdit[]): PageImageWrite {
  const planned = planPageImages(lines, index, edits);
  if (!planned.ok) throw imageRefused(planned.draw, planned.refused);
  const { plan, page, draws } = planned;
  const nested = nestedDrawNames(page.ctx, page.content, page.resources); // D14′ (a) — 읽지 못하면 아무 이름도 빼지 않는다
  const goneNames = [...new Set(edits.filter(isGone).map((e) => draws[e.draw]!.name))];
  const dropNames = nested === null ? [] : plan.dropNames.filter((n) => !nested.has(n));
  // 첫 걸음에 그 쪽이 더 그리지 않는 지운·간 그림의 딸린 그림(마스크·대체 그림)을 가리키는 그리지 않는 이름도 뺀다(과제 12 앞 고침 검토 I1 — image-edit-masks.ts)
  const used = new Set(draws.map((d) => d.name).filter((n) => !dropNames.includes(n)));
  const deps = goneDependentNames(page.ctx, page.resources, dropNames.filter((n) => goneNames.includes(n)), used, nested);
  return {
    patches: plan.patches,
    dropNames: [...dropNames, ...deps],
    replacements: plan.replacements,
    goneNames,
    content: page.content,
    counts: {
      transformed: edits.filter((e) => e.delta !== undefined).length,
      removed: edits.filter((e) => e.removed === true).length,
      replaced: edits.filter((e) => e.replacement !== undefined).length,
    },
  };
}

/**
 * 글 패치와 그림 패치(둘 다 원본 바이트 기준, 묶음 안에서는 겹치지 않는다)를 하나로. 자리 차례이고 같은 자리면 끼워 넣기가 먼저(끝 차례 — applyPatches 의
 * 정렬과 같다). 두 묶음이 겹치면 image-edit-refused(line-overlap — draw 는 그 쪽 첫 그림 편집)
 */
export function mergePagePatches(line: readonly Patch[], image: readonly Patch[], draw: number): Patch[] {
  if (patchesClash(line, image)) throw imageRefused(draw, "line-overlap");
  return [...line, ...image].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** 출력 쪽의 자원에서 이름들이 가리키는 그림 객체(이름 빼기 전에 부른다). 그림이 아닌 값은 건너뛴다 */
export function goneImages(ctx: PDFContext, leaf: PDFDict, names: readonly string[]): GoneImage[] {
  const xobjects = subdict(ctx, pageResources(ctx, leaf), "XObject");
  const out: GoneImage[] = [];
  for (const name of names) {
    const raw = xobjects?.get(N(name));
    const stream = ctx.lookup(raw);
    if (stream instanceof PDFStream && !out.some((g) => g.stream === stream)) out.push({ ref: raw instanceof PDFRef ? raw : null, stream });
  }
  return out;
}

/**
 * 쪽 자원에 갈기의 새 그림을 달고(replacements — 계획의 이름) 그 쪽이 더 쓰지 않는 원래 이름(dropNames)을 뺀다. 둘 다 비면 쪽을 건드리지 않는다.
 * 쪽 /Resources·/XObject 는 얕은 사본으로 바꾼다(원래 사전은 그대로). 새 이름이 이미 있으면(계획과 어긋남) 쪽을 고치지 않고
 * EngineError("image-edit-refused", …, { image: { draw, why: "print" } }). 돌려주는 값 = 바꾸기 전 쪽의 간접 자원 사전 후보(resourceCandidates)
 */
export function attachImages(ctx: PDFContext, leaf: PDFDict, replacements: readonly { name: string; ref: PDFRef; draw: number }[], dropNames: readonly string[]): PDFRef[] {
  if (replacements.length === 0 && dropNames.length === 0) return [];
  const current = pageResources(ctx, leaf);
  const taken = replacements.find((r) => subdict(ctx, current, "XObject")?.has(N(r.name)) === true);
  if (taken !== undefined) throw imageRefused(taken.draw, "print");
  const old = [...resourceCandidates(ctx, [leaf])];
  const res = current?.clone(ctx) ?? ctx.obj({});
  const sub = lookupAs(ctx, res.get(N("XObject")), PDFDict)?.clone(ctx) ?? ctx.obj({});
  for (const name of dropNames) sub.delete(N(name));
  for (const r of replacements) sub.set(N(r.name), r.ref);
  res.set(N("XObject"), sub);
  leaf.set(N("Resources"), res);
  return old;
}

/** 갈기의 새 그림 객체를 그 자리에서 만들고(refNow — 쓸기 앞이라) 자원에 단다. 돌려주는 값은 attachImages 와 같다 */
export async function attachPageImages(ctx: PDFContext, leaf: PDFDict, write: PageImageWrite, shelf: ImageShelf | null): Promise<PDFRef[]> {
  if (write.replacements.length > 0 && shelf === null) throw new EngineError("internal", "갈아 끼울 그림 선반이 없습니다");
  const refs: { name: string; ref: PDFRef; draw: number }[] = [];
  for (const r of write.replacements) refs.push({ name: r.name, ref: await shelf!.refNow(r.asset), draw: r.draw });
  return attachImages(ctx, leaf, refs, write.dropNames);
}
