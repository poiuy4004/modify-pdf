// 쪽 위 개체 끌기의 순수 계산(3단계 과제 12 — 스펙 4.2, 계획 설계 결정 21). 화면(useObjectPointer)이 끄는 동안 이 값으로 덧그리기를
// 그리고, 놓을 때 같은 값을 objects.change 로 한 번 보낸다 — 보이는 것과 들어가는 것이 같다. 좌표는 모두 쪽 공간이고 상태는 바꾸지 않는다.
//  - 손잡이·회전·선 끝은 "누른 자리에서 움직인 만큼"만 바꾼다(손잡이 한가운데를 누르지 않아도 처음 움직일 때 튀지 않는다).
//  - 결과는 늘 가운데가 쪽 안(clampCenter)이다 — 끄는 동안 보인 자리가 놓은 뒤의 자리다. 여럿 옮기기는 같은 변위로 죈다(groupDelta).
import { applyMatrix, type Point, type Rotation } from "./coords.ts";
import { objectPartOf, objectSerial } from "./content-key.ts";
import { DEG, SNAP_STEP } from "./frame-geometry.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { removeObjects } from "./object-ops.ts";
import {
  clampCenter, frameMatrix, groupDelta, moveLineEnd, moveObject, normalizeAngle, resizeFrame, topObjectAt, hitTest, type Handle, type PageSize,
} from "./object-geometry.ts";
import { MIN_OBJECT_SIZE, isBoxed, type Frame, type ObjectId, type PageObject } from "./objects.ts";
import { fitSignatureToPage, isSignatureText, resizeSignatureText } from "./signature-text.ts";

export type DragKind =
  | { readonly kind: "move"; readonly ids: readonly ObjectId[] }
  | { readonly kind: "resize"; readonly id: ObjectId; readonly handle: Handle }
  | { readonly kind: "rotate"; readonly id: ObjectId }
  | { readonly kind: "line-end"; readonly id: ObjectId; readonly end: "from" | "to" }
  | { readonly kind: "marquee" };

/** 누른 뒤 이만큼(CSS px) 움직여야 끌기다 — 그보다 적게 움직이고 떼면 누르기(고르기) */
export const DRAG_THRESHOLD_PX = 3;


/** 누른 자리에서 지금 자리까지(화면 px)가 끌기 문턱을 넘었는가 */
export function passedThreshold(start: Point, now: Point): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) >= DRAG_THRESHOLD_PX;
}

/** 손잡이의 쪽 공간 자리(돌린 상자의 꼭짓점·변 가운데) */
export function handlePoint(f: Frame, h: Handle): Point {
  const sx = h === "e" || h === "ne" || h === "se" ? 1 : h === "w" || h === "nw" || h === "sw" ? -1 : 0;
  const sy = h === "n" || h === "ne" || h === "nw" ? 1 : h === "s" || h === "se" || h === "sw" ? -1 : 0;
  return applyMatrix(frameMatrix(f), { x: (sx * f.w) / 2, y: (sy * f.h) / 2 });
}

/** 이미지와 서명(서명 표시가 있는 그린·글자·그림 서명)은 기본이 비율 고정 — Shift 로 푼다. 그 밖(자유 그리기 포함)은 기본이 자유 —
 * Shift 로 고정(스펙 4.2 "이미지·서명은 기본이 비율 고정"). 손잡이 끌기와 속성 패널의 너비·높이 칸(props-sections.tsx)이 함께 쓰는 술어 */
export function keepRatioDefault(o: PageObject): boolean {
  return o.kind === "image" || ((o.kind === "ink" || o.kind === "text") && o.signature === true);
}

/** 가운데에서 본 점의 방향각(도) — 위쪽(+y)이 0°, 시계 방향(object-geometry.ts rotateFrame 과 같은 규약). 가운데면 null */
function bearing(c: Point, p: Point): number | null {
  const dx = p.x - c.x, dy = p.y - c.y;
  return dx === 0 && dy === 0 ? null : Math.atan2(dx, dy) / DEG;
}

function resized(o: PageObject, handle: Handle, d: Point, shift: boolean, userUnit: number, size: PageSize): PageObject {
  if (!isBoxed(o)) return o;
  const hp = handlePoint(o.frame, handle);
  // 글자 서명: 글자 크기가 비율대로(Shift 무시 — 한 줄 글은 비율을 풀 수 없다. signature-text.ts). 쪽보다 커지지 않는다 — 놓은 뒤
  // text-flow 가 같은 셈으로 맞추므로 끄는 동안의 모습과 같다(과제 17 수정 3회차 — 재검토 I2)
  if (isSignatureText(o)) return fitSignatureToPage(resizeSignatureText(o, handle, { x: hp.x + d.x, y: hp.y + d.y }, userUnit), size, userUnit, handle).obj;
  const keepRatio = keepRatioDefault(o) !== shift;
  const frame = resizeFrame(o.frame, handle, { x: hp.x + d.x, y: hp.y + d.y }, { keepRatio, minSize: MIN_OBJECT_SIZE / userUnit });
  return { ...o, frame };
}

function rotated(o: PageObject, start: Point, now: Point, snap: boolean): PageObject {
  if (!isBoxed(o)) return o;
  const c = { x: o.frame.cx, y: o.frame.cy };
  const a0 = bearing(c, start), a1 = bearing(c, now);
  if (a0 === null || a1 === null) return o;
  const free = normalizeAngle(o.frame.angle + a1 - a0);
  const angle = snap ? normalizeAngle(Math.round(free / SNAP_STEP) * SNAP_STEP) : free;
  return angle === o.frame.angle ? o : { ...o, frame: { ...o.frame, angle } };
}

