// 다시 놓기의 목표 자리 셈(과제 8 요약 "목표 자리 셈"): 꼬리의 요소를 새 글 차례로 놓아 가며 진행 방향 자리(pt)를 정한다.
// 원래 글자와 맞닿는 틈은 원래 틈을 지킨다(보강 5 — 스펙 3.2 "뒤 글자를 폭 차만큼 민다", 8.1-7②):
// - 앞 경계(원래 글자 → 첫 새 글자): 그 자리를 이어받을 옛 글자(첫 지운 글자, 넣기만이면 바로 뒤 살아남은 글자)의 원래 앞 틈 — 첫 새 글자 원점 = 옛 원점.
// - 뒤 경계(마지막 새 글자 → 살아남은 글자): 마지막 지운 글자 → 그 글자의 원래 틈. 지운 글자가 없으면(넣기만) 간격 규칙.
// - 살아남은 글자끼리(지우기만 포함): 원래 이웃과의 틈(앞이 지워졌으면 지운 구간 앞 글자 → 지운 구간 첫 글자의 틈, 가상의 공백을 지웠으면 틈 없음).
// 새 글자끼리의 틈만 간격 규칙(이어받기 + 격자 — D17)으로 놓는다. 다만 지킨 틈이 가상의 공백 문턱에 닿으면(친 글에 없는 공백이 생긴다 — 보강 3)
// 그 틈도 간격 규칙으로. 계획 D17 은 새 글자와 맞닿는 모든 틈을 이어받았다(보강 5 에서 바꿈). 규칙으로 정한 틈은 배치 타당성(검사 5)이 따로 본다.
import type { PageModel } from "./line-apply.ts";
import type { Glyph } from "./line-glyphs.ts";
import { virtualSpace, wordGapOf, type Line } from "./line-group.ts";
import type { SpacedGlyph, SpacingRule } from "./line-spacing.ts";
import type { Elem, Tail } from "./line-relayout-tail.ts";
import { advOf, alongOf, posOf } from "./line-relayout-geom.ts";
import { DEFAULT_GAP_EM } from "./line-limits.ts";

/** 규칙으로 정한 틈 하나: 틈(pt), 앞 글자의 유효 크기(pt)·전진(pt) */
export interface RuledGap { readonly gap: number; readonly sizePt: number; readonly adv: number }
export interface Placement {
  /** elems 와 같은 차례: 글자(살아남은 것·새 것)의 목표 자리, 그 밖은 null */
  readonly xs: readonly (number | null)[];
  readonly ruled: readonly RuledGap[];
}

/** 앞 요소: 원본 글자(자리 그대로인 꼬리 앞 글자 포함)·새 글자·가상의 공백 */
type Prev = { readonly kind: "glyph"; readonly left: SpacedGlyph; readonly orig: Glyph | null; readonly x: number; readonly adv: number } | { readonly kind: "space" } | null;
type GlyphPrev = Prev & { kind: "glyph" };
interface Geo { readonly pos: (g: Glyph) => number; readonly adv: (g: Glyph) => number }
const endOf = (c: Geo, g: Glyph): number => c.pos(g) + c.adv(g);

/** 새 글자(elems[i])의 앞 경계 틈: 그 자리를 이어받을 옛 글자(뒤로 새 글자를 건너 처음 만나는 지운 글자·살아남은 글자)의 원래 앞 틈. 없으면 null */
function leftBoundary(c: Geo, elems: readonly Elem[], i: number, left: Glyph): number | null {
  for (let j = i + 1; j < elems.length; j++) {
    const f = elems[j]!;
    if (f.kind === "new") continue;
    return f.kind === "del" || f.kind === "keep" ? c.pos(f.g) - endOf(c, left) : null;
  }
  return null;
}

/**
 * 앞 글자 prev 와 글자 elems[i] 사이에 지킬 원래 틈(pt). null 이면 간격 규칙으로 놓는다: 새 글자끼리, 지운 가상의 공백 뒤 새 글자, 넣기만 한 구간의
 * 뒤 경계, 지킨 틈이 가상의 공백 문턱에 닿을 때(보강 3)
 */
