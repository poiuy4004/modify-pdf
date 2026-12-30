// src/engine/paragraph-grow.ts
// 문단이 늘 때(5단계 D — 스펙 8.2, 계획 D17·D18·D32): 늘어난 줄은 같은 줄 간격으로 문단 아래에 찍는다. 아래 내용을 밀어내지 않고, 늘어난 줄의 판정 상자가
// 문단 밖 잉크·주석 상자와 겹치면 알린다(적용은 사용자가 정한다). 쪽 상자 밖으로 나가면 거절한다.
// D18 의 빼기는 바탕(원래 문단 상자 전체를 덮는 음영·그림·폼·주석·칠한 축 정렬 사각형 — 상자를 모르는 폼·그림의 모든 곳 상자 포함)에만 건다(과제 8 검토 I1).
// 경로는 칠한 축 정렬 사각형만 바탕이 될 수 있다(과제 16 고침 1 F3): 지도·구분선·곡선·돌린 사각형·획만 그은 경로·모양을 모르는 경로(피연산자가 수가 아니거나
// CTM 을 모름 — 모든 곳 상자)는 상자가 문단을 덮어도 장애물이다. 장애물 상자는 쪽 상자로 잘라 낸다(고침 2 I1): 모르는 잉크는 쪽 어디에나 있을 수 있으니
// 겹침 알림이 안전한 답이고, 판정 응답에 ±Infinity 가 실리면 워커 경계 꼴 검사가 internal 로 떨어뜨린다.
// 문단 상자에 일부만 닿는 이웃 글 줄·위젯·작은 칠은 장애물로 남는다 — 행간이 좁은 문서에서 아래 글 위에 알림 없이 찍지 않게.
import type { Point } from "../core/coords.ts";
import type { Box4 } from "../core/paragraph-info.ts";
import { PARAGRAPH_BACKDROP_TOL_PT } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import { BASELINE_TOL_PT, LINE_GAP_EM } from "./line-limits.ts";
import { unionBox } from "./paragraph-box.ts";
import type { ParagraphShape } from "./paragraph-shape.ts";
import type { ScanItem } from "./redact-scan.ts";

/** 두 상자가 넓이를 가진 채 겹치는가(맞닿음은 겹침이 아니다) */
export const intersects = (a: Box4, b: Box4): boolean => Math.max(a[0], b[0]) < Math.min(a[2], b[2]) && Math.max(a[1], b[1]) < Math.min(a[3], b[3]);

/** 늘어난 줄 k(0 부터)의 원점: 본문 왼쪽 끝, 마지막 기준선에서 간격 × (k + 1) 아래 */
export function grownOrigin(shape: ParagraphShape, k: number): { readonly x: number; readonly y: number } {
  const last = shape.geoms[shape.geoms.length - 1]!;
  return { x: shape.left, y: last.y - shape.pitch * (k + 1) };
}

/** 쪽 상자 아래(또는 밖)로 나가는가 */
export const beyondPage = (box: Box4, bounds: Box4): boolean => box[0] < bounds[0] || box[1] < bounds[1] || box[2] > bounds[2] || box[3] > bounds[3];

const quadBox = (q: readonly Point[]): Box4 =>
  [Math.min(...q.map((p) => p.x)), Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.x)), Math.max(...q.map((p) => p.y))];

/** 칠하는 경로가 바탕이 될 수 있는가: 칠하는(f·F·f*·B·B*·b·b*) 축 정렬 사각형 하나. 획만(S·s)이거나 다른 모양이면 아니다 */
const BACKDROP_FILLS: ReadonlySet<string> = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);
const PAINTING: ReadonlySet<string> = new Set([...BACKDROP_FILLS, "S", "s"]);

/**
 * 훑은 것의 상자들. paint = 문단 전체를 덮으면 바탕으로 빠질 수 있는 것(칠한 축 정렬 사각형·음영·그림·폼·인라인 그림·칠하지 않는 n 경로 — 상자를 모르는
 * 폼·그림은 모든 곳 상자로 온다), shapes = 덮어도 늘 장애물인 칠·획 경로(F3 — 모양을 모르는 경로의 모든 곳 상자도 여기. obstaclesOf 가 쪽 상자로 자른다)
 */
