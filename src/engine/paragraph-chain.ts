// src/engine/paragraph-chain.ts
// 문단 후보 사슬(5단계 D — 스펙 8.1, 계획 D14): 누른 줄에서 위·아래로 같은 상태·가로 겹침·고른 간격의 줄을 이어 붙인 가장 긴 묶음.
// 줄 하나하나의 꼴·묶음 검사는 paragraph-shape.ts 에 있다(파일 120줄 — GC5).
import { PARAGRAPH_MAX_LINES, PARAGRAPH_PITCH_MAX_EM } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import { fitsShape, geomOf, plainLine, sameState, type LineGeom } from "./paragraph-shape.ts";

const EPS = 1e-6;

/** g 바로 아래(dir -1)·위(dir +1)의 줄: 같은 상태, 가로로 겹치고, 간격 한도 안에서 가장 가까운 것 */
function neighbor(model: PageModel, all: readonly LineGeom[], g: LineGeom, dir: 1 | -1): LineGeom | null {
  const max = PARAGRAPH_PITCH_MAX_EM * g.head.sizePt;
  let best: LineGeom | null = null;
  for (const o of all) {
    const dy = (o.y - g.y) * dir;
    if (o === g || !(dy > EPS && dy <= max) || !sameState(model, o.head, g.head) || !(o.left < g.end && g.left < o.end)) continue;
    if (best === null || dy < (best.y - g.y) * dir) best = o;
  }
  return best;
}

function grow(model: PageModel, all: readonly LineGeom[], self: LineGeom, upFirst: boolean): LineGeom[] {
  let chain = [self];
  const step = (dir: 1 | -1): void => {
    for (;;) {
      const edge = dir === 1 ? chain[0]! : chain[chain.length - 1]!;
      const o = neighbor(model, all, edge, dir);
      const next = o === null ? null : dir === 1 ? [o, ...chain] : [...chain, o];
      if (next === null || next.length > PARAGRAPH_MAX_LINES || !fitsShape(model, next)) return;
      chain = next;
    }
  };
  step(upFirst ? 1 : -1);
  step(upFirst ? -1 : 1);
  return chain;
}

/**
 * 줄 n 이 든 가장 긴 후보(위 → 아래 줄 번호). 위로 먼저 늘린 것과 아래로 먼저 늘린 것 가운데 긴 쪽(같으면 위 먼저) — 두 줄만 보면
 * "앞 문단의 끝 줄 + 들여 쓴 첫 줄"을 가를 수 없어서다. 그 줄이 문단에 들 수 없는 꼴이면 []
 */
export function chainAt(model: PageModel, n: number): number[] {
  const all = model.lines.filter((l) => plainLine(model, l) === "ok").map((l) => geomOf(model, l));
  const self = all.find((g) => g.line.n === n);
  if (self === undefined) return [];
  const up = grow(model, all, self, true), down = grow(model, all, self, false);
  return (down.length > up.length ? down : up).map((g) => g.line.n);
}
