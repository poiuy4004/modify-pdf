// 가리기 영역을 그리고 고치는 기하(5단계 B1 과제 11b — 계획 D2·D22). 화면(ui/redact-gesture.ts·redact-keys.ts·RedactPanel.tsx)이 쓰는 순수 함수다.
// 영역은 늘 **상자 원점 기준 쪽 공간**(돌리기 전, y 위)의 축 정렬 사각형으로 저장한다(D2). 쪽 회전은 90° 단위라 화면에서 똑바른 사각형은 쪽 공간에서도
// 축 정렬 사각형이다 — 그래서 끌기는 쪽 공간 두 점의 경계 상자로 충분하고, 키·칸(보이는 방향이 뜻을 갖는 것)만 보이는 쪽(왼위 원점, y 아래)을 거친다.
import type { Box, Point, Rotation } from "./coords.ts";
import type { MarkArea } from "./mark-area.ts";
import type { PageSize } from "./object-geometry.ts";
import { pageToVisible, visiblePageSize, visibleToPage } from "./object-panel.ts";
import { normalizeRect, type Redaction } from "./redactions.ts";

/** 영역을 누른 곳: 몸통(옮기기) 또는 꼭짓점(크기 — 쪽 공간의 x0/x1·y0/y1 어느 쪽인가) */
export type AreaPart = "move" | { readonly x: 0 | 2; readonly y: 1 | 3 };

