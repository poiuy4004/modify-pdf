// 개체 기하(3단계 계획 설계 결정 2·3·4, 스펙 4.2). 엔진·조작부·가벼운 미리보기가 같은 함수를 써서 화면과 저장이 같아진다.
// 좌표는 모두 쪽 공간(왼쪽 아래 원점, x 오른쪽·y 위, 쪽 회전 전). 값은 바꾸지 않고 새로 만든다.

import { applyMatrix } from "./coords.ts";
import type { Box, Point, Rotation } from "./coords.ts";
import { FONT_SIZE_RANGE, NOTE_ICON_SIZE, STROKE_WIDTH_RANGE, isBoxed } from "./objects.ts";
import type { Frame, InkObject, LineObject, PageObject } from "./objects.ts";
import { DEG, SNAP_STEP, frameMatrix } from "./frame-geometry.ts";
import { SMOOTH_MAX_DEVIATION, flattenCubic, inkPathsInPage, inkStrokesInPage } from "./ink.ts";

// 상자 변환은 frame-geometry.ts 에 있다(ink.ts 와 함께 쓰므로). 원래 이 파일의 공개 이름이라 그대로 다시 내보낸다
export { frameMatrix, ratioToPage } from "./frame-geometry.ts";

export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export interface PageSize { readonly width: number; readonly height: number } // 쪽 공간


/** 쪽 공간 점 → 상자 로컬(회전의 역은 전치) */
function toLocal(f: Frame, p: Point): Point {
  const t = f.angle * DEG;
  const c = Math.cos(t), s = Math.sin(t);
  const dx = p.x - f.cx, dy = p.y - f.cy;
  return { x: c * dx - s * dy, y: s * dx + c * dy };
}

export function frameCorners(f: Frame): readonly [Point, Point, Point, Point] {
  const m = frameMatrix(f);
  const hw = f.w / 2, hh = f.h / 2;
  return [
    applyMatrix(m, { x: -hw, y: hh }),
    applyMatrix(m, { x: hw, y: hh }),
    applyMatrix(m, { x: hw, y: -hh }),
    applyMatrix(m, { x: -hw, y: -hh }),
  ];
}

function boundsOf(points: readonly Readonly<Point>[], pad: number): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

/** 글자 표시의 사각 영역 하나(8개 수: 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래)를 둘레 순서(왼위·오위·오아·왼아)로 */
function quadAt(quads: readonly number[], i: number): [Point, Point, Point, Point] {
  const q = (k: number): Point => ({ x: quads[i + 2 * k]!, y: quads[i + 2 * k + 1]! });
  return [q(0), q(1), q(3), q(2)];
}

function quadPoints(quads: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < quads.length; i += 2) out.push({ x: quads[i]!, y: quads[i + 1]! });
  return out;
}

// 쪽의 그리는 회전마다 보이는 오른쪽·아래가 쪽 공간에서 어느 방향인가(object-panel.ts 의 pageToVisible 과 같은 규약 — 그 모듈이 이 모듈을
// 가져오므로 여기 따로 둔다. 시험이 둘을 맞춰 본다)
const VISIBLE_AXES: Readonly<Record<Rotation, { readonly right: Point; readonly down: Point }>> = {
  0: { right: { x: 1, y: 0 }, down: { x: 0, y: -1 } },
  90: { right: { x: 0, y: 1 }, down: { x: 1, y: 0 } },
  180: { right: { x: -1, y: 0 }, down: { x: 0, y: 1 } },
  270: { right: { x: 0, y: -1 }, down: { x: -1, y: 0 } },
};

/**
 * 메모 아이콘이 화면에서 차지하는 쪽 공간 상자(3단계 과제 16 — 덧붙임 A7 판정). 아이콘은 규격 뷰어(poppler 실측 — /F NoRotate)처럼 /Rect 의
 * 왼위 꼭짓점 at 에서 화면에 똑바로 서므로, at 에서 보이는 오른쪽·아래로 20 단위다. 회전 0 이면 저장되는 /Rect 그대로다
 */
