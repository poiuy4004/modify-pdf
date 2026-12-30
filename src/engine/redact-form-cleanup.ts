// 사본을 뜬 원래 폼의 둘째 걸음(5단계 B2 과제 8b — 계획 D17·D19, 개정 1 C1). 쪽 쓰기는 그 쪽(과 폼 사본) 자원에서만 원래 폼 이름을 빼므로,
// 여러 쪽이 나눠 쓰는 /XObject 사전(코퍼스 폼 42/65)에는 원래 폼 이름이 남아 쓸기 뒤에도 원래 폼 내용이 닿는다. 그래서 모든 쪽을 쓴 뒤 문서마다:
//  1) 사본을 뜬 원래 폼마다 결과에 들 쪽들(+ 그 쪽들의 폼·Type3 글리프)에서 남은 그리기를 찾는다(image-draw-uses.ts — isXObjectDrawnElsewhere 와 같은 걸음,
//     폼은 쪽 수준부터 이름으로 찾는다, 읽지 못하면 남았다고 본다).
//  2) 하나도 없으면 ResourceWalk·replacePruned 로 닿는 모든 /XObject 사전에서 그 이름을 사본으로 뺀다.
// 걸음은 그림 둘째 걸음(image-edit-cleanup.ts dropGoneImages — 27~35행)과 같은 꼴이라 그것을 그대로 쓴다(대상이 폼이어도 판정이 같은 걸음이다).
// formKeptCount = 쓸기 뒤에도 결과에서 닿는 원래 폼 수(D19 — formObjectsKept, imageObjectsKept 와 같은 셈).
import type { PDFContext, PDFDict, PDFObject, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { dropGoneImages, keptCount } from "./image-edit-cleanup.ts";

/** 사본을 뜬 원래 폼(직접 스트림이면 ref 가 null — 이름 빼기로만 닿지 않게 된다) */
export interface GoneForm { readonly stream: PDFStream; readonly ref: PDFRef | null }

/** 문서 하나: leaves = 결과에 들 그 문서의 쪽들(쓰기 뒤). 남은 그리기가 없는 원래 폼의 이름을 닿는 /XObject 사전에서 뺀다. 뺀 이름 수 */
export function dropGoneForms(ctx: PDFContext, leaves: readonly PDFDict[], gone: readonly GoneForm[]): number {
  return dropGoneImages(ctx, leaves, gone);
}

/** 닿음(쓸기의 reach.objects)에 든 원래 폼 수(같은 객체는 하나로) */
export function formKeptCount(objects: ReadonlySet<PDFObject>, gone: readonly GoneForm[]): number {
  return keptCount(objects, gone);
}
