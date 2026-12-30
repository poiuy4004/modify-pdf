// src/engine/paragraph-shape.ts
// 문단 후보(5단계 D — 스펙 8.1, 계획 D14·D19·D20): 같은 폰트 조각·같은 크기·같은 왼쪽 끝(±1pt)·고른 줄 간격(±0.5pt)의 줄 묶음.
// 첫 줄은 들여쓰기·내어쓰기를 받는다. 모두 원본 쪽 모형의 사용자 공간 좌표로 본다(쪽 회전과 무관). 오른쪽 끝은 마지막 글자의 x + ax
// (Line.box[2] 는 마지막 글자의 Tc 를 뺀다 — 계획 근거의 탐침 2).
import type { LineBlock } from "../core/line-info.ts";
import {
  PARAGRAPH_INDENT_MAX_EM, PARAGRAPH_JUSTIFY_MIN_LINES, PARAGRAPH_JUSTIFY_RATIO, PARAGRAPH_JUSTIFY_TOL_PT, PARAGRAPH_LEFT_TOL_PT, PARAGRAPH_LINEAR_REL,
  PARAGRAPH_MAX_LINES, PARAGRAPH_MIN_LINES, PARAGRAPH_PITCH_MAX_EM, PARAGRAPH_PITCH_TOL_PT, PARAGRAPH_SCALE_DIGITS, PARAGRAPH_SIZE_KEY_DECIMALS,
} from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import type { Glyph } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import { mul } from "./line-glyph-state.ts";

export interface LineGeom { readonly line: Line; readonly left: number; readonly y: number; readonly end: number; readonly head: Glyph }
export interface ParagraphShape {
  readonly geoms: readonly LineGeom[];
  /** 본문(둘째 줄부터)의 왼쪽 끝, 첫 줄의 왼쪽 끝, 가장 먼 오른쪽 끝, 줄 간격(중앙값), 본뜰 글자(마지막 줄의 첫 글자) */
  readonly left: number; readonly firstLeft: number; readonly right: number; readonly pitch: number; readonly base: Glyph;
}
export type ShapeRefusal = "shape" | "blocked" | "mixed" | "unnamed-font" | "justified";
export type ShapeResult =
  | { readonly ok: true; readonly shape: ParagraphShape }
  | { readonly ok: false; readonly reason: ShapeRefusal; readonly line?: number; readonly block?: LineBlock };

const EPS = 1e-6;
const glyphsOf = (model: PageModel, line: Line): Glyph[] => model.read.glyphs.slice(line.first, line.last + 1);
const median = (xs: readonly number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]!; };
/**
 * 글자 공간 → 사용자 공간의 선형 부분(Tm·CTM 의 2×2 — 찍은 명령 ShowOp 의 tm·ctm. TJ 안에서는 평행 이동만 바뀌므로 명령 하나에 하나)의 열쇠:
 * 성분마다 가장 큰 성분에 대한 비(PARAGRAPH_LINEAR_REL 단위로 반올림) + 가장 큰 성분 자체(유효숫자 PARAGRAPH_SCALE_DIGITS 자리). 폼 안 글자(show -1)는 "form".
 * 막히지 않은 줄의 선형 부분은 사실상 양의 대각 행렬이다 — 기울임·뒤집기·돌림은 그 앞의 줄 묶기가 rotated 로 막는다(그래서 곱 차례도 결과를 바꾸지 않는다).
 * 그 범위에서 실제로 차를 내는 것은 가로·세로 배율이다: 세로는 sizePt, 가로는 이 열쇠의 배율·비가 잡는다(과제 2 고침 1·2 — 실제 표본 arxiv 의 줄마다 다른
 * Tm 가로 배율 1.016·1.02, CTM 가로 배율만 다른 경우). 비 부분은 막힘 판정이 바뀔 때를 대비한 겹 안전장치이기도 하다
 */
function linearKey(model: PageModel, g: Glyph): string {
  const show = model.read.shows[g.show];
  if (show === undefined) return "form";
  const m = mul(show.tm, show.ctm), lin = [m[0], m[1], m[2], m[3]];
  const top = Math.max(...lin.map(Math.abs));
  return top > 0 ? `${lin.map((v) => Math.round(v / top / PARAGRAPH_LINEAR_REL)).join(",")}@${top.toPrecision(PARAGRAPH_SCALE_DIGITS)}` : "0";
}
/**
 * 문단 안에서 같아야 하는 글자 상태(조각·Tf 크기·유효 크기·채움·Tz·Ts·렌더 모드·클립·글 행렬 선형 부분). Tc·Tw 는 따로 본다(줄마다 다르면 양쪽 맞춤)
 */
const stateKey = (model: PageModel, g: Glyph): string =>
  [g.state.font, g.state.size, g.sizePt.toFixed(PARAGRAPH_SIZE_KEY_DECIMALS), g.state.fill, g.state.hScale, g.state.rise, g.state.mode, g.state.clip, linearKey(model, g)].join("|");
/** 두 글자의 상태(조각·크기·칠·장평·올림·방식·클립 세대·글 행렬 선형 부분)가 같은가 — 사슬 찾기(paragraph-chain.ts)가 쓴다 */
export const sameState = (model: PageModel, a: Glyph, b: Glyph): boolean => stateKey(model, a) === stateKey(model, b);