export function scanBoxes(items: readonly ScanItem[]): { readonly paint: Box4[]; readonly shapes: Box4[] } {
  const paint: Box4[] = [], shapes: Box4[] = [];
  for (const it of items) {
    if (it.kind === "paint") (PAINTING.has(it.op) && !(BACKDROP_FILLS.has(it.op) && it.rect) ? shapes : paint).push(it.box);
    else if (it.kind === "form") paint.push(it.box);
    else if (it.kind === "image" || it.kind === "inline") paint.push(quadBox(it.quad));
    else if (it.kind === "shading" && it.clip !== null) paint.push(it.clip);
  }
  return { paint, shapes }; // 클립 없는 음영(쪽 전체를 칠한다)은 문단 상자와 겹치므로(D18) 처음부터 넣지 않는다
}

/** 상자 outer 가 상자 inner 전체를 여유 tol 안에서 덮는가 */
const covers = (outer: Box4, inner: Box4, tol: number): boolean =>
  outer[0] <= inner[0] + tol && outer[1] <= inner[1] + tol && outer[2] >= inner[2] - tol && outer[3] >= inner[3] - tol;

/** 문단 밖 장애물(D17·D18): 문단에 들지 않은 줄의 잉크 상자 + 훑은 상자 + 주석 상자 가운데 원래 문단 상자 전체를 덮는 바탕이 아닌 것, 그리고 바탕이 될 수 없는 경로(F3) */
export function obstaclesOf(model: PageModel, shape: ParagraphShape, paint: readonly Box4[], annots: readonly Box4[], shapes: readonly Box4[] = []): Box4[] {
  const own = new Set(shape.geoms.map((g) => g.line.n));
  const para = unionBox(shape.geoms.map((g) => g.line.box));
  const others = model.lines.filter((l) => !own.has(l.n)).map((l) => l.ink);
  const kept = [...[...others, ...paint, ...annots].filter((b) => !covers(b, para, PARAGRAPH_BACKDROP_TOL_PT)), ...shapes];
  return kept.map((b) => clipTo(b, model.deps.bounds)).filter((b) => b[0] < b[2] && b[1] < b[3]); // 고침 2 I1 — 쪽 밖 것은 늘어난 줄(쪽 안)과 겹칠 수 없다
}

/** 상자를 쪽 상자 안으로 자른다(유한하지 않은 모서리도 쪽 모서리가 된다) */
const clipTo = (b: Box4, page: Box4): Box4 => [Math.max(b[0], page[0]), Math.max(b[1], page[1]), Math.min(b[2], page[2]), Math.min(b[3], page[3])];

/** 늘어난 줄 상자 가운데 하나라도와 겹치는 장애물 */
export function overlapsOf(grown: readonly Box4[], obstacles: readonly Box4[]): Box4[] {
  return obstacles.filter((o) => grown.some((g) => intersects(g, o)));
}

/**
 * 찍는 줄이 문단 밖 글 줄과 같은 기준선에 놓여 다시 읽으면 한 줄로 묶이는가(D32·D37): 기준선 차가 BASELINE_TOL_PT 안이고 가로로 LINE_GAP_EM 안에 닿는다.
 * 이런 줄은 겹침 알림으로 받지 않고 거절한다 — 찍은 줄이 제 줄로 다시 읽히는지의 확인(paragraph-verify.ts)이 서지 않는다
 */
export function collides(model: PageModel, shape: ParagraphShape, rows: readonly { readonly x: number; readonly y: number; readonly width: number }[]): boolean {
  const own = new Set(shape.geoms.map((g) => g.line.n)), gap = LINE_GAP_EM * shape.base.sizePt;
  return model.lines.some((l) => {
    if (own.has(l.n)) return false;
    const head = model.read.glyphs[l.first]!, tail = model.read.glyphs[l.last]!;
    return rows.some((r) => Math.abs(head.y - r.y) <= BASELINE_TOL_PT && head.x - gap < r.x + r.width && r.x < tail.x + tail.ax + gap);
  });
}