export function noteIconBox(at: Readonly<Point>, rotation: Rotation = 0): Box {
  const { right, down } = VISIBLE_AXES[rotation];
  const far = { x: at.x + (right.x + down.x) * NOTE_ICON_SIZE, y: at.y + (right.y + down.y) * NOTE_ICON_SIZE };
  return [Math.min(at.x, far.x), Math.min(at.y, far.y), Math.max(at.x, far.x), Math.max(at.y, far.y)];
}

/**
 * 쪽 공간 축 정렬 [x0, y0, x1, y1]. 선은 굵기 절반, 그리기는 실제로 그려지는 곡선(편 것)의 상자를 width 절반만큼 넓힌다.
 * 그 밖은 기하만이다 — 도형의 선 굵기·화살촉 폭은 넣지 않으므로 그것이 필요한 쪽(다시 그릴 영역 등)이 더한다.
 */
export function objectBounds(o: PageObject, rotation: Rotation = 0): Box {
  switch (o.kind) {
    case "image":
    case "text":
    case "shape":
      return boundsOf(frameCorners(o.frame), 0);
    case "ink":
      return grow(inkCurveBox(o), o.width / 2);
    case "line":
      return boundsOf([o.from, o.to], o.strokeWidth / 2);
    case "mark":
      return boundsOf(quadPoints(o.quads), 0);
    case "note":
      return noteIconBox(o.at, rotation);
  }
}

/** 상자 = (cx, cy), 선 = 두 끝 가운데, 메모 = 아이콘 가운데(쪽의 그리는 회전 rotation 에서 — noteIconBox), 글자 표시 = 첫 사각 영역 가운데 */
export function objectCenter(o: PageObject, rotation: Rotation = 0): Point {
  if (isBoxed(o)) return { x: o.frame.cx, y: o.frame.cy };
  switch (o.kind) {
    case "line":
      return { x: (o.from.x + o.to.x) / 2, y: (o.from.y + o.to.y) / 2 };
    case "note": {
      const [x0, y0, x1, y1] = noteIconBox(o.at, rotation);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    }
    case "mark": {
      const q = quadAt(o.quads, 0);
      return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
    }
  }
}

/** 점과 선분 사이 거리(길이 0 선분은 점까지 거리) */
function segmentDistance(p: Point, a: Readonly<Point>, b: Readonly<Point>): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** 볼록 사각형 안(둘레 방향 무관) 또는 둘레에서 tolerance 안 */
function inQuad(q: readonly Point[], p: Point, tolerance: number): boolean {
  let pos = 0, neg = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross > 0) pos++;
    else if (cross < 0) neg++;
  }
  if (pos === 0 || neg === 0) return true;
  for (let i = 0; i < 4; i++) if (segmentDistance(p, q[i]!, q[(i + 1) % 4]!) <= tolerance) return true;
  return false;
}

const inBox = (b: Box, p: Point): boolean => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];
const boxesMeet = (a: Box, b: Box): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** 그리기 점(꺾은선 꼭짓점)의 상자. 곡선은 모든 점을 지나므로 곡선 상자의 안쪽이고, 곡선은 꺾은선에서 SMOOTH_MAX_DEVIATION 안이다 */
function inkVertexBox(o: InkObject): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of inkStrokesInPage(o)) {
    for (let i = 0; i + 1 < s.length; i += 2) {
      x0 = Math.min(x0, s[i]!); x1 = Math.max(x1, s[i]!);
      y0 = Math.min(y0, s[i + 1]!); y1 = Math.max(y1, s[i + 1]!);
    }
  }
  return [x0, y0, x1, y1];
}

const grow = (b: Box, d: number): Box => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];

