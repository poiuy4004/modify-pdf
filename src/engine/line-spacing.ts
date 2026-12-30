// 다시 놓기의 간격 규칙(과제 8 — 계획 D17, 스펙 6.1-2): 쪽의 이웃 글자 쌍에서 실효 조정값을 재어(표본) 새로 맞닿는 쌍의 간격을 이어받고,
// 한컴식 절대 격자 줄이면 자리를 그 격자에 반올림한다. 이어받기 차례는 실험(spike/lib/spacing-model.mjs pageSpacingV2)을 따른다:
// 같은 줄·같은 서식·같은 글자 종류 쌍 → 같은 쪽·같은 서식·같은 글자 쌍 → 같은 쪽·같은 서식·같은 글자 종류 쌍 → 0(중앙값).
// 쪽이 "쌍 커닝 문서"이면 같은 글자 쌍을 먼저 본다. 폰트 커닝(4단계 C D24): 같은 새 조각의 새 글자 둘이 맞닿으면 이어받은 값에 그 글꼴의
// 커닝(보유 글꼴만 — line-glyph-kern.ts)을 더한다. 그래서 gap 은 오른 글자의 글과 함께 고른 코드(Encoded — 폰트 신원·글리프)를, 왼 글자는
// 새 글자면 그 Encoded(enc)를 함께 받는다. 오른 글자를 글로만 주면(원래 글자·옛 부르는 쪽) 커닝은 0.
// 스펙 D17·실험과 다른 점(보강 5): 이 규칙은 새 글자끼리의 틈에만 쓴다 — 원래 글자와 맞닿는 바뀐 구간의 경계 틈은 원래 틈을 지킨다
// (line-relayout-place.ts — 스펙 3.2 "뒤 글자를 폭 차만큼"). 경계 틈을 지키면 가상의 공백이 생길 때와 넣기만 한 구간의 뒤 경계만 이 규칙을 쓴다.
// 또 다른 점(과제 8 보강 3): 단계의 값(중앙값)이 가상의 공백 문턱(0.2em, line-group.ts virtualSpace)에 닿으면 그 단계를 건너뛰고
// 다음 단계로, 다 건너뛰면 0 — 새 쌍은 공백 없이 친 쌍이라 다시 묶을 때 공백이 생기면 안 된다(넓은 자간 줄). 공백 글자가 낀 쌍은 문턱 예외라 그대로.
// 표본은 쪽마다 한 번 모아 둔다(WeakMap) — 줄 편집마다 skip 만 빼고 같은 표본을 쓴다.
import type { PageModel } from "./line-apply.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { virtualSpace, type Line } from "./line-group.ts";
import { emOf } from "./line-glyph-geom.ts";
import { alongOf } from "./line-relayout-geom.ts";
import { pairKerned } from "./line-spacing-kern.ts";
import { glyphKern } from "./line-glyph-kern.ts";
import type { Encoded } from "./line-encode.ts";
import { lineGrid } from "./line-spacing-grid.ts";
import { PAIR_SAMPLE_EM } from "./line-limits.ts";

/** 이웃 글자 쌍의 실효 조정값 v(1/1000em, +면 벌어짐) = (뒤 원점 − (앞 원점 + 앞 전진)) / 앞 unitPt */
export interface PairSample { readonly left: string; readonly right: string; readonly style: string; readonly line: number; readonly v: number }
/** 표본 + 근거에서 뺄 때 쓰는 두 글자의 k, 앞 글자의 unitPt(퍼짐을 pt 로 재는 데) */
export interface PairSampleAt extends PairSample { readonly lk: number; readonly rk: number; readonly unitPt: number }

/** 간격 규칙의 왼 글자: 새 글자면 그 코드(enc)도 */
export type SpacedGlyph = Glyph & { readonly enc?: Encoded };
/** 간격 규칙의 오른 글자: 글과, 새 글자면 그 코드(원래 글자면 null) */
export interface SpacedRight { readonly char: string; readonly enc: Encoded | null }

export interface SpacingRule {
  /** 새로 맞닿는 쌍(왼 글자 left, 오른 글자 right — 글만 주면 커닝 없음)의 조정값(1/1000em) */
  gap(left: SpacedGlyph, right: string | SpacedRight, line: Line): number;
  /** 자리를 격자에 맞춘다(격자 줄이 아니면 그대로) */
  snap(x: number, line: Line): number;
}

/** 글자 종류(실험의 classOf): 한글·영문·숫자·공백·기호 */
export function classOf(t: string): "hangul" | "latin" | "digit" | "blank" | "punct" {
  if (/^[가-힣]$/.test(t)) return "hangul";
  if (/^[A-Za-z]$/.test(t)) return "latin";
  if (/^[0-9]$/.test(t)) return "digit";
  return /^[\s\u0000-\u001f]*$/.test(t) ? "blank" : "punct";
}

