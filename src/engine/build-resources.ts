// 나눠 쓰는 자원에서 지운 쪽의 몫 빼기(스펙 6.2 "지운 쪽에만 있던 그림이 나오지 않는다", 설계 결정 10 ②, 과제 6 brief 7-1·덧붙임).
// 여러 쪽이(또는 여러 쪽이 그리는 양식·무늬·Type3 글꼴·마스크·주석 모양이) 자원 사전이나 그 하위 사전을 나눠 쓰면, 지운 쪽만 쓰던
// 그림이 그 사전에 이름으로 남아 닿는 객체가 된다. 그래서:
//  1) 정리 대상(targets) = 원본 문서의 쪽 트리 기준으로, 결과에서 빠진 쪽의 자원에서 양식 XObject·무늬·Type3 글꼴·소프트 마스크·
//     주석 모양을 따라 닿는 모든 자원 사전의 범주 하위 사전(build-resource-graph.ts — 과제 6 검토 C1). 원본 기준이어야 한다 —
//     결과 문서에서 "두 쪽 이상이 쓰는가"를 세면 일부만 끼워 넣은 원본에서 0 이 나와 정리가 돌지 않는다(과제 1 검토 Important 3).
//  2) 남는 쪽들의 자원에서 정리 대상이 하나도 닿지 않으면 아무것도 하지 않는다(쪽마다 자원이 따로인 흔한 문서는 여기서 끝).
//  3) 닿으면 남는 쪽을 모두 읽어(build-resource-walk.ts) 지켜보는 하위 사전마다 쓰는 이름을 모으고, 안 쓰는 이름을 뺀 사본으로
//     바꿔 끼운다 — 읽은 자원 사전(holders)에만. 지켜보는 하위 사전은 정리 대상 하위 사전(뺄 것: 안 쓰는 이름 모두)과, 정리할 값
//     (정리 대상 하위 사전에 든 간접 값 — 쪽마다 따로인 사전이 같은 값 목록을 들고 있는 경우, 과제 6 재검토 6-I2)을 담은 하위 사전
//     (뺄 것: 그 값을 가리키는 안 쓰는 이름)이다. /ColorSpace·/Properties·/ProcSet 은 건드리지 않는다.
//  4) 확인(assertTargetsGone): 버리기 뒤에 ① 남는 내용이 쓰고 뺄 이름이 없었던 것 말고는 정리 대상 하위 사전이 닿으면 안 되고,
//     ② 남는 내용이 이름으로 쓰지 않는(남는 주석 /AP 가 바로 가리키는 것도 아닌) 정리할 값이 닿으면 안 된다(다른 길로 아직 닿으면 지운 쪽의 몫이 남는다) — 닿으면 저장 실패.
//     지운 쪽의 주석 모양에서 닿는 것도 확인한다(과제 7: 위젯·답글·팝업의 짝을 정리한 뒤라 면제하지 않는다).
// 양식 기본 자원(/AcroForm /DR)의 /Font 는 양식 칸 /DA 가 이름으로 쓰는 문서 수준 자원이라 모든 이름을 쓰는 것으로 본다(정리하지 않고
// 확인도 통과 — 과제 6 검토 I4). 그래서 /DR /Font 에 든 지운 쪽 전용 글꼴은 남는다(받아들인 한계). /DR 의 다른 범주(/XObject 등)는 이름으로
// 쓰는 곳이 없어 읽은 자원 사전처럼 정리한다 — /DR 이 쪽 자원과 같은 객체이거나 하위 사전을 나눠 써도 지운 쪽 그림이 남지 않는다.
import { PDFArray, PDFDict, PDFName, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { ScanOptions } from "./scan-shared.ts";
import { RESOURCE_CATEGORIES, collectTargets, pageResources, subdict } from "./build-resource-graph.ts";
import type { TargetSet } from "./build-resource-graph.ts";
import { ResourceWalk } from "./build-resource-walk.ts";
import type { NameUse, WatchSpec } from "./build-name-use.ts";
import { isPageObject, reachableFrom } from "./build-sweep.ts";
import type { Reach } from "./build-sweep.ts";
import { unsafeResult } from "./build-sweep.ts";
import type { PageRebuild } from "./build-pages.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 정리 대상과, 정리 뒤 버리기 뒤에 닿아도 되는 것 */
export interface ResourceTargets extends TargetSet {
  /** 남는 내용이 쓰고 뺄 이름이 없었던 정리 대상 하위 사전, 또는 /DR /Font 에서 닿는 것(버리기 뒤에 닿아도 된다) */
  readonly verified: Set<PDFDict>;
  /** 남는 내용이 이름으로 쓰는 값과 남는 주석 /AP 가 가리키는 것(그 안에서 가리키는 것 포함 — /Resources 는 따라가지 않는다: 읽어서 따로 적는다), /DR /Font 에서 닿는 것 */
  readonly keptValues: Set<PDFRef>;
}

/** 빠지는 쪽(잎)들의 자원에서 닿는 정리 대상 하위 사전과 값 */
export function resourceTargets(ctx: PDFContext, removedLeaves: readonly PDFDict[]): ResourceTargets {
  return { ...collectTargets(ctx, removedLeaves), verified: new Set(), keptValues: new Set() };
}

const RESOURCES = N("Resources");
const stopAtPages = { stopAt: (o: PDFObject) => isPageObject(o) };

/** roots 에서 (내용은 읽지 않고 객체 그래프만 — 쪽 객체 안으로는 들어가지 않는다) 닿는 정리 대상 하위 사전이 있는가와, 닿는 정리할 값 */
function watchedReach(ctx: PDFContext, roots: readonly (PDFObject | undefined)[], spec: WatchSpec): { subdicts: boolean; values: Set<PDFRef> } {
  const reach = reachableFrom(ctx, roots, stopAtPages);
  return { subdicts: [...spec.subdicts].some((t) => reach.objects.has(t)), values: new Set([...spec.values].filter((v) => reach.refs.has(v))) };
}

/**
 * 읽은 결과대로 지켜본 하위 사전에서 뺄 이름을 빼 사본으로 바꿔 끼운다. 읽지 못한 내용에서 닿는 하위 사전은 건드리지 않는다. 뺀 이름 수.
 * 기존 그림 편집의 문서 전체 이름 정리(image-edit-cleanup.ts — 5단계 A 과제 4)도 정리할 값만 지켜보는 spec 으로 쓴다
 */
export function replacePruned(ctx: PDFContext, usage: NameUse, spec: WatchSpec, verified: Set<PDFDict>): number {
  const partial = usage.unknown.length > 0 ? reachableFrom(ctx, usage.unknown, stopAtPages).objects : new Set<PDFObject>();
  let removed = 0;
  for (const [sub, holders] of usage.holders) {
    if (partial.has(sub)) continue; // 일부만 읽었을 수 있다 — 남는 값이면 확인 단계가 저장 실패로 만든다
    const used = usage.used.get(sub) ?? new Set<string>();
    const whole = spec.subdicts.has(sub);
    const drop = sub.entries()
      .filter(([k, v]) => !used.has(k.decodeText()) && (whole || (v instanceof PDFRef && spec.values.has(v))))
      .map(([k]) => k);
    if (drop.length === 0) {
      if (whole) verified.add(sub);
      continue;
    }
    const copy = sub.clone(ctx); // 원래 사전은 그대로 둔다(읽지 않은 다른 곳이 가리키면 확인 단계가 잡는다)
    for (const k of drop) copy.delete(k);
    removed += drop.length;
    let ref: PDFRef | undefined;
    for (const [holder, cat] of holders) {
      const name = PDFName.of(cat);
      if (holder.get(name) instanceof PDFRef) holder.set(name, (ref ??= ctx.register(copy)));
      else holder.set(name, copy);
    }
  }
  return removed;
}

/** 쪽(잎)의 자원 사전 범주 하위 사전에 바로 든 values 의 값 */
function listed(ctx: PDFContext, leaf: PDFDict, values: ReadonlySet<PDFRef>): PDFRef[] {
  const r = pageResources(ctx, leaf);
  return RESOURCE_CATEGORIES.flatMap((cat) => subdict(ctx, r, cat)?.values() ?? []).filter((v): v is PDFRef => v instanceof PDFRef && values.has(v));
}

/** 정리할 값을 일찍 확인하도록 읽을 차례: 그 값을 바로 나열한 쪽부터, 나열한 쪽이 적은(드문) 값을 가진 쪽 먼저. 나머지는 원래 차례 */
function readingOrder(ctx: PDFContext, keptLeaves: readonly PDFDict[], candidates: ReadonlySet<PDFRef>): PDFDict[] {
  const lists = new Map(keptLeaves.map((leaf) => [leaf, listed(ctx, leaf, candidates)] as const));
  const count = new Map<PDFRef, number>();
  for (const refs of lists.values()) for (const v of new Set(refs)) count.set(v, (count.get(v) ?? 0) + 1);
  const rarity = (leaf: PDFDict) => Math.min(...(lists.get(leaf) ?? []).map((v) => count.get(v) ?? Infinity));
  const first = keptLeaves.filter((leaf) => (lists.get(leaf)?.length ?? 0) > 0).sort((a, b) => rarity(a) - rarity(b));
  const rest = keptLeaves.filter((leaf) => (lists.get(leaf)?.length ?? 0) === 0);
  return [...first, ...rest];
}

/**
 * 남는 쪽들을 읽는다. 정리 대상 하위 사전이 닿지 않고(shared 거짓) 닿는 정리할 값(candidates)을 모두 남는 내용이 이름으로 쓴 것이
 * 확인되면 거기서 멈춘다 — 남는 쪽이 모두 쓰는 값이면 뺄 것이 없다(흔한 문서: 쪽마다 따로인 자원 사전이 같은 글꼴을 가리킴).
 * 일찍 확인되도록 readingOrder 차례로 읽는다. 끝까지 읽었으면 참
 */
function readKept(ctx: PDFContext, walk: ResourceWalk, keptLeaves: readonly PDFDict[], shared: boolean, candidates: Set<PDFRef>): boolean {
  const used = walk.names.usage.usedValues;
  for (const leaf of shared ? keptLeaves : readingOrder(ctx, keptLeaves, candidates)) {
    walk.page(leaf);
    if (shared) continue;
    for (const v of candidates) if (used.has(v)) candidates.delete(v);
    if (candidates.size === 0) return false;
  }
  return true;
}

/** 남는 쪽 주석의 /AP 값: 모양 스트림은 이름 없이 바로 가리켜 남으므로(읽어서 쓴 이름은 따로 적는다) 남는 값이다(검토 r3 Minor 1) */
function appearanceValues(ctx: PDFContext, keptLeaves: readonly PDFDict[]): PDFObject[] {
  const annots = keptLeaves.flatMap((leaf) => lookupAs(ctx, leaf.get(N("Annots")), PDFArray)?.asArray() ?? []);
  return annots.map((a) => lookupAs(ctx, a, PDFDict)?.get(N("AP"))).filter((v): v is PDFObject => v !== undefined);
}

/**
 * 남는 쪽(keptLeaves)들(과 양식 기본 자원 formDefaults)을 읽고, 지켜보는 하위 사전에서 안 쓰는 이름을 뺀 사본으로 바꿔 끼운다.
 * 뺀 이름 수. 확신할 수 없으면(읽지 못한 내용에서 정리 대상 하위 사전이 닿음, 시간·양 한도) unsafeResult.
 */
export function pruneTargets(ctx: PDFContext, keptLeaves: readonly PDFDict[], targets: ResourceTargets, options: ScanOptions = {}, formDefaults?: PDFDict): number {
  const spec: WatchSpec = {
    subdicts: new Set([...targets.subdicts].filter((t) => !targets.verified.has(t))),
    values: new Set([...targets.values].filter((v) => !targets.keptValues.has(v))),
  };
  const roots = [...keptLeaves.flatMap((leaf) => [pageResources(ctx, leaf), leaf.get(N("Annots"))]), formDefaults];
  const reached = watchedReach(ctx, roots, spec);
  if (!reached.subdicts && reached.values.size === 0) return 0;
  const walk = new ResourceWalk(ctx, spec, options);
  const candidates = new Set(reached.values);
  const whole = readKept(ctx, walk, keptLeaves, reached.subdicts, candidates);
  let removed = 0;
  if (whole) {
    if (formDefaults !== undefined) walk.holdOnly(formDefaults);
    removed = replacePruned(ctx, walk.names.usage, spec, targets.verified);
  }
  const kept = reachableFrom(ctx, [...walk.names.usage.usedValues, ...appearanceValues(ctx, keptLeaves)], { ...stopAtPages, skipKey: (_, key) => key === RESOURCES });
  for (const ref of kept.refs) targets.keptValues.add(ref);
  return removed;
}

/** 닿는 것(reach) 가운데 남아 있으면 안 되는 정리 대상 하위 사전·값이 있으면 저장 실패 */
export function assertTargetsGone(reach: Reach, targets: ResourceTargets): void {
  for (const t of targets.subdicts) {
    if (targets.verified.has(t)) continue;
    if (reach.objects.has(t)) throw unsafeResult("지운 쪽이 쓰던 자원이 다른 길로 아직 닿음");
  }
  for (const v of targets.values) {
    if (targets.keptValues.has(v)) continue;
    if (reach.refs.has(v)) throw unsafeResult(`지운 쪽만 쓰던 자원(${v.tag})이 다른 길로 아직 닿음`);
  }
}

/**
 * 양식 기본 자원(/AcroForm /DR). 그 /Font 에서 닿는 정리 대상 하위 사전은 verified 로, 값은 keptValues 로 둔다(모든 이름을 쓰는
 * 문서 수준 자원 — 과제 6 검토 I4). /DR 사전(다른 범주를 읽은 자원 사전처럼 정리하도록)을 돌려준다
 */
function keepFormDefaults(pdf: PDFDocument, targets: ResourceTargets): PDFDict | undefined {
  const ctx = pdf.context;
  const dr = lookupAs(ctx, lookupAs(ctx, pdf.catalog.get(N("AcroForm")), PDFDict)?.get(N("DR")), PDFDict);
  const fonts = dr?.get(N("Font"));
  if (fonts === undefined) return dr;
  const reach = reachableFrom(ctx, [fonts], stopAtPages);
  for (const t of targets.subdicts) if (reach.objects.has(t)) targets.verified.add(t);
  for (const ref of reach.refs) targets.keptValues.add(ref);
  return dr;
}

/**
 * 쪽을 뺀 저장에서, 결과 쪽이 쓰지 않는 자원 이름을 나눠 쓰는 자원 사전에서 뺀다(바탕 문서 몫 — 끼워 넣은 원본의 몫은
 * rebuildPages 가 복사 전에 원본 사본에서 pruneSourceCopy 로 이미 했다). 뺀 이름 수. 확신할 수 없으면 EngineError.
 * 정리 대상은 rebuildPages 가 쪽 트리를 바꾸기 전에 원본 쪽 트리 기준으로 구해 rebuilt.baseTargets 에 넘긴다.
 */
export function pruneSharedResources(pdf: PDFDocument, rebuilt: PageRebuild, options?: ScanOptions): number {
  const ctx = pdf.context;
  const dr = keepFormDefaults(pdf, rebuilt.baseTargets);
  const keptBase = rebuilt.basePlaced.map((ref) => ctx.lookup(ref, PDFDict));
  return pruneTargets(ctx, keptBase, rebuilt.baseTargets, options, dr);
}

/**
 * 끼워 넣는 원본의 새로 읽은 사본(doc)에서, 복사할 쪽(kept, 원본 쪽 번호)이 쓰지 않는 자원 이름을 정리한 뒤,
 * 복사로 함께 넘어갈 것(남는 쪽에서 닿는 것 — 다른 쪽 객체 안으로는 들어가지 않는다: 복사 뒤 빈 껍데기가 된다)에
 * 지운 쪽의 몫이 남지 않는지 확인한다. 뺀 이름 수.
 */
export function pruneSourceCopy(doc: PDFDocument, kept: readonly number[], options?: ScanOptions): number {
  const ctx = doc.context;
  const leaves = doc.getPages().map((p) => p.node as PDFDict);
  const keep = new Set(kept);
  const keptLeaves = leaves.filter((_, i) => keep.has(i));
  const targets = resourceTargets(ctx, leaves.filter((_, i) => !keep.has(i)));
  if (targets.subdicts.size === 0) return 0;
  const removed = pruneTargets(ctx, keptLeaves, targets, options);
  const keptSet = new Set<PDFObject>(keptLeaves);
  const roots = keptLeaves.flatMap((leaf) => [leaf, pageResources(ctx, leaf)]);
  const reach = reachableFrom(ctx, roots, {
    stopAt: (o) => isPageObject(o) && !keptSet.has(o),
    skipKey: (dict, key) => keptSet.has(dict) && key === PDFName.of("Parent"), // 복사는 쪽의 /Parent 를 떼고 상속 값을 쪽에 적는다
  });
  assertTargetsGone(reach, targets);
  return removed;
}
