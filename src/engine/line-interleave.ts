// 다른 줄 사이에 끼어든 줄 찾기(4단계 A 과제 5 수정 2, 조정자 판정 — 재검토 "우려 2"): Tc·Tw 로 글자를 멀리 띄워 찍은 줄(HWP 계열이 빠진
// 숫자·문장부호를 본문 자리에 따로 찍는 꼴)은 끊기 규칙(전진 기준 틈)으로는 한 줄이지만, 글자 사이의 빈 자리에 다른 줄의 글이 있다.
// 다시 놓기가 그 줄의 글자를 다른 줄 본문 가운데로 옮기게 되므로 고칠 수 없는 줄(interleaved)로 둔다.
// 판정: 줄 안 이웃한 두 글자 g → h 의 글리프 폭 기준 틈(h 원점 − (g 원점 + g 글리프 폭), 진행 방향 성분)이 LINE_GAP_EM × g 의 em 을
// 넘고, 그 틈 구간(열린 구간) 안에 같은 기준선(± BASELINE_TOL_PT)의 다른 줄 글자 원점이 하나라도 있으면.
// 좌표는 쪽의 바로 선 방향(up)으로 잰다 — 바로 서지 않은 줄은 이미 rotated 라 보지 않는다.
// 비용: 글자 원점을 기준선 칸(BASELINE_TOL_PT)마다 진행 방향 좌표로 정렬해 두고 틈마다 이진 탐색한다(글자 수 × log).
import type { Glyph } from "./line-glyphs.ts";
import { emOf, inkWidth, type Vec } from "./line-glyph-geom.ts";
import { BASELINE_TOL_PT, LINE_GAP_EM } from "./line-limits.ts";

interface Spot { readonly s: number; readonly t: number; readonly line: number }

/** 기준선 칸 → 진행 방향 좌표로 정렬한 글자 원점 */
function spotsByBaseline(glyphs: readonly Glyph[], lineOf: readonly number[], up: Vec): Map<number, Spot[]> {
  const rows = new Map<number, Spot[]>();
  for (const g of glyphs) {
    const s = g.x * up[0] + g.y * up[1], t = -g.x * up[1] + g.y * up[0];
    if (!Number.isFinite(s) || !Number.isFinite(t)) continue;
    const row = Math.floor(t / BASELINE_TOL_PT);
    const list = rows.get(row);
    const spot = { s, t, line: lineOf[g.k]! };
    if (list === undefined) rows.set(row, [spot]);
    else list.push(spot);
  }
  for (const list of rows.values()) list.sort((a, b) => a.s - b.s);
  return rows;
}

/** 정렬된 목록에서 s 가 lo 보다 큰 첫 자리 */
function firstAbove(list: readonly Spot[], lo: number): number {
  let a = 0, b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m]!.s <= lo) a = m + 1;
    else b = m;
  }
  return a;
}

/** (lo, hi) 안, 기준선 t ± 허용 안에 own 이 아닌 줄의 글자 원점이 있는가 */
function othersBetween(rows: Map<number, Spot[]>, t: number, lo: number, hi: number, own: number): boolean {
  const row = Math.floor(t / BASELINE_TOL_PT);
  for (let r = row - 1; r <= row + 1; r++) {
    const list = rows.get(r);
    if (list === undefined) continue;
    for (let i = firstAbove(list, lo); i < list.length && list[i]!.s < hi; i++) {
      const sp = list[i]!;
      if (sp.line !== own && Math.abs(sp.t - t) <= BASELINE_TOL_PT) return true;
    }
  }
  return false;
}

/**
 * 다른 줄 사이에 끼어든 줄의 색인 집합. lines[i] = 줄 i 의 글자 범위, upright[i] = 줄 i 가 바로 섰는가, lineOf[k] = 글자 k 의 줄,
 * up = 쪽에서 바로 선 진행 방향
 */
export function interleavedLines(
  glyphs: readonly Glyph[], lines: readonly { readonly first: number; readonly last: number }[], upright: readonly boolean[], lineOf: readonly number[], up: Vec,
): Set<number> {
  const out = new Set<number>();
  let rows: Map<number, Spot[]> | null = null;   // 넓은 틈이 있는 줄이 하나라도 있을 때만 만든다
  lines.forEach((l, i) => {
    if (!upright[i]) return;
    for (let k = l.first; k < l.last; k++) {
      const g = glyphs[k]!, h = glyphs[k + 1]!;
      const end = (g.x * up[0] + g.y * up[1]) + inkWidth(g);
      const next = h.x * up[0] + h.y * up[1];
      if (!(next - end > LINE_GAP_EM * emOf(g))) continue;
      rows ??= spotsByBaseline(glyphs, lineOf, up);
      if (othersBetween(rows, -g.x * up[1] + g.y * up[0], end, next, i)) {
        out.add(i);
        return;
      }
    }
  });
  return out;
}