// 그리기 곡선의 상자·거리. 3차 베지어 구간은 네 조절점의 볼록 껍질 안에 있으므로, 조절점 상자로 판가름이 나는 구간은 펴지 않는다
// (결과는 모든 구간을 편 것 — flattenPath — 과 같다)

/** 네 점의 축 정렬 상자 */
function controlBox(a: Point, s: { readonly c1: Point; readonly c2: Point; readonly p: Point }): Box {
  return [
    Math.min(a.x, s.c1.x, s.c2.x, s.p.x), Math.min(a.y, s.c1.y, s.c2.y, s.p.y),
    Math.max(a.x, s.c1.x, s.c2.x, s.p.x), Math.max(a.y, s.c1.y, s.c2.y, s.p.y),
  ];
}
const boxInside = (inner: Box, outer: Box): boolean => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];

/** 편 곡선의 상자(굵기 없이). 먼저 곡선이 지나는 점들의 상자를 잡고, 조절점 상자가 그 밖으로 나가는 구간만 펴서 넓힌다 */
function inkCurveBox(o: InkObject): Box {
  const paths = inkPathsInPage(o);
  let b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (q: Point): void => { b = [Math.min(b[0], q.x), Math.min(b[1], q.y), Math.max(b[2], q.x), Math.max(b[3], q.y)]; };
  for (const segs of paths) for (const s of segs) add(s.p);
  for (const segs of paths) {
    let cur: Point | null = null;
    for (const s of segs) {
      if (s.op === "C" && cur !== null && !boxInside(controlBox(cur, s), b)) flattenCubic(cur, s).forEach(add);
      cur = s.p;
    }
  }
  return b;
}

/** 편 곡선까지 거리 ≤ limit 인가. 점 하나뿐인 획은 그 점까지 거리, L 은 직선. 조절점 상자 + limit 밖인 구간은 펴지 않는다 */
function nearInkCurve(o: InkObject, p: Point, limit: number): boolean {
  for (const segs of inkPathsInPage(o)) {
    let cur: Point | null = null;
    for (const s of segs) {
      if (s.op === "C" && cur !== null) {
        if (inBox(grow(controlBox(cur, s), limit), p)) {
          let prev = cur;
          for (const q of flattenCubic(cur, s)) {
            if (segmentDistance(p, prev, q) <= limit) return true;
            prev = q;
          }
        }
      } else if (segmentDistance(p, cur ?? s.p, s.p) <= limit) return true;
      cur = s.p;
    }
  }
  return false;
}

/**
 * 상자: 돌린 상자 안(+tolerance), 선: 선분 거리 ≤ 굵기/2+tolerance, 그리기: 그려지는 곡선(편 것)까지 거리 ≤ width/2+tolerance, 글자 표시: 사각 영역 안,
 * 메모: 아이콘(rotation — 쪽의 그리는 회전에서 화면에 똑바로 선 자리, noteIconBox)
 */
export function hitTest(o: PageObject, p: Point, tolerance: number, rotation: Rotation = 0): boolean {
  switch (o.kind) {
    case "image":
    case "text":
    case "shape": {
      const l = toLocal(o.frame, p);
      return Math.abs(l.x) <= o.frame.w / 2 + tolerance && Math.abs(l.y) <= o.frame.h / 2 + tolerance;
    }
    case "ink": {
      // 곡선은 상자(점이 모두 그 안) 둘레에서 SMOOTH_MAX_DEVIATION 이상 나가지 않으므로, 넓힌 축 정렬 상자 밖이면 곡선을 펴지 않는다
      const limit = o.width / 2 + tolerance;
      if (!inBox(boundsOf(frameCorners(o.frame), SMOOTH_MAX_DEVIATION + limit), p)) return false;
      return nearInkCurve(o, p, limit);
    }
    case "line":
      return segmentDistance(p, o.from, o.to) <= o.strokeWidth / 2 + tolerance;
    case "mark":
      for (let i = 0; i + 7 < o.quads.length; i += 8) if (inQuad(quadAt(o.quads, i), p, tolerance)) return true;
      return false;
    case "note": {
      const [x0, y0, x1, y1] = noteIconBox(o.at, rotation);
      return p.x >= x0 - tolerance && p.x <= x1 + tolerance && p.y >= y0 - tolerance && p.y <= y1 + tolerance;
    }
  }
}

