// 가리기 쓰기의 쪽 정리(5단계 B1 과제 6b — 계획 D12·D13·D14·D15, 개정 1 M8). redact-write.ts 가 내용을 쓴 쪽마다 부른다:
//  1) 지운 그리기의 그림 객체를 잡는다(이름 빼기 전에 — A 의 goneImages). 그 그림 사전의 /Alternates·/OPI·/Metadata 를 늘 뺀다(M8 — 결과 문서 객체 직접,
//     사본 없음: 대체 판은 같은 그림의 다른 판이라 다른 그리기에도 해가 없다).
//  2) 그 쪽 자원 사본에서 더 그리지 않는 그림 이름을 뺀다(A 의 attachImages — 첫 걸음). 문서 전체 이름 정리(dropGoneImages — 둘째 걸음)는 모든 쪽을 쓴 뒤 build.ts.
//  3) 대체 글 복제(D13): 그 쪽 자원 사본의 /Properties 사본에 원래 사전에서 dropKeys 를 뺀 복제를 새 이름으로 넣는다(나눠 쓰는 원래 사전은 그대로).
//     원래 이름 항목도 그 사본 안에서는 같은 복제로 바꾼다(최종 검토 C-1 — 원래 이름이 원래 사전을 가리킨 채 남으면 그 쪽만 쓰던 사전도
//     쪽 자원으로 닿아 쓸기가 지우지 않고, 대체 글이 파일에 남는다). 그 쪽의 다른 BDC 가 같은 이름을 써도 대체 글이 빠질 뿐(더 지우는 쪽).
//     다른 쪽·폼이 나눠 쓰는 원래 사전 객체는 고치지 않는다 — 그 쪽들은 자기 자원으로 원래 사전을 계속 가리킨다.
//  4) 그 쪽 /Annots 에서 계획의 주석을 뺀 새 배열을 건다(원래 배열은 고치지 않는다 — ownLeaf 의 얕은 복제는 직접 배열을 두 잎이 함께 가진다).
//  5) 쪽 딸린 자료 /Thumb·/PieceInfo·/Metadata 를 잎에서 뺀다(D14 — 잎은 그 쪽 것: 다시 짜기가 복제해 둔다).
import { PDFArray, PDFDict, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";
import type { RedactPageReport } from "../core/redact-report.ts";
import { pageResources } from "./build-resource-graph.ts";
import { attachImages, goneImages, type GoneImage } from "./image-edit-write.ts";
import { N } from "./pdf-name.ts";
import { withDependents } from "./image-edit-masks.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { RedactPagePlan } from "./redact-page.ts";
import type { PropertyRename } from "./redact-marked.ts";

type Extra = RedactPageReport["extrasRemoved"][number];
const EXTRAS: readonly Extra[] = ["Thumb", "PieceInfo", "Metadata"];
const IMAGE_EXTRAS = ["Alternates", "OPI", "Metadata"] as const;

export interface PageCleanup {
  readonly extrasRemoved: readonly Extra[];
  /** 그리기를 지운 그림 객체(남든 안 남든 — 문서 전체 이름 정리와 남은 수 셈) */
  readonly gone: readonly GoneImage[];
  readonly removedAnnots: readonly PDFRef[];
}

/**
 * 자원 사전(resources — 없으면 빈 것)의 얕은 사본을 만들고, 대체 글 복제를 그 사본의 /Properties 사본에 새 이름과 원래 이름 둘 다로 넣어 돌려준다(C-1).
 * 원래 이름의 사전을 찾지 못하면 빈 사전(대체 글이 없으므로 안전). renames 가 비면 /Properties 는 그대로 — 쪽 정리와 폼 사본(5단계 B2 과제 8b — 개정 1 I11)이 함께 쓴다.
 * 원래 자원 사전·/Properties·속성 사전은 고치지 않는다
 */
export function addPropertyCopiesTo(ctx: PDFContext, resources: PDFDict | undefined, renames: readonly PropertyRename[]): PDFDict {
  const res = resources?.clone(ctx) ?? ctx.obj({});
  if (renames.length === 0) return res;
  const props = lookupAs(ctx, res.get(N("Properties")), PDFDict)?.clone(ctx) ?? ctx.obj({});
  for (const r of renames) {
    const copy = lookupAs(ctx, props.get(N(r.from)), PDFDict)?.clone(ctx) ?? ctx.obj({});
    for (const k of r.dropKeys) copy.delete(N(k));
    props.set(N(r.to), copy);
    props.set(N(r.from), copy.clone(ctx));
  }
  res.set(N("Properties"), props);
  return res;
}

/** 쪽: 이름 속성 바꿈이 있으면 쪽 자원 사본에 대체 글 복제를 넣어 건다 */
function addPropertyCopies(ctx: PDFContext, leaf: PDFDict, renames: readonly PropertyRename[]): void {
  if (renames.length === 0) return;
  leaf.set(N("Resources"), addPropertyCopiesTo(ctx, pageResources(ctx, leaf), renames));
}

/** 지운(다시 쓴) 그림 객체의 /Alternates·/OPI·/Metadata 를 뺀다(M8 — 결과 문서 객체 직접. 그림이 아닌 XObject 는 건드리지 않는다). 폼 사본 쓰기도 쓴다 */
export function stripImageExtras(gone: readonly GoneImage[]): void {
  for (const g of gone) {
    if (g.stream.dict.get(N("Subtype")) === N("Image")) for (const k of IMAGE_EXTRAS) g.stream.dict.delete(N(k));
  }
}

/** 계획의 주석을 뺀 새 /Annots(비면 키를 뺀다) */
function dropAnnots(ctx: PDFContext, leaf: PDFDict, refs: readonly PDFRef[]): void {
  if (refs.length === 0) return;
  const list = lookupAs(ctx, leaf.get(N("Annots")), PDFArray)?.asArray() ?? [];
  const gone = new Set<unknown>(refs);
  const kept = list.filter((a) => !gone.has(a));
  if (kept.length === 0) leaf.delete(N("Annots"));
  else leaf.set(N("Annots"), ctx.obj(kept));
}

/** 내용을 쓴 쪽 하나를 정리한다(위 1~5) */
export function cleanRedactedPage(ctx: PDFContext, leaf: PDFDict, plan: RedactPagePlan): PageCleanup {
  // 딸린 그림(/Alternates 포함)은 지우기 전에 모은다 — 끝의 문서 전체 withDependents 가 이 목록을 합친다(과제 12 앞 고침 — 검토 I2)
  const gone = withDependents(ctx, goneImages(ctx, leaf, plan.removedImageNames));
  stripImageExtras(gone);
  attachImages(ctx, leaf, [], plan.goneImageNames);
  addPropertyCopies(ctx, leaf, plan.propertyRenames);
  dropAnnots(ctx, leaf, plan.annots);
  const extrasRemoved = EXTRAS.filter((k) => leaf.has(N(k)));
  for (const k of extrasRemoved) leaf.delete(N(k));
  return { extrasRemoved, gone, removedAnnots: plan.annots };
}
