// 다시 묶은 줄 글 확인(과제 8 보강 3·4 — 검사 3 의 마지막 그물): 모든 계획을 적용·다시 읽은 글자를 같은 회전으로 다시 묶어, 편집 줄이 정확히
// 한 줄로 남고 그 글(가상의 공백 포함)이 편집 글과 같은지 본다. 원점 확인(line-verify.ts)은 글자마다 견주므로 틈이 낱말 문턱을 넘나드는 것
// (넓은 자간 줄의 "부부록" → 다시 열면 "부 부 록")을 보지 못한다.
import type { PageModel } from "./line-apply.ts";
import type { LinePlan } from "./line-plan.ts";
import type { PageRead } from "./line-glyphs.ts";
import { groupLines, type Line } from "./line-group.ts";
import { shifter } from "./line-shift.ts";

/**
 * 공백 접기(보강 4): 공백(U+0020)의 연속을 하나로, 앞뒤 U+0020 을 뗀다. 가상의 공백은 두 글자 사이 틈 하나라 줄 끝·연속으로는 다시 읽히지 않는다.
 * NBSP·U+3000 등 다른 공백은 글자이므로 접지 않는다. 그물의 비교는 접지 않고(정확히), applyLineEdits 가 접은 글로 다시 계획할 때 쓴다
 */
export const foldSpaces = (s: string): string => s.replace(/ {2,}/g, " ").replace(/^ +| +$/g, "");

/** 어긋난 계획의 줄과, 편집 줄 범위가 다시 묶은 줄 하나와 꼭 맞으면 그 줄의 글(아니면 null — 붙거나 갈렸다) */
export interface LineTextMiss { readonly line: number; readonly actual: string | null }

/** 편집 줄의 새 글자 범위 [first, first + count)가 다시 묶은 줄 하나와 꼭 맞으면 그 줄의 글, 아니면 null(count 0 = 줄이 사라짐 → "") */
function lineTextAt(lineOf: Int32Array, lines: readonly Line[], first: number, count: number): string | null {
  if (count === 0) return "";
  const n = lineOf[first];
  if (n === undefined) return null;
  const l = lines[n]!;
  return l.first === first && l.last === first + count - 1 ? l.text : null;
}

/**
 * 다시 묶은 줄 글 그물(보강 3·4): 편집 글이 있는 모든 계획(원점 유지 포함 — 공백 글자를 다른 글자로 바꾸면 가상의 공백이 새로 생길 수 있다)에서
 * 다시 묶은 줄 글이 편집 글과 정확히(접지 않고) 같은가. 다른 첫 계획을 알린다. 모두 같으면 null. 다시 묶기는 한 번(after 를 다시 읽지 않는다)
 */
export function lineTextMismatch(before: PageModel, after: PageRead, plans: readonly LinePlan[]): LineTextMiss | null {
  const chosen = plans.filter((p) => p.text !== undefined);
  if (chosen.length === 0) return null;
  const lines = groupLines(after, before.deps.rotate);
  const lineOf = new Int32Array(after.glyphs.length);
  for (const l of lines) lineOf.fill(l.n, l.first, l.last + 1);
  const shift = shifter(before.lines, plans);
  for (const p of [...chosen].sort((a, b) => before.lines[a.line]!.first - before.lines[b.line]!.first)) {
    const l = before.lines[p.line]!;
    const actual = lineTextAt(lineOf, lines, shift(l.first), l.last - l.first + 1 + p.delta);
    if (actual !== p.text) return { line: p.line, actual };
  }
  return null;
}