/** 위(목록 끝)부터 맞힌 첫 개체. rotation 은 쪽의 그리는 회전(메모 아이콘 자리) */
export function topObjectAt(objects: readonly { id: string; obj: PageObject }[], p: Point, tolerance: number, rotation: Rotation = 0): string | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    const item = objects[i]!;
    if (hitTest(item.obj, p, tolerance, rotation)) return item.id;
  }
  return null;
}

/** 경계 상자가 rect 와 겹치는 것(목록 순서). rect 의 두 꼭짓점 순서는 상관없다. rotation 은 쪽의 그리는 회전(메모 아이콘 자리) */
export function objectsInRect(objects: readonly { id: string; obj: PageObject }[], rect: Box, rotation: Rotation = 0): string[] {
  const rx0 = Math.min(rect[0], rect[2]), rx1 = Math.max(rect[0], rect[2]);
  const ry0 = Math.min(rect[1], rect[3]), ry1 = Math.max(rect[1], rect[3]);
  const r: Box = [rx0, ry0, rx1, ry1];
  return objects
    .filter(({ obj }) => {
      if (obj.kind === "ink") {
        // 점 상자 ± width/2 는 정확한 경계의 안쪽, 거기에 SMOOTH_MAX_DEVIATION 을 더하면 바깥쪽 — 둘로 가려지면 곡선을 펴지 않는다
        const v = inkVertexBox(obj);
        if (boxesMeet(grow(v, obj.width / 2), r)) return true;
        if (!boxesMeet(grow(v, obj.width / 2 + SMOOTH_MAX_DEVIATION), r)) return false;
      }
      const [x0, y0, x1, y1] = objectBounds(obj, rotation);
      return x0 <= rx1 && x1 >= rx0 && y0 <= ry1 && y1 >= ry0;
    })
    .map(({ id }) => id);
}

const shift = (p: Readonly<Point>, dx: number, dy: number): Point => ({ x: p.x + dx, y: p.y + dy });

