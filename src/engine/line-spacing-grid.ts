// 한컴식 절대 격자 줄 판정(과제 8 — 계획 D17 ①): 줄의 공백 아닌 글자(skip 제외)가 6개 이상이고, 모두 같은 CTM 아래 찍혔고, CTM 배율이
// 1 미만이며, 그 90% 이상의 원점이 CTM 의 원점에서 CTM 배율의 정수배(허용 0.01 단위)에 있으면 격자 줄이다. 실험(grid-model.mjs 'abs')은
// 격자 단위를 Tm·CTM 배율로 잡았지만 요약은 CTM 배율로 정했다 — 한컴 문서는 Tm 배율이 1 이라 같다. 실험의 토막 위상 모형(hwpLine)은
// 쓰지 않는다(요약: 격자에 반올림만).
import type { PageModel } from "./line-apply.ts";
import type { Line } from "./line-group.ts";
import { alongOf } from "./line-relayout-geom.ts";
import { GRID_MIN_GLYPHS, GRID_SHARE, GRID_TOL_UNITS } from "./line-limits.ts";

const BLANK = /^[\s\u0000-\u001f]*$/;

/** 격자 줄이면 자리 → 가장 가까운 격자점 함수, 아니면 null */
export function lineGrid(model: PageModel, line: Line, skip: ReadonlySet<number>): ((x: number) => number) | null {
  const along = alongOf(model.deps.rotate);
  const glyphs = model.read.glyphs.slice(line.first, line.last + 1).filter((g) => !skip.has(g.k) && g.show >= 0 && !BLANK.test(g.text ?? ""));
  if (glyphs.length < GRID_MIN_GLYPHS) return null;
  const ctm = model.read.shows[glyphs[0]!.show]!.ctm;
  const unit = Math.hypot(ctm[0], ctm[1]);
  if (!(unit > 0 && unit < 1)) return null;
  const same = glyphs.every((g) => {
    const m = model.read.shows[g.show]!.ctm;
    return m.every((v, i) => v === ctm[i]);
  });
  if (!same) return null;
  const origin = along(ctm[4], ctm[5]);
  const on = glyphs.filter((g) => {
    const t = (along(g.x, g.y) - origin) / unit;
    return Math.abs(t - Math.round(t)) < GRID_TOL_UNITS;
  }).length;
  if (on / glyphs.length < GRID_SHARE) return null;
  return (x) => origin + Math.round((x - origin) / unit) * unit;
}
