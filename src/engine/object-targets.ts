// 결과 쪽 차례(쪽 객체 ref)와 상태의 쪽 차례를 짝지어 개체 써넣기의 대상을 만든다(3단계 과제 6). 저장(build.ts rewritePipeline)과
// 미리보기(page-preview.ts)가 함께 쓴다. 대상의 보이는 영역은 그 쪽 잎에서 화면(PDF.js)과 같은 규칙으로 읽는다(page-geometry.ts).
import { PDFPageLeaf } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { objectsOn } from "../core/doc-state.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import type { ObjectTarget } from "./draw-objects.ts";
import { EngineError } from "./errors.ts";
import { pageGeometry } from "./page-geometry.ts";

/**
 * refs[i] 는 상태 order[i] 쪽의 결과 쪽 객체. 개체가 있는 쪽만 대상이 된다(그리는 순서 = layers 차례).
 * 결과 쪽마다 쪽 잎이 따로여야 한다(덧붙임 A4 — 같은 잎을 두 번 감싸면 다른 자리의 개체가 함께 그려진다). 다시 짜기가 이미
 * 복제해 두므로(build-pages.ts ownLeaf) 겹치면 내부 오류다.
 */
export function objectTargets(ctx: PDFContext, refs: readonly PDFRef[], order: readonly PageId[], state: DocState): ObjectTarget[] {
  if (refs.length !== order.length) throw new EngineError("internal", "결과 쪽 수가 상태와 다릅니다");
  if (new Set(refs).size !== refs.length) throw new EngineError("internal", "결과의 두 쪽이 같은 쪽 객체를 가리킵니다");
  const targets: ObjectTarget[] = [];
  order.forEach((page, i) => {
    const ids = objectsOn(state, page);
    if (ids.length === 0) return;
    const objects: { id: ObjectId; obj: PageObject }[] = [];
    for (const id of ids) {
      const obj = Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
      if (obj === undefined) throw new EngineError("internal", `쪽 목록의 개체가 상태에 없습니다: ${id}`);
      objects.push({ id, obj });
    }
    const pageRef = refs[i] as PDFRef;
    const leaf = ctx.lookup(pageRef);
    if (!(leaf instanceof PDFPageLeaf)) throw new EngineError("internal", "결과 쪽 객체가 쪽이 아닙니다");
    targets.push({ leaf, pageRef, geometry: pageGeometry(leaf), objects });
  });
  return targets;
}