function keptGap(c: Geo, elems: readonly Elem[], i: number, prev: GlyphPrev, pending: Elem | null, lastDel: Glyph | null): number | null {
  const e = elems[i]!;
  let lead: number | null;
  if (e.kind === "new") lead = prev.orig !== null && pending?.kind !== "unspace" ? leftBoundary(c, elems, i, prev.orig) : null;
  else if (e.kind !== "keep") return null;
  else if (prev.orig === null) lead = lastDel === null ? null : c.pos(e.g) - endOf(c, lastDel);
  else if (pending === null) lead = c.pos(e.g) - endOf(c, prev.orig);
  else lead = pending.kind === "del" ? c.pos(pending.g) - endOf(c, prev.orig) : 0;
  const right = e.kind === "new" ? e.char : e.g.text;
  return lead !== null && virtualSpace(prev.left, right, lead) ? null : lead;
}

export function place(model: PageModel, line: Line, tail: Tail, rule: SpacingRule): Placement {
  const along = alongOf(model.deps.rotate);
  const c: Geo = { pos: (g) => posOf(along, g), adv: (g) => advOf(along, g) };
  const head = model.read.glyphs[line.first]!;
  const word = wordGapOf(model.read, line) ?? DEFAULT_GAP_EM * (tail.prev ?? head).sizePt;
  let prev: Prev = tail.prev === null ? null : { kind: "glyph", left: tail.prev, orig: tail.prev, x: c.pos(tail.prev), adv: c.adv(tail.prev) };
  let cursor = tail.prev === null ? c.pos(head) : endOf(c, tail.prev);
  let pending: Elem | null = null, lastDel: Glyph | null = null;
  const xs: (number | null)[] = [], ruled: RuledGap[] = [];
  tail.elems.forEach((e, i) => {
    if (e.kind === "del" || e.kind === "unspace") {
      pending ??= e;
      if (e.kind === "del") lastDel = e.g;
      xs.push(null);
      return;
    }
    if (e.kind === "space") {
      // 살아남은 공백 앞 지운 글자의 틈이 음수(커닝)여도 줄이지 않는다 — 줄이면 공백이 문턱 아래로 사라진다(보강 3)
      const lead = prev?.kind === "glyph" && prev.orig !== null && pending?.kind === "del" ? c.pos(pending.g) - endOf(c, prev.orig) : 0;
      cursor += (e.width === null ? 0 : Math.max(0, lead)) + (e.width ?? word);
      prev = { kind: "space" };
    } else {
      const g: SpacedGlyph = e.kind === "keep" ? e.g : { ...e.base, text: e.char, enc: e.enc }; // 새 글자는 코드도(커닝 — D24)
      const kept = prev?.kind === "glyph" ? keptGap(c, tail.elems, i, prev, pending, lastDel) : null;
      let x: number;
      if (prev?.kind === "glyph" && kept === null) {
        x = rule.snap(cursor + rule.gap(prev.left, { char: g.text ?? "", enc: e.kind === "new" ? e.enc : null }, line) * prev.left.unitPt, line);
        ruled.push({ gap: x - (prev.x + prev.adv), sizePt: prev.left.sizePt, adv: prev.adv });
      } else x = prev === null && e.kind === "new" ? rule.snap(cursor, line) : prev?.kind === "space" && e.kind === "new" ? rule.snap(cursor, line) : cursor + (kept ?? 0);
      const a = e.kind === "keep" ? c.adv(e.g) : e.adv;
      prev = { kind: "glyph", left: g, orig: e.kind === "keep" ? e.g : null, x, adv: a };
      cursor = x + a;
    }
    pending = null;
    if (e.kind !== "new") lastDel = null; // 새 글자 뒤로도 그 구간의 마지막 지운 글자를 기억한다(뒤 경계 틈)
    xs.push(prev?.kind === "glyph" ? prev.x : null);
  });
  return { xs, ruled };
}