function lineEnd(o: PageObject, end: "from" | "to", d: Point, snap: boolean): PageObject {
  if (o.kind !== "line") return o;
  const p = o[end];
  const next = moveLineEnd(o, end, { x: p.x + d.x, y: p.y + d.y }, snap);
  // 두 끝이 겹치면 방향이 없는 선(값 검사가 거절)이 된다 — 그 자리는 앞 값으로 둔다
  return next.from.x === next.to.x && next.from.y === next.to.y ? o : next;
}

/** 그 쪽에 있는 개체만 */
function onPage(state: DocState, page: PageId, id: ObjectId): PageObject | undefined {
  const list = Object.hasOwn(state.layers, page) ? state.layers[page] : undefined;
  return list?.includes(id) && Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
}

/** 끌기 시작 상태(start)와 지금 포인터(쪽 공간), Shift 여부로 조작 중 개체 값을 만든다. 상태는 바꾸지 않는다 */
export function dragPreview(
  state: DocState,
  page: PageId,
  drag: DragKind,
  start: Point,
  now: Point,
  shift: boolean,
  size: PageSize,
  userUnit: number,
  /** 쪽의 그리는 회전(메모 아이콘의 가운데 — 과제 16) */
  rotation: Rotation = 0,
): Readonly<Record<ObjectId, PageObject>> {
  const d = { x: now.x - start.x, y: now.y - start.y };
  const out: Record<ObjectId, PageObject> = {};
  const put = (id: ObjectId, make: (o: PageObject) => PageObject): void => {
    const o = onPage(state, page, id);
    if (o === undefined) return;
    const next = make(o);
    // 바뀌지 않은 개체(글자 표시 옮기기 등)는 같은 객체 그대로
    out[id] = next === o ? o : clampCenter(next, size, rotation);
  };
  switch (drag.kind) {
    case "move": {
      // 여럿이면 같은 변위로 죈다(groupDelta — 개체마다 따로 죄면 대형이 깨진다)
      const objs = drag.ids.map((id) => onPage(state, page, id)).filter((o): o is PageObject => o !== undefined);
      const g = groupDelta(objs, d, size, rotation);
      for (const id of drag.ids) put(id, (o) => (o.kind === "mark" ? o : moveObject(o, g.x, g.y)));
      break;
    }
    case "resize":
      put(drag.id, (o) => resized(o, drag.handle, d, shift, userUnit, size));
      break;
    case "rotate":
      put(drag.id, (o) => rotated(o, start, now, shift));
      break;
    case "line-end":
      put(drag.id, (o) => lineEnd(o, drag.end, d, shift));
      break;
    case "marquee":
      break;
  }
  return out;
}

/** 중간 상태(설계 결정 21): 조작 중인 개체를 뺀 상태. 내용 판에서 그 개체들의 번호만 빠진다 */
export function withoutObjects(state: DocState, ids: readonly ObjectId[]): DocState {
  return ids.length === 0 ? state : removeObjects(state, ids);
}

/**
 * 보이는 그림(내용 판 drawnContent)에 없는 개체 — 덧그리기 층이 그린다. 판의 개체 부분(objectPartOf)이 비면 전부.
 * 보이는 그림이 옛 판이면(지금 없는 개체가 그려져 있다 — 바뀐 개체가 옛 자리에 있다) 아무것도 덧그리지 않는다: 새 자리를 덧그리면 두 번
 * 보인다. 그런 그림은 덧그리기가 못 그리는 개체가 있는 쪽에서만 남는다(나머지는 원래 쪽 밑그림으로 바뀐다 — viewer/draw-override.ts).
 * 바뀐 개체는 새 판이 올 때까지 옛 자리에 머문다(과제 12 수정 1회차 — 검토 I2)
 */
export function sketchTargets(objects: readonly { id: ObjectId; obj: PageObject }[], drawnContent: string): ObjectId[] {
  // 글 편집 부분("_" 뒤)은 개체 번호가 아니다 — 개체 부분만 읽는다(4단계 A)
  const drawnObjects = objectPartOf(drawnContent);
  if (drawnObjects === "") return objects.map(({ id }) => id);
  const drawn = drawnObjects.split(".");
  const serials = objects.map(({ obj }) => objectSerial(obj));
  const present = new Set(serials);
  if (drawn.some((s) => !present.has(s))) return [];
  const shown = new Set(drawn);
  return objects.filter((_, i) => !shown.has(serials[i]!)).map(({ id }) => id);
}

/**
 * 누른 자리의 개체: 위 것(목록 끝)부터. 이미 하나만 고른 그 개체를 같은 자리에서 다시 누르면(current) 그 아래에서 맞는 것 —
 * 맨 아래까지 가면 다시 맨 위. 맞는 것이 없으면 null
 */
export function pickObjectAt(
  objects: readonly { id: ObjectId; obj: PageObject }[],
  p: Point,
  tolerance: number,
  current: ObjectId | null,
  rotation: Rotation = 0,
): ObjectId | null {
  const top = topObjectAt(objects, p, tolerance, rotation);
  if (top === null || current === null) return top;
  const hits = objects.filter(({ obj }) => hitTest(obj, p, tolerance, rotation)).map(({ id }) => id).reverse(); // 위 → 아래
  const i = hits.indexOf(current);
  return i < 0 ? top : hits[(i + 1) % hits.length]!;
}