/** 줄이 문단에 들 수 있는 꼴인가: 막히지 않았고, 글자가 모두 같은 상태·자원 이름이고 한 기준선에서 가로로 나아간다 */
export function plainLine(model: PageModel, line: Line): "ok" | "blocked" | "mixed" | "unnamed-font" | "shape" {
  if (line.block !== null) return "blocked";
  const gs = glyphsOf(model, line), h = gs[0];
  if (h === undefined) return "shape";
  if (!(h.sizePt > 0 && h.unitPt > 0 && h.state.size > 0)) return "shape"; // 크기 0·음수면 전진이 0·음수라 줄 나눔이 무너진다(advanceOf 는 Tf 크기로 나눈다)
  if (gs.some((g) => stateKey(model, g) !== stateKey(model, h) || g.state.tc !== h.state.tc || g.state.tw !== h.state.tw)) return "mixed";
  if (h.fontName === null || gs.some((g) => g.fontName !== h.fontName)) return "unnamed-font";
  if (gs.some((g) => Math.abs(g.ay) > EPS || g.ax < 0 || Math.abs(g.y - h.y) > EPS)) return "shape";
  return "ok";
}

export function geomOf(model: PageModel, line: Line): LineGeom {
  const head = model.read.glyphs[line.first]!, tail = model.read.glyphs[line.last]!;
  return { line, left: head.x, y: head.y, end: tail.x + tail.ax, head };
}

/** 위 → 아래 줄 묶음이 8.1 기준에 맞는가(같은 상태, 고른 간격, 본문의 같은 왼쪽 끝, 첫 줄은 들여쓰기 한도 안) */
export function fitsShape(model: PageModel, g: readonly LineGeom[]): boolean {
  if (g.length < 2) return true;
  const em = g[0]!.head.sizePt, key = stateKey(model, g[0]!.head);
  if (g.some((l) => stateKey(model, l.head) !== key)) return false;
  const pitches = g.slice(1).map((l, i) => g[i]!.y - l.y), pitch = median(pitches);
  if (!(pitch > EPS && pitch <= PARAGRAPH_PITCH_MAX_EM * em)) return false;
  if (pitches.some((p) => Math.abs(p - pitch) > PARAGRAPH_PITCH_TOL_PT)) return false;
  const body = g[1]!.left;
  if (Math.abs(g[0]!.left - body) > PARAGRAPH_INDENT_MAX_EM * em) return false;
  return g.slice(2).every((l) => Math.abs(l.left - body) <= PARAGRAPH_LEFT_TOL_PT);
}

/** 오른쪽 끝들(위 → 아래)이 양쪽 맞춤으로 보이는가(D19·D20 — 마지막 줄은 뺀다) */
export function looksJustified(ends: readonly number[]): boolean {
  const inner = ends.slice(0, -1);
  if (inner.length < PARAGRAPH_JUSTIFY_MIN_LINES) return false;
  const max = Math.max(...inner);
  return inner.filter((e) => max - e <= PARAGRAPH_JUSTIFY_TOL_PT).length / inner.length >= PARAGRAPH_JUSTIFY_RATIO;
}

/** 받은 줄 묶음(위 → 아래)의 문단 꼴. 판정이 쓴다 — 화면이 보낸 줄 번호를 믿지 않고 여기서 다시 본다 */
export function shapeOf(model: PageModel, numbers: readonly number[]): ShapeResult {
  const no = (reason: ShapeRefusal): ShapeResult => ({ ok: false, reason });
  if (numbers.length < PARAGRAPH_MIN_LINES || numbers.length > PARAGRAPH_MAX_LINES || new Set(numbers).size !== numbers.length) return no("shape");
  const lines = numbers.map((n) => model.lines[n]);
  if (lines.some((l) => l === undefined)) return no("shape");
  for (const l of lines as Line[]) {
    const p = plainLine(model, l);
    if (p === "blocked") return { ok: false, reason: "blocked", line: l.n, block: l.block! };
    if (p !== "ok") return { ok: false, reason: p, line: l.n };
  }
  const geoms = (lines as Line[]).map((l) => geomOf(model, l));
  const key = stateKey(model, geoms[0]!.head);
  if (geoms.some((g) => stateKey(model, g.head) !== key)) return no("mixed");
  const { tc, tw } = geoms[0]!.head.state;
  if (geoms.some((g) => g.head.state.tc !== tc || g.head.state.tw !== tw)) return no("justified"); // 줄마다 Tc·Tw 로 늘린 문단
  if (!fitsShape(model, geoms)) return no("shape");
  if (looksJustified(geoms.map((g) => g.end))) return no("justified");
  const pitch = median(geoms.slice(1).map((g, i) => geoms[i]!.y - g.y));
  const shape: ParagraphShape = {
    geoms, left: geoms[1]!.left, firstLeft: geoms[0]!.left, right: Math.max(...geoms.map((g) => g.end)), pitch, base: geoms[geoms.length - 1]!.head,
  };
  return { ok: true, shape };
}
