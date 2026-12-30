// 글자 상자(4단계 A 의 D9 — line-group.ts 에서 옮김): 줄 상자와 바꾸기의 곳 상자(line-replace-places.ts — 4단계 B 과제 7)가 같은 규칙을 쓴다.
import type { Glyph } from "./line-glyphs.ts";
import { emOf, inkWidth, type Vec } from "./line-glyph-geom.ts";
import { BOX_ABOVE_EM, BOX_BELOW_EM } from "./line-limits.ts";

/**
 * 쪽의 /Rotate(원본 쪽의 값 — 화면에서 사용자가 돌린 것이 아니다). 보이는 쪽에서 왼→오른인 방향이 기본 사용자 공간의 어느 방향인지 정한다:
 * 0 → +x, 90 → +y, 180 → −x, 270 → −y(쪽을 시계 방향으로 돌려 보이므로)
 */
export type PageRotation = 0 | 90 | 180 | 270;
export const UPRIGHT: Readonly<Record<PageRotation, Vec>> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/**
 * 줄 상자(D9, 기본 사용자 공간의 [x0, y0, x1, y1]): 바로 선 줄(up = 진행 방향)은 진행 방향으로 원점의 최소 ~ (원점 + 글리프 폭)의 최대,
 * 그 수직(위)으로
 * 기준선 아래 0.22em·위 0.88em(줄에서 가장 큰 em). up 이 축 방향이라 이 사각형이 곧 축에 맞는 상자다.
 * 바로 서지 않은 줄(돌렸거나 세로쓰기, up = null)은 글자 원점들의 경계 상자에 em 만큼 여유
 */
export function glyphsBox(glyphs: readonly Glyph[], up: Vec | null): readonly [number, number, number, number] {
  const u = up ?? [1, 0];
  const along = (x: number, y: number): number => x * u[0] + y * u[1];
  const across = (x: number, y: number): number => -x * u[1] + y * u[0];
  let em = 0, s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of glyphs) {
    em = Math.max(em, emOf(g));
    s0 = Math.min(s0, along(g.x, g.y));
    // 가로 끝은 전진(Tc·Tw 포함)이 아니라 글리프 폭으로 — Tc 로 자리를 띄워 찍는 문서에서 상자가 빈 자리·이웃 본문을 덮지 않게(조정자 판정, 계획 D9 의 "끝 전진까지"와 다르다)
    s1 = Math.max(s1, along(g.x, g.y) + inkWidth(g));
    t0 = Math.min(t0, across(g.x, g.y));
    t1 = Math.max(t1, across(g.x, g.y));
    x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y);
  }
  if (up === null) return [x0 - em, y0 - em, x1 + em, y1 + em];
  t0 -= BOX_BELOW_EM * em;
  t1 += BOX_ABOVE_EM * em;
  // (s, t) → (x, y) = s·u + t·(−u1, u0)
  const xs = [s0 * u[0] - t0 * u[1], s1 * u[0] - t1 * u[1]], ys = [s0 * u[1] + t0 * u[0], s1 * u[1] + t1 * u[0]];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