export interface AreaHit {
  readonly id: number;
  readonly applied: boolean;
  readonly part: AreaPart;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 끌어 그린 두 점(쪽 공간)의 영역. 너비나 높이가 REDACT_MIN_SIZE 보다 작으면 null(실수로 누른 것) */
export function drawnRect(a: Point, b: Point): Box | null {
  return normalizeRect([a.x, a.y, b.x, b.y]);
}

/**
 * 쪽 공간 점 p 가 닿은 영역(위에 그린 것 — id 가 큰 것 — 부터). tol: 꼭짓점·변 여유(쪽 단위).
 * 적용 전 영역은 꼭짓점 tol 안이면 크기, 안이면 옮기기. 적용된 영역은 늘 몸통(옮기지도 크기를 바꾸지도 않는다 — D21)
 */
export function areaHit(areas: readonly Redaction[], p: Point, tol: number): AreaHit | null {
  for (let i = areas.length - 1; i >= 0; i--) {
    const r = areas[i]!;
    const [x0, y0, x1, y1] = r.rect;
    if (!r.applied) {
      for (const x of [0, 2] as const) {
        for (const y of [1, 3] as const) {
          if (Math.abs(p.x - r.rect[x]) <= tol && Math.abs(p.y - r.rect[y]) <= tol) return { id: r.id, applied: false, part: { x, y } };
        }
      }
    }
    if (p.x >= x0 - tol && p.x <= x1 + tol && p.y >= y0 - tol && p.y <= y1 + tol) return { id: r.id, applied: r.applied, part: "move" };
  }
  return null;
}

/** 사각형을 d 만큼 옮기되 쪽 밖으로 나가지 않게(쪽보다 큰 쪽은 왼아래에 붙인다) */
function shifted(rect: Box, d: Point, size: PageSize): Box {
  const w = rect[2] - rect[0], h = rect[3] - rect[1];
  const x0 = clamp(rect[0] + d.x, 0, Math.max(0, size.width - w));
  const y0 = clamp(rect[1] + d.y, 0, Math.max(0, size.height - h));
  return [x0, y0, x0 + w, y0 + h];
}

/**
 * 끄는 동안·놓은 뒤의 영역: 몸통이면 from→to 만큼 옮기고(쪽 안으로), 꼭짓점이면 그 꼭짓점을 to(쪽 안으로 죈 점)로 옮긴다 — 반대편 꼭짓점은 그대로.
 * 크기가 REDACT_MIN_SIZE 보다 작아지면 null(놓아도 바꾸지 않는다)
 */
export function draggedRect(rect: Box, part: AreaPart, from: Point, to: Point, size: PageSize): Box | null {
  if (part === "move") return shifted(rect, { x: to.x - from.x, y: to.y - from.y }, size);
  const p = { x: clamp(to.x, 0, size.width), y: clamp(to.y, 0, size.height) };
  const ox = rect[part.x === 0 ? 2 : 0], oy = rect[part.y === 1 ? 3 : 1];
  return normalizeRect([ox, oy, p.x, p.y]);
}

/** 쪽 공간 사각형 → 보이는 쪽(왼위 원점, y 아래, 쪽 단위) 사각형 [x0, y0, x1, y1] */
function toVisibleRect(rect: Box, size: PageSize, r: Rotation): Box {
  const a = pageToVisible({ x: rect[0], y: rect[1] }, size, r), b = pageToVisible({ x: rect[2], y: rect[3] }, size, r);
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

/** 보이는 쪽 사각형 → 쪽 공간 사각형(정렬 — normalizeRect 를 거치지 않는다) */
function fromVisibleRect(v: Box, size: PageSize, r: Rotation): Box {
  const a = visibleToPage({ x: v[0], y: v[1] }, size, r), b = visibleToPage({ x: v[2], y: v[3] }, size, r);
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

/** 화면 방향(보이는 쪽, y 아래) 단위 벡터 */
const SCREEN: Readonly<Record<ArrowKey, Point>> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

/**
 * 키로 옮기기(move)·크기 바꾸기(resize). step 은 pt — 쪽 단위로는 step / userUnit. 화살표는 **화면 방향**이다(돌린 쪽에서도 → 는 화면 오른쪽).
 *  - move: 보이는 쪽에서 평행 이동, 쪽 밖으로 나가지 않게.
 *  - resize: 보이는 쪽의 오른쪽 변(←·→)이나 아래 변(↑·↓)을 옮긴다(→·↓ 넓힘, ←·↑ 좁힘), 쪽 밖으로 넓히지 않는다.
 * 바뀌지 않으면(쪽 끝에 붙음) 같은 사각형, 크기가 REDACT_MIN_SIZE 보다 작아지면 null
 */
export function keyedRect(rect: Box, how: "move" | "resize", key: ArrowKey, step: number, size: PageSize, userUnit: number, r: Rotation): Box | null {
  const vis = visiblePageSize(size, r);
  const v = toVisibleRect(rect, size, r);
  const d = step / userUnit, dir = SCREEN[key];
  let next: Box;
  if (how === "move") {
    const w = v[2] - v[0], h = v[3] - v[1];
    const x0 = clamp(v[0] + dir.x * d, 0, Math.max(0, vis.width - w)), y0 = clamp(v[1] + dir.y * d, 0, Math.max(0, vis.height - h));
    next = [x0, y0, x0 + w, y0 + h];
  } else {
    next = [v[0], v[1], clamp(v[2] + dir.x * d, v[0], Math.max(v[2], vis.width)), clamp(v[3] + dir.y * d, v[1], Math.max(v[3], vis.height))];
  }
  if (next.every((c, i) => c === v[i])) return rect;
  return normalizeRect(fromVisibleRect(next, size, r));
}

/**
 * 속성 패널의 「영역 넣기」 칸(보이는 쪽 기준 pt, 왼위 원점 — mark-area.ts 의 MarkArea 와 같은 꼴) → 쪽 공간 사각형. 쪽 밖은 잘라내고,
 * 남은 너비·높이가 REDACT_MIN_SIZE 보다 작으면 null
 */
export function areaRect(a: MarkArea, size: PageSize, userUnit: number, r: Rotation): Box | null {
  const vis = visiblePageSize(size, r);
  const x0 = clamp(a.x / userUnit, 0, vis.width), y0 = clamp(a.y / userUnit, 0, vis.height);
  const x1 = clamp((a.x + a.w) / userUnit, 0, vis.width), y1 = clamp((a.y + a.h) / userUnit, 0, vis.height);
  return normalizeRect(fromVisibleRect([x0, y0, x1, y1], size, r));
}