/** 서식 열쇠: 폰트 사전·크기·장평·자간 */
export const styleOf = (g: Glyph): string => `${g.state.font}|${g.state.size}|${g.state.hScale}|${g.state.tc}`;

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** 쪽의 모든 이웃 쌍(줄 안, 믿을 수 있는 두 글자, 틈 < 1em). skip 의 글자가 낀 쌍은 뺀다 */
export function pairSamplesAt(model: PageModel, skip: ReadonlySet<number>): PairSampleAt[] {
  const out: PairSampleAt[] = [];
  const along = alongOf(model.deps.rotate);
  for (const line of model.lines) {
    for (let k = line.first; k < line.last; k++) {
      const g = model.read.glyphs[k]!, h = model.read.glyphs[k + 1]!;
      if (g.bad !== null || h.bad !== null || skip.has(k) || skip.has(k + 1) || !(g.unitPt > 0)) continue;
      const gap = along(h.x, h.y) - (along(g.x, g.y) + along(g.ax, g.ay));
      if (!(Math.abs(gap) < PAIR_SAMPLE_EM * emOf(g))) continue;
      out.push({ left: g.text ?? "", right: h.text ?? "", style: styleOf(g), line: line.n, v: gap / g.unitPt, lk: k, rk: k + 1, unitPt: g.unitPt });
    }
  }
  return out;
}

/** 쪽의 이웃 쌍 표본(skip 의 글자가 낀 쌍은 뺀다) */
export function pairSamples(model: PageModel, skip: ReadonlySet<number>): PairSample[] {
  return pairSamplesAt(model, skip).map(({ left, right, style, line, v }) => ({ left, right, style, line, v }));
}

type Level = "classLine" | "pairPage" | "classPage";
const KEYS: Readonly<Record<Level, (s: { left: string; right: string; style: string; line: number }) => string>> = {
  classLine: (s) => `${s.line}|${s.style}|${classOf(s.left)}|${classOf(s.right)}`,
  pairPage: (s) => `${s.style}|${s.left}|${s.right}`,
  classPage: (s) => `${s.style}|${classOf(s.left)}|${classOf(s.right)}`,
};
/** 실험의 차례(ORDER_LINE·ORDER_PAIR) */
const ORDER_LINE: readonly Level[] = ["classLine", "pairPage", "classPage"];
const ORDER_PAIR: readonly Level[] = ["pairPage", "classLine", "classPage"];

/** 쪽 하나의 표본 색인(쪽마다 한 번) */
interface Index { readonly order: readonly Level[]; readonly groups: Readonly<Record<Level, Map<string, PairSampleAt[]>>> }
/** 열쇠는 model.read — 표본은 읽은 글자에만 기대고, 새 글자 덮개 모형(glyphModel — 요청마다 새 PageModel)도 같은 read 를 나눠 쓴다(4단계 C 과제 7 수정 1 — m2) */
const indexes = new WeakMap<PageRead, Index>();

function indexOf(model: PageModel): Index {
  let ix = indexes.get(model.read);
  if (ix !== undefined) return ix;
  const samples = pairSamplesAt(model, new Set());
  const groups = { classLine: new Map(), pairPage: new Map(), classPage: new Map() } as Index["groups"];
  for (const s of samples) {
    for (const level of ORDER_LINE) {
      const key = KEYS[level](s), list = groups[level].get(key);
      if (list === undefined) groups[level].set(key, [s]);
      else list.push(s);
    }
  }
  ix = { order: pairKerned(samples) ? ORDER_PAIR : ORDER_LINE, groups };
  indexes.set(model.read, ix);
  return ix;
}

/**
 * A 의 규칙(D17): 절대 격자 + 이웃 간격 이어받기. skip = 이번 편집이 건드리는 원본 글자(근거에서 뺀다).
 * 이어받을 값이 가상의 공백 문턱(0.2em)에 닿는 단계는 건너뛴다(보강 3): 새 쌍은 사용자가 공백 없이 친 쌍이다
 */
export function spacingRule(model: PageModel, skip: ReadonlySet<number>): SpacingRule {
  const ix = indexOf(model);
  const grids = new Map<number, ((x: number) => number) | null>();
  return {
    gap(left, r, line) {
      const right = typeof r === "string" ? r : r.char;
      return inherited(left, right, line) + (typeof r === "string" ? 0 : glyphKern(left.enc?.fresh, r.enc?.fresh ?? undefined));
    },
    snap(x, line) {
      if (!grids.has(line.n)) grids.set(line.n, lineGrid(model, line, skip));
      const grid = grids.get(line.n)!;
      return grid === null ? x : grid(x);
    },
  };
  /** 이웃 간격 이어받기(A — 머리 주석의 차례) */
  function inherited(left: Glyph, right: string, line: Line): number {
    const q = { left: left.text ?? "", right, style: styleOf(left), line: line.n };
    for (const level of ix.order) {
      const list = ix.groups[level].get(KEYS[level](q)) ?? [];
      const v = median(list.filter((s) => !skip.has(s.lk) && !skip.has(s.rk)).map((s) => s.v));
      // 이어받은 틈이 가상의 공백 문턱에 닿으면 다시 묶을 때 공백이 생겨 편집 글과 달라진다(넓은 자간 줄 — 보강 3) — 다음 단계로
      if (v !== null && !virtualSpace(left, right, v * left.unitPt)) return v;
    }
    return 0;
  }
}