/** 글자 표시는 그대로 돌려준다 */
export function moveObject(o: PageObject, dx: number, dy: number): PageObject {
  if (isBoxed(o)) return { ...o, frame: { ...o.frame, cx: o.frame.cx + dx, cy: o.frame.cy + dy } };
  switch (o.kind) {
    case "line":
      return { ...o, from: shift(o.from, dx, dy), to: shift(o.to, dx, dy) };
    case "note":
      return { ...o, at: shift(o.at, dx, dy) };
    case "mark":
      return o;
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * 여럿을 함께 옮길 변위: 모든 가운데가 쪽 안에 남도록 d 를 한 번에 죈다 — 개체마다 따로 죄면 상대 간격이 깨진다(과제 12 검토 I3).
 * 글자 표시(mark)는 옮기지 않으므로 세지 않는다. 가운데가 이미 쪽 밖인 개체가 있어 함께 들일 수 없으면 그 축은 0
 */
export function groupDelta(objs: readonly PageObject[], d: Point, size: PageSize, rotation: Rotation = 0): Point {
  let lx = -Infinity, hx = Infinity, ly = -Infinity, hy = Infinity;
  for (const o of objs) {
    if (o.kind === "mark") continue;
    const c = objectCenter(o, rotation);
    lx = Math.max(lx, -c.x);
    hx = Math.min(hx, size.width - c.x);
    ly = Math.max(ly, -c.y);
    hy = Math.min(hy, size.height - c.y);
  }
  return { x: lx > hx ? 0 : clamp(d.x, lx, hx), y: ly > hy ? 0 : clamp(d.y, ly, hy) };
}

/** 여럿을 같은 변위로(groupDelta) 옮긴다. 차례 그대로 */
export function moveGroup(objs: readonly PageObject[], d: Point, size: PageSize, rotation: Rotation = 0): PageObject[] {
  const g = groupDelta(objs, d, size, rotation);
  return objs.map((o) => moveObject(o, g.x, g.y));
}

/** 가운데가 [0,width]×[0,height] 안에 오도록 옮긴다(크기는 그대로). 이미 안이면 같은 객체. rotation 은 쪽의 그리는 회전(메모 아이콘 가운데) */
export function clampCenter(o: PageObject, size: PageSize, rotation: Rotation = 0): PageObject {
  const c = objectCenter(o, rotation);
  const x = clamp(c.x, 0, size.width), y = clamp(c.y, 0, size.height);
  if (x === c.x && y === c.y) return o;
  if (isBoxed(o)) return { ...o, frame: { ...o.frame, cx: x, cy: y } };
  return moveObject(o, x - c.x, y - c.y);
}

// ── 크기 조절·회전 ──────────────────────────────────────

export interface ResizeOptions { readonly keepRatio: boolean; readonly minSize: number } // minSize = MIN_OBJECT_SIZE / userUnit

/** 손잡이의 로컬 부호(x 오른쪽 +, y 위 +). 0 이면 그 축은 손잡이가 움직이지 않는다 */
export function handleSign(h: Handle): { sx: number; sy: number } {
  return {
    sx: h === "e" || h === "ne" || h === "se" ? 1 : h === "w" || h === "nw" || h === "sw" ? -1 : 0,
    sy: h === "n" || h === "ne" || h === "nw" ? 1 : h === "s" || h === "se" || h === "sw" ? -1 : 0,
  };
}

/** 비율 고정일 때 배율: 모서리는 변화가 큰 쪽(|배율 − 1| 이 큰 쪽), 변은 그 변의 배율. 두 변이 모두 minSize 이상이 되게 */
function ratioScale(sx: number, sy: number, rawW: number, rawH: number, f: Frame, minSize: number): number {
  const scaleW = rawW / f.w, scaleH = rawH / f.h;
  const s = sx === 0 ? scaleH : sy === 0 ? scaleW : Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
  return Math.max(s, minSize / f.w, minSize / f.h);
}

/**
 * 맞은편 꼭짓점·변 고정, 돌린 축 기준. 포인터를 상자 로컬로 옮겨 새 너비·높이를 정하고 minSize 아래로 내려가지 않는다
 * (맞은편 너머로 끌어도 뒤집히지 않는다). keepRatio 면 모서리는 큰 쪽 변화에 맞춰 원래 비율, 변은 다른 변을 비율대로 바꾸되 가운데 축 유지.
 */
export function resizeFrame(f: Frame, handle: Handle, pointer: Point, opts: ResizeOptions): Frame {
  if (!(opts.minSize > 0)) throw new RangeError(`minSize 는 양수여야 합니다: ${opts.minSize}`);
  const { sx, sy } = handleSign(handle);
  const l = toLocal(f, pointer);
  // 맞은편(고정) 좌표에서 포인터까지, 손잡이 방향으로 잰 길이
  const rawW = sx === 0 ? f.w : sx * (l.x - (-sx * f.w) / 2);
  const rawH = sy === 0 ? f.h : sy * (l.y - (-sy * f.h) / 2);
  let w: number, h: number;
  if (opts.keepRatio) {
    const s = ratioScale(sx, sy, rawW, rawH, f, opts.minSize);
    w = f.w * s;
    h = f.h * s;
  } else {
    w = sx === 0 ? f.w : Math.max(opts.minSize, rawW);
    h = sy === 0 ? f.h : Math.max(opts.minSize, rawH);
  }
  // 새 가운데(로컬): 손잡이가 있는 축은 맞은편 + 새 길이 절반, 없는 축은 가운데 축 유지
  const lc = { x: sx === 0 ? 0 : (-sx * f.w) / 2 + (sx * w) / 2, y: sy === 0 ? 0 : (-sy * f.h) / 2 + (sy * h) / 2 };
  const c = applyMatrix(frameMatrix(f), lc);
  return { cx: c.x, cy: c.y, w, h, angle: f.angle };
}

/** 도를 [0, 360) 으로 */
export function normalizeAngle(a: number): number {
  const r = ((a % 360) + 360) % 360;
  return r >= 360 ? r - 360 : r;
}

/** 가운데→포인터 방향. 위쪽(돌리기 전 +y)이 0°, 시계 방향. snap 이면 15° 단위. 포인터가 가운데면 그대로 */
export function rotateFrame(f: Frame, pointer: Point, snap: boolean): Frame {
  const dx = pointer.x - f.cx, dy = pointer.y - f.cy;
  if (dx === 0 && dy === 0) return f;
  const a = normalizeAngle(Math.atan2(dx, dy) / DEG);
  const angle = snap ? (Math.round(a / SNAP_STEP) * SNAP_STEP) % 360 : a;
  return { ...f, angle };
}

// ── 선 끝·물림·정사각형 ─────────────────────────────────


/** 15° 단위 k 번째 방향의 단위 벡터. 90° 배수는 정확한 값(사인·코사인의 작은 오차를 남기지 않는다) */
function unitAtStep(k: number): Point {
  const q = ((k % 24) + 24) % 24;
  if (q === 0) return { x: 1, y: 0 };
  if (q === 6) return { x: 0, y: 1 };
  if (q === 12) return { x: -1, y: 0 };
  if (q === 18) return { x: 0, y: -1 };
  const t = q * SNAP_STEP * DEG;
  return { x: Math.cos(t), y: Math.sin(t) };
}

/** to 를 from 기준 15° 단위로(길이는 그대로). 길이 0 이면 to 그대로 */
export function snapLine(from: Point, to: Point): Point {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0) || !Number.isFinite(len)) return { x: to.x, y: to.y };
  const u = unitAtStep(Math.round(Math.atan2(dy, dx) / (SNAP_STEP * DEG)));
  return { x: from.x + len * u.x, y: from.y + len * u.y };
}

