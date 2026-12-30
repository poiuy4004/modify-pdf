// 가리기 영역 → 그림 표본 칸(5단계 B2 계획 D6). 그 그리기의 CTM 역행렬로 영역 네 꼭짓점을 그림 공간(단위 정사각형)으로 옮겨
// 경계 상자를 잡고, 닫힌 구간으로 겹치는 칸을 모두 고른다. 기울인·돌린 그림은 경계 상자가 실제보다 넓다 — 더 지우는 쪽(안전).
// 표본 첫 행이 그림 공간 위(ISO 32000-1 8.9.5): 칸 (열 i, 행 j) = u ∈ [i/W, (i+1)/W], v ∈ [1−(j+1)/H, 1−j/H].
import { applyMatrix, invertMatrix, type Box, type Matrix } from "./coords.ts";
import { REDACT_CELL_EPS } from "./redact-limits.ts";

/** 닫힌 열·행 범위(c0~c1 열, r0~r1 행 — 행 0 이 표본 첫 행) */
export interface CellRect { readonly c0: number; readonly r0: number; readonly c1: number; readonly r1: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * 영역을 그림 평행사변형의 사용자 공간 경계 상자를 넉넉히 키운 상자 안으로 자른다(검토 Minor 2). 끝없는 값(한 축만 ∞ 인 띠 포함)을
 * 유한하게 만들어 역변환에서 0·∞ = NaN 이 나지 않게 한다. 키운 상자는 그림 전체를 담으므로 영역 ∩ 그림은 그대로이고,
 * 자른 영역의 그림 공간 경계 상자는 영역 ∩ 그림의 상을 여전히 담는다(덜 지우지 않는다). 가장자리 근처 값은 바뀌지 않는다
 */
function clipToImage(ctm: Matrix, area: Box): Box {
  const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
  const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = x1 - x0 + (y1 - y0) + 1;
  return [clamp(area[0], x0 - s, x1 + s), clamp(area[1], y0 - s, y1 + s), clamp(area[2], x0 - s, x1 + s), clamp(area[3], y0 - s, y1 + s)];
}

/**
 * 영역(사용자 공간 상자)과 겹치는 칸 범위. 그림과 겹치지 않으면 null, 행렬이 넓이 0(역행렬 없음)이면 "degenerate"(부르는 쪽이 통째로 지움).
 * 끝없는 값은 먼저 clipToImage 로 유한하게 만든다. 그래도 셈이 NaN 이 되면(행렬 성분이 아주 커서) 그림 전체를 고른다(더 지우는 쪽).
 * 겹침 판정은 그림 공간 ε 의 닫힌 구간이다(검토 Minor 1 — 부동소수 오차로 가장자리에 닿기만 한 영역이 빠지지 않게. 과제 12 앞 고침부터 그림 크기와 무관 —
 * 칸 색인의 ε 은 그대로 칸 단위). 만나면 칸이 늘 하나 이상이다
 */
export function areaCells(ctm: Matrix, width: number, height: number, area: Box): CellRect | null | "degenerate" {
  const det = ctm[0] * ctm[3] - ctm[1] * ctm[2];
  if (det === 0 || !Number.isFinite(det)) return "degenerate";
  const inv = invertMatrix(ctm);
  if (!inv.every(Number.isFinite)) return "degenerate";
  const a = clipToImage(ctm, area);
  const corners = [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]] as const;
  const pts = corners.map(([x, y]) => applyMatrix(inv, { x, y }));
  if (pts.some((p) => Number.isNaN(p.x) || Number.isNaN(p.y))) return { c0: 0, r0: 0, c1: width - 1, r1: height - 1 };
  const us = pts.map((p) => p.x), vs = pts.map((p) => p.y);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  // 만나는지는 그림 공간(단위 정사각형)에서 ε 로 본다 — 그림 크기와 무관해야 계획(크기를 모름 — touchesImage)과 쓰기(그림·마스크 크기)가 같은 답을 낸다
  // (과제 12 앞 고침: 크기마다 답이 다르면 계획은 "걸침"인데 쓰기의 칸이 비어 표본이 같은 쓸모없는 사본이 생긴다)
  const e = REDACT_CELL_EPS;
  if (u1 < -e || u0 > 1 + e || v1 < -e || v0 > 1 + e) return null;
  const cu0 = clamp(u0, 0, 1), cu1 = clamp(u1, 0, 1), cv0 = clamp(v0, 0, 1), cv1 = clamp(v1, 0, 1);
  // 행 색인은 위에서부터: v 가 클수록 행 번호가 작다 → 행 축 t = 1 − v
  const t0 = 1 - cv1, t1 = 1 - cv0;
  return {
    c0: clamp(Math.floor(cu0 * width - REDACT_CELL_EPS), 0, width - 1),
    c1: clamp(Math.ceil(cu1 * width + REDACT_CELL_EPS) - 1, 0, width - 1),
    r0: clamp(Math.floor(t0 * height - REDACT_CELL_EPS), 0, height - 1),
    r1: clamp(Math.ceil(t1 * height + REDACT_CELL_EPS) - 1, 0, height - 1),
  };
}

/** 칸 범위 묶음의 열쇠(차례와 무관): 정렬한 `c0.r0.c1.r1` 를 `_` 로 잇는다 */
export function cellsKey(cells: readonly CellRect[]): string {
  return cells.map((c) => [c.c0, c.r0, c.c1, c.r1])
    .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]! || a[3]! - b[3]!)
    .map((k) => k.join(".")).join("_");
}

/** 영역이 그 그리기의 그림 평행사변형(CTM 의 단위 정사각형 상 — 경계 상자보다 좁다)과 만나는가(areaCells 와 같은 판정, 그림 크기와 무관). 넓이 0 행렬이면 참(부르는 쪽이 통째로 지운다) */
export function touchesImage(ctm: Matrix, area: Box): boolean {
  return areaCells(ctm, 1, 1, area) !== null;
}
