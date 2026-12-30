// 기존 그림 편집의 문서 전체 이름 정리(5단계 A 과제 4 — 개정 1 D14′ (b)). 쪽마다의 이름 빼기(image-edit-write.ts attachImages)는 그 쪽 자원 사본만 고치므로,
// 여러 쪽이 나눠 쓰는 /XObject 사전에는 지운 그림의 이름이 남아 그림 자료가 쓸기 뒤에도 닿는다. 그래서 모든 쪽을 쓴 뒤 문서마다:
//  1) 지우거나 간 원래 그림 객체마다 결과에 들 쪽들(상태의 쪽 차례에 있는 그 문서의 쪽)과 그 쪽들의 폼·Type3 글리프에서 남은 실제 그리기를 센다
//     (image-draw-uses.ts drawnElsewhereSet — 판정 D10′ 의 sharedElsewhere 와 같은 걸음, 읽지 못하면 남았다고 본다). 지운 그림 모두를 한 번에 훑는다
//     (5단계 B2 정책 개정 — 그림마다 문서 전체를 훑으면 쪽 수 × 지운 그림 수에 비례해 큰 문서에서 쪽 하나 계획에 몇 초가 들었다).
//  2) 하나도 없으면 그 쪽들을 자원 정리의 이름 쓰임 걷기(build-resource-walk.ts ResourceWalk·build-name-use.ts NameUseRecorder)로 읽어, 그 객체를 가리키는
//     이름 가운데 아무 내용도 쓰지 않는 것을 닿는 모든 /XObject 사전에서 사본으로 뺀다(build-resources.ts replacePruned — 읽은 자원 사전 자리에만 바꿔 끼운다).
//     걷기는 이름 찾기 사슬의 모든 자리를 "썼다"로 적고 주석 모양도 읽으므로 1) 보다 넓게 남긴다 — 남은 것은 dataKept 로 알린다.
// 그 뒤의 쓸기(build.ts discardRemoved)가 닿지 않게 된 그림 자료를 버린다. dataKept = 쓸기 뒤에도 닿는 지우거나 간 그림 객체 수(D15).
import { PDFName, type PDFContext, type PDFDict, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";
import type { WatchSpec } from "./build-name-use.ts";
import { ResourceWalk } from "./build-resource-walk.ts";
import { replacePruned } from "./build-resources.ts";
import { isPageObject, reachableFrom } from "./build-sweep.ts";
import { drawnElsewhereSet } from "./image-draw-uses.ts";
import type { GoneImage } from "./image-edit-write.ts";

const NONE: ReadonlySet<number> = new Set();

/** 같은 객체는 하나로 */
export function uniqueGone(gone: readonly GoneImage[]): GoneImage[] {
  const out: GoneImage[] = [];
  for (const g of gone) if (!out.some((x) => x.stream === g.stream)) out.push(g);
  return out;
}

/** 문서 하나: leaves = 결과에 들 그 문서의 쪽들(패치를 쓴 뒤). 남은 그리기가 없는 지운·간 그림 객체의 이름을 닿는 /XObject 사전에서 뺀다. 뺀 이름 수 */
export function dropGoneImages(ctx: PDFContext, leaves: readonly PDFDict[], gone: readonly GoneImage[]): number {
  const pages = leaves.map((leaf) => ({ leaf, skip: NONE }));
  // 깊이 상한 밖 딸린 그림(overflow — image-edit-masks.ts)은 이름을 빼지 않는다: 남기고 남은 수(keptCount)에 센다(과제 12 앞 고침 2 — 재검토 N5)
  const candidates = uniqueGone(gone).filter((g): g is GoneImage & { readonly ref: PDFRef } => g.ref !== null && g.overflow !== true);
  const drawn = drawnElsewhereSet(ctx, new Set(candidates.map((g) => g.stream)), pages);
  const values = new Set<PDFRef>();
  for (const g of candidates) if (!drawn.has(g.stream)) values.add(g.ref);
  if (values.size === 0) return 0;
  const spec: WatchSpec = { subdicts: new Set(), values };
  const walk = new ResourceWalk(ctx, spec);
  for (const leaf of leaves) walk.page(leaf);
  return replacePruned(ctx, walk.names.usage, spec, new Set());
}

/**
 * 닿음(쓸기의 reach.objects)에 든 지운·간 그림 객체 수. 딸린 그림(maskOf — image-edit-masks.ts)은 그것이 딸린 지운 그림이 함께 닿으면 세지 않는다
 * (그 그림을 따라 남을 뿐 — 같은 지운 그림을 두 번 세지 않는다)
 */
export function keptCount(objects: ReadonlySet<PDFObject>, gone: readonly GoneImage[]): number {
  return uniqueGone(gone).filter((g) => objects.has(g.stream) && !(g.maskOf?.some((p) => objects.has(p)) ?? false)).length;
}

/**
 * 끼워 넣은 원본의 사본: 복사할 쪽들(leaves)에서 닿는 지운·간 그림 객체 수. 복사기(PDFObjectCopier)는 객체를 복제하므로 결과 문서의 닿음으로는 원본 객체를
 * 알아볼 수 없다 — 복사 전에 복사가 따라갈 것(쪽에서 닿는 것, 다른 쪽 안으로는 들어가지 않고 쪽의 /Parent 는 따라가지 않는다 — pruneSourceCopy 와 같은 닿음)으로 센다
 */
export function copyKeptCount(ctx: PDFContext, leaves: readonly PDFDict[], gone: readonly GoneImage[]): number {
  if (gone.length === 0) return 0;
  const own = new Set<PDFObject>(leaves);
  const reach = reachableFrom(ctx, [...leaves], {
    stopAt: (o) => isPageObject(o) && !own.has(o),
    skipKey: (dict, key) => own.has(dict) && key === PDFName.of("Parent"),
  });
  return keptCount(reach.objects, gone);
}