/** snap: 다른 끝 기준 15° 단위, 길이는 포인터까지 거리 */
export function moveLineEnd(o: LineObject, end: "from" | "to", p: Point, snap: boolean): LineObject {
  const other = end === "from" ? o.to : o.from;
  const q = snap ? snapLine({ x: other.x, y: other.y }, p) : { x: p.x, y: p.y };
  return end === "from" ? { ...o, from: q } : { ...o, to: q };
}

/** Shift 로 끄는 정사각형·원(긴 변에 맞춤, 끈 방향 유지) */
export function squareFrom(start: Point, end: Point): { start: Point; end: Point } {
  const dx = end.x - start.x, dy = end.y - start.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    start: { x: start.x, y: start.y },
    end: { x: start.x + (dx < 0 ? -side : side), y: start.y + (dy < 0 ? -side : side) },
  };
}

// ── 키보드·붙여넣기 ─────────────────────────────────────

const SCREEN_DIRS: Readonly<Record<"ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight", Point>> = {
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
// 쪽 회전(시계 방향)의 역 = 반시계 방향 회전의 cos·sin (정확한 정수)
const ROTATION_COS_SIN: Readonly<Record<Rotation, readonly [number, number]>> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

const noNegZero = (v: number): number => (v === 0 ? 0 : v);

/** 화면 방향 → 쪽 공간 이동량(step 은 pt) */
export function nudgeVector(
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight",
  step: number,
  rotation: Rotation,
  userUnit: number,
): Point {
  const d = SCREEN_DIRS[key];
  const [c, s] = ROTATION_COS_SIN[rotation];
  const k = step / userUnit;
  return { x: noNegZero((c * d.x - s * d.y) * k), y: noNegZero((s * d.x + c * d.y) * k) };
}

export const PASTE_OFFSET_PT = 10;

/** 붙여넣기·복제의 비켜 놓기: (+10pt, −10pt)×times. 넘치면 모두 같은 변위로 죈다(moveGroup — 여럿의 간격을 지킨다, 과제 12 검토 I3) */
export function offsetForPaste(objs: readonly PageObject[], size: PageSize, userUnit: number, times: number, rotation: Rotation = 0): PageObject[] {
  const d = (PASTE_OFFSET_PT * times) / userUnit;
  return moveGroup(objs, { x: d, y: -d }, size, rotation);
}

const clampTo = (v: number, range: readonly [number, number]): number => clamp(v, range[0], range[1]);

/** c 를 기준으로 k 배 */
const scaleAbout = (p: Readonly<Point>, c: Point, k: number): Point => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k });

