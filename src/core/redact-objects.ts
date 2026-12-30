// 3단계 개체와 적용된 가리기 영역(5단계 B1 과제 11b — 계획 D10·D12·D17, 개정 1 M7·M17). 적용된 영역은 내려받기·미리보기 때 그 안의 개체를 지우므로
// 화면은 개체를 그 영역에 놓거나 옮길 때 알리고(D17), 영역에 걸친 메모는 흐리게 + 취소선으로 그린다(M17). 판정은 엔진이 지우는 규칙을 따른다:
//  - 도형·선·그리기(경로 칠하기)는 영역 안에 **다 들 때만** 지운다(D9 — 걸치기만 하면 남는다).
//  - 그림·글상자(새 그림 — D10 통째로, 글자 — 판정 상자가 걸치면)·글자 표시·메모(주석 — D12)는 **걸치면** 지운다.
//  - 메모는 규격 뷰어가 /Rect 왼위에 똑바로 세우는 아이콘이라 쪽 회전 0 의 상자(저장되는 /Rect)와 그리는 회전의 상자 둘 다 본다(M7).
import type { Box, Point, Rotation } from "./coords.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { noteIconBox, objectBounds } from "./object-geometry.ts";
import type { ObjectId, PageObject } from "./objects.ts";
import { boxesOverlap, boxInside } from "./redact-geometry.ts";
import { appliedOn } from "./redactions.ts";

/** 메모 아이콘이 적용된 영역(쪽 공간 사각형)에 걸치는가 — 회전 0 의 /Rect 상자와 그리는 회전 rotation 의 상자 가운데 하나라도 */
export function noteOverApplied(at: Readonly<Point>, applied: readonly Box[], rotation: Rotation): boolean {
  if (applied.length === 0) return false;
  const boxes = [noteIconBox(at, 0), noteIconBox(at, rotation)];
  return applied.some((a) => boxes.some((b) => boxesOverlap(a, b)));
}

/** 개체가 내려받기 때 적용된 영역 때문에 (전부 또는 일부) 지워지는가 */
export function objectHitsApplied(o: PageObject, applied: readonly Box[], rotation: Rotation): boolean {
  if (applied.length === 0) return false;
  if (o.kind === "note") return noteOverApplied(o.at, applied, rotation);
  const b = objectBounds(o, rotation);
  if (o.kind === "shape" || o.kind === "line" || o.kind === "ink") return applied.some((a) => boxInside(b, a));
  return applied.some((a) => boxesOverlap(a, b));
}

const sameBox = (a: Box, b: Box): boolean => a.every((v, i) => v === b[i]);

/** 그 쪽에서 자리(상자)가 그대로인 개체인가 — 새로 놓지도 옮기지도 않았다(색·글만 바꿈) */
function stayed(before: DocState, page: PageId, id: ObjectId, now: PageObject, rotation: Rotation): boolean {
  const prev = before.objects[id];
  if (prev === undefined || !(Object.hasOwn(before.layers, page) && before.layers[page]!.includes(id))) return false;
  return prev === now || sameBox(objectBounds(prev, rotation), objectBounds(now, rotation));
}

/**
 * before → after 사이에 적용된 영역에 새로 놓거나 옮긴 개체가 있는가(D17 알림). 자리가 그대로인 개체(색·글만 바꿈)는 보지 않는다.
 * rotationOf: 쪽의 그리는 회전(메모 아이콘 상자)
 */
export function placedIntoApplied(before: DocState, after: DocState, rotationOf: (page: PageId) => Rotation): boolean {
  for (const page of Object.keys(after.redactions)) {
    const applied = appliedOn(after, page).map((r) => r.rect);
    if (applied.length === 0 || !Object.hasOwn(after.layers, page)) continue;
    const rotation = rotationOf(page);
    for (const id of after.layers[page]!) {
      const o = after.objects[id];
      if (o !== undefined && !stayed(before, page, id, o, rotation) && objectHitsApplied(o, applied, rotation)) return true;
    }
  }
  return false;
}
