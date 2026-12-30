// 줄 정보의 화면용 셈(계획 D6·과제 7): 읽는 차례, 편집 뒤 지금 상자, 주석과 겹침.
import type { Rotation } from "../core/coords.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import { BASELINE_TOL_PT } from "./line-limits.ts";

type Box = readonly [number, number, number, number];
/** 보이는 쪽의 오른쪽·아래 방향(기본 사용자 공간). 쪽을 시계 방향으로 돌려 보인다 */
const AXES: Readonly<Record<Rotation, { right: readonly [number, number]; down: readonly [number, number] }>> = {
  0: { right: [1, 0], down: [0, -1] },
  90: { right: [0, 1], down: [1, 0] },
  180: { right: [-1, 0], down: [0, 1] },
  270: { right: [0, -1], down: [-1, 0] },
};

/**
 * 읽는 차례(D6): 보이는 쪽에서 줄 첫 글자의 기준선이 위인 줄부터, 기준선 차가 BASELINE_TOL_PT 안이면(차례로 훑어 첫 줄과 견준다) 같은 높이로 보고
 * 왼쪽부터, 그래도 같으면 줄 번호. 줄 i 의 차례를 돌려준다
 */
export function readingOrder(lines: readonly Line[], glyphs: readonly Glyph[], rotation: Rotation): number[] {
  const { right, down } = AXES[rotation];
  const pos = lines.map((l) => {
    const g = glyphs[l.first]!;
    return { n: l.n, h: g.x * down[0] + g.y * down[1], w: g.x * right[0] + g.y * right[1] };
  });
  const byHeight = [...pos].sort((a, b) => a.h - b.h || a.n - b.n);
  const sorted: typeof pos = [];
  for (let i = 0; i < byHeight.length; ) {
    let j = i + 1;
    while (j < byHeight.length && byHeight[j]!.h - byHeight[i]!.h <= BASELINE_TOL_PT) j++;
    sorted.push(...byHeight.slice(i, j).sort((a, b) => a.w - b.w || a.n - b.n));
    i = j;
  }
  const order = new Array<number>(lines.length);
  sorted.forEach((p, i) => (order[p.n] = i));
  return order;
}

/** 편집 뒤 글자 범위 [first, last] 를 덮는 지금 줄들의 상자를 합친 것. 범위가 비었으면(줄 전부를 지움) null. pick 으로 잉크 상자도 합친다 */
export function currentBox(after: PageRead, afterLines: readonly Line[], first: number, last: number, pick: (l: Line) => Box = (l) => l.box): Box | null {
  if (last < first || after.glyphs[last] === undefined) return null;
  let box: [number, number, number, number] | null = null;
  for (const l of afterLines) {
    if (l.last < first || l.first > last) continue;
    const b = pick(l);
    box = box === null ? [...b] : [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
  }
  return box;
}

/** 편집 뒤 글자 범위를 덮는 지금 줄들의 잉크 상자와, 그 줄 모두의 윤곽을 읽었는가(4단계 B 과제 12b). 범위가 비었으면 null */
export function currentInk(after: PageRead, afterLines: readonly Line[], first: number, last: number): { ink: Box; inkKnown: boolean } | null {
  const ink = currentBox(after, afterLines, first, last, (l) => l.ink);
  if (ink === null) return null;
  return { ink, inkKnown: afterLines.every((l) => l.last < first || l.first > last || l.inkKnown) };
}

/** 두 상자가 넓이를 갖고 겹치는가(주석 상자는 모서리 차례가 뒤집혔을 수 있다) */
export function boxesOverlap(a: Box, raw: Box): boolean {
  const b = [Math.min(raw[0], raw[2]), Math.min(raw[1], raw[3]), Math.max(raw[0], raw[2]), Math.max(raw[1], raw[3])] as const;
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}
