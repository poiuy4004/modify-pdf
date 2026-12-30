// 5단계 A 과제 12: 편집할 그림 고르기(결정적 — 난수 없이 쪽 차례·그리기 차례). 갈래마다 아직 고르지 않은 첫 그리기를 하나씩, 문서당 많아야 6.
// 드문 능력(free·inside-clip·move-only·replace)을 먼저 고르고 지우기 둘은 남은 것에서 고른다 — 지우기는 어느 그리기나 되므로 드문 능력을 빼앗지 않게.
// 넓이 없는(퇴화 — CTM 을 모름) 그리기는 화소·꼭짓점을 견줄 수 없어 고르지 않는다. 없는 갈래는 건너뛴다.
import { classifyMatrix } from "../../src/core/image-matrix.ts";

export const PICK_KINDS = ["free", "inside-clip", "move-only", "replace", "remove-only", "remove-shared"];

/**
 * 갈래 조건. usage = 그림 객체 참조("N G") → 문서 전체에서 그 그림을 그리는 실제 그리기 수(폼 안에서 쓰이면 Infinity — image-usage.mjs).
 * inside-clip 은 클립이 그리기를 다 감쌀 때만 엔진이 주는 능력이다(부분 잘림은 none — 계획 개정 1 D6′)
 */
const QUALIFIES = {
  "free": (d) => d.abilities.transform === "free",
  "inside-clip": (d) => d.abilities.transform === "inside-clip",
  "move-only": (d) => d.abilities.transform === "move-only",
  "replace": (d) => d.abilities.replace === true,
  "remove-only": (d, usage) => d.ref !== null && usage.get(d.ref) === 1,
  "remove-shared": (d, usage) => d.ref !== null && (usage.get(d.ref) ?? 0) >= 2,
};

/** pages: [{ index, draws: ImageDrawInfo[] }](쪽 차례). 돌려주는 것: [{ kind, index, draw }](PICK_KINDS 차례, 없는 갈래는 빠짐) */
export function pickDraws(pages, usage) {
  const used = new Set();
  const picks = [];
  for (const kind of PICK_KINDS) {
    found: for (const { index, draws } of pages) {
      for (const d of draws) {
        const key = `${index}:${d.draw}`;
        if (used.has(key) || classifyMatrix(d.ctm) === "degenerate" || !QUALIFIES[kind](d, usage)) continue;
        used.add(key);
        picks.push({ kind, index, draw: d.draw });
        break found;
      }
    }
  }
  return picks;
}
