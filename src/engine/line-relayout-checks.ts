// 다시 놓기의 검사 5(스펙 6.2 — 과제 8): 서식 섞임(mixedState)과 배치 타당성(saneLayout).
import type { PageModel } from "./line-apply.ts";
import type { Glyph } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import type { Segment } from "./line-diff.ts";
import type { Encoded } from "./line-encode.ts";
import type { RuledGap } from "./line-relayout-place.ts";
import { encodedKey, glyphAt, insertBase } from "./line-plan.ts";
import { LAYOUT_GAP_EM, LAYOUT_OVERLAP_ADV } from "./line-limits.ts";

/** 견주는 상태(요약): 폰트·크기·색·모드·잘라내기·장평 */
const sameState = (a: Glyph, b: Glyph): boolean =>
  a.state.font === b.state.font && a.state.size === b.state.size && a.state.fill === b.state.fill && a.state.mode === b.state.mode && a.state.clip === b.state.clip && a.state.hScale === b.state.hScale;

/**
 * 서식 섞임: 넣는 글자가 있는 다시 놓기 구간(from 번째부터)에서 그 구간이 지우는 원본 글자들과 이어받을 글자(치환 구간은 그 자리의 원래 글자,
 * 그 밖은 왼쪽 이웃)의 상태가 모두 같은가. 지우기만 하는 구간(가상의 공백만 치는 구간 포함)은 보지 않는다
 */
export function mixedState(model: PageModel, line: Line, segments: readonly Segment[], from: number, encoded: ReadonlyMap<string, Encoded | "gap">): boolean {
  for (let si = from; si < segments.length; si++) {
    const s = segments[si]!;
    if (!s.ins.some((_, i) => encoded.get(encodedKey(si, i)) !== "gap")) continue;
    const gone = line.units.slice(s.at, s.at + s.del).map((_, i) => glyphAt(model, line, s.at + i)).filter((g): g is Glyph => g !== null);
    const group = [...gone, ...(gone.length === s.del && s.del === s.ins.length ? [] : [insertBase(model, line, s.at)])];
    if (group.some((g) => !sameState(g, group[0]!))) return true;
  }
  return false;
}

/** 배치 타당성: 규칙으로 정한 틈마다 0.5em(앞 글자의 유효 크기) 이하이고, 앞 글자 전진의 −0.5 배 이상(겹치지 않음) */
export function saneLayout(ruled: readonly RuledGap[]): boolean {
  return ruled.every((r) => r.gap <= LAYOUT_GAP_EM * r.sizePt && r.gap >= -LAYOUT_OVERLAP_ADV * r.adv);
}