/**
 * 다른 쪽에 붙일 때 pt 크기 유지: 쪽 단위 크기에 fromUserUnit / toUserUnit 을 곱한다(가운데는 그대로).
 * 선 굵기·글자 크기도 쪽 단위라 함께 바꾸고 허용 범위로 자른다(글자 크기를 잘랐으면 텍스트 상자도 그 배율로). 메모 아이콘은 크기가 쪽 단위 상수라 그대로 둔다.
 * 혼자 쓰면 가운데가 쪽 밖일 수 있다 — 부르는 쪽이 clampCenter 를 잇는다(붙여넣기는 offsetForPaste 가 가둔다).
 */
export function rescaleForPage(o: PageObject, fromUserUnit: number, toUserUnit: number): PageObject {
  const k = fromUserUnit / toUserUnit;
  if (k === 1) return o;
  switch (o.kind) {
    case "image":
    case "text":
    case "shape":
    case "ink": {
      if (o.kind === "text") {
        // 글자 크기가 범위에 죄이면 상자도 죈 배율로(줄 나눔이 그대로라 높이가 낡지 않는다 — 최종 검토 A2.M1. pt 크기는 조금 달라진다)
        const size = clampTo(o.size * k, FONT_SIZE_RANGE), kt = size / o.size;
        return { ...o, frame: { ...o.frame, w: o.frame.w * kt, h: o.frame.h * kt }, size };
      }
      const frame = { ...o.frame, w: o.frame.w * k, h: o.frame.h * k };
      if (o.kind === "shape") return { ...o, frame, strokeWidth: clampTo(o.strokeWidth * k, STROKE_WIDTH_RANGE) };
      if (o.kind === "ink") return { ...o, frame, width: clampTo(o.width * k, STROKE_WIDTH_RANGE) };
      return { ...o, frame };
    }
    case "line": {
      const c = objectCenter(o);
      return { ...o, from: scaleAbout(o.from, c, k), to: scaleAbout(o.to, c, k), strokeWidth: clampTo(o.strokeWidth * k, STROKE_WIDTH_RANGE) };
    }
    case "mark": {
      const c = objectCenter(o);
      return { ...o, quads: o.quads.map((v, i) => (i % 2 === 0 ? c.x + (v - c.x) * k : c.y + (v - c.y) * k)) };
    }
    case "note":
      return o;
  }
}

/** Tab 순환, 빈 목록 null. 현재가 없거나 목록에 없으면 앞으로는 처음, 뒤로는 끝 */
export function nextInOrder(ids: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (ids.length === 0) return null;
  const i = current === null ? -1 : ids.indexOf(current);
  if (i < 0) return dir === 1 ? ids[0]! : ids[ids.length - 1]!;
  return ids[(i + dir + ids.length) % ids.length]!;
}
