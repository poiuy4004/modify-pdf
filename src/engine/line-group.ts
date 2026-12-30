// 글자 → 줄(4단계 A 과제 5 — 스펙 3.1·3.3, 계획 D5·D7·D8·D9): 쪽의 글자 목록을 찍힌 차례로 훑어 줄로 묶고, 줄마다 글(가상의 공백 포함)·
// 번호·지문·상자·고칠 수 없는 까닭을 정한다. 진행 방향·기준선·틈은 기본 사용자 공간(Glyph.x/y/ax/ay)에서 잰다.
// 줄은 늘 글자 차례의 이어진 구간이다(끝 글자와만 견주므로) — 번호 = 첫 글자의 차례 = 만든 차례.
// "em" 은 글자의 유효 크기 × 폰트의 em 배율(Type 3 은 FontMatrix 세로 배율을 따른다 — LineFont.emScale).
// 읽는 차례(order)는 쪽 회전을 알아야 해서 여기서 정하지 않는다(과제 7 의 linePageInfo).
import { LINE_BLOCKS, type LineBlock } from "../core/line-info.ts";
import { stripControls } from "../core/text-input.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { linePrint } from "./line-print.ts";
import { overprintLines } from "./line-overprint.ts";
import { interleavedLines } from "./line-interleave.ts";
import { advanceDir, emOf, type Vec } from "./line-glyph-geom.ts";
import { glyphsBox, UPRIGHT, type PageRotation } from "./line-glyph-box.ts";
import { lineInk } from "./line-ink.ts";
import {
  ANGLE_TOL_RAD, BASELINE_TOL_PT, DIRECTION_TOL, GROUP_EPS_PT, LINE_BACK_EM, LINE_GAP_EM, WORD_GAP_EM,
} from "./line-limits.ts";

export type LineUnit =
  | { readonly kind: "glyph"; readonly k: number; readonly text: string }
  /** 가상의 공백: 글자 k 앞의 틈(폭 pt) */
  | { readonly kind: "gap"; readonly before: number; readonly width: number };
export interface Line {
  readonly n: number;                      // 줄 번호(D5)
  readonly first: number; readonly last: number;   // 글자 범위 [first, last]
  readonly units: readonly LineUnit[];
  /**
   * units 의 글을 이은 것(gap 은 " ", 대응표 없는 글자는 "�"). 단위 하나가 text 의 UTF-16 몇 단위인지는 단위마다 다르다 —
   * 합자 글자("fi")는 둘 이상, BMP 밖 글자(서러게이트 쌍)는 둘, 빈 대응은 0. 글자를 짚을 때는 units 로 하고 text 의 UTF-16 색인을 쓰지 않는다
   */
  readonly text: string;
  readonly print: string;
  readonly box: readonly [number, number, number, number];
  /**
   * 잉크 상자(4단계 B 과제 12b — line-ink.ts): box ∪ 글자마다의 글리프 윤곽 경계. "이 편집이 그리는 곳"(검증의 편집 상자·화면 가리개·강조)만 쓴다 —
   * 조판(맞힘·차례·선반·겹침·넘침·곳 상자)은 box
   */
  readonly ink: readonly [number, number, number, number];
  /** 줄 글자 모두의 윤곽을 읽었는가(false 면 읽지 못한 글자는 box 로 대신했다) */
  readonly inkKnown: boolean;
  readonly block: LineBlock | null;
}

/** 공백으로 치는 글(가상의 공백을 그 옆에 두지 않고, 낱말 틈으로 센다) */
const SPACES: ReadonlySet<string> = new Set([" ", " ", "　"]);
const NO_TEXT = "�";

/** 쪽의 /Rotate 와 바로 선 방향(UPRIGHT)은 line-glyph-box.ts(바꾸기의 곳 상자와 함께 쓴다 — 4단계 B 과제 7) */
export type { PageRotation } from "./line-glyph-box.ts";
/** d 가 바로 선 방향 up 에서 1e-3 rad 안인가 */
const isUpright = (d: Vec, up: Vec): boolean => Math.abs(Math.atan2(up[0] * d[1] - up[1] * d[0], up[0] * d[0] + up[1] * d[1])) <= ANGLE_TOL_RAD;

/** 쪽 수준 글자의 행렬(셈은 line-glyph-frames.ts — 가리기의 판정 상자와 함께 쓴다)과 바로 선 방향 */
class Frames extends GlyphFrames {
  /** 보이는 쪽에서 왼→오른인 방향(기본 사용자 공간) */
  readonly up: Vec;
  constructor(read: PageRead, up: Vec) {
    super(read);
    this.up = up;
  }
  /** 글자 행렬의 x 축 방향(전진이 0 인 줄머리 글자의 방향) */
  dir(g: Glyph): Vec | null {
    const f = this.of(g);
    const len = f === null ? 0 : Math.hypot(f[0], f[1]);
    return f !== null && len > 0 ? [f[0] / len, f[1] / len] : null;
  }
}

/** 글자 행렬이 돌았거나 기울었거나 뒤집혔다(x 축이 바로 선 방향에서 1e-3 rad 넘게, 두 축이 직각에서 1e-3 rad 넘게, 손잡이가 바뀜) */
function tilted(f: readonly [number, number, number, number], up: Vec): boolean {
  const [a, b, c, d] = f;
  const scale = Math.hypot(a, b) * Math.hypot(c, d);
  if (!(scale > 0)) return true;
  return (a * d - b * c) / scale <= 0 || Math.abs(a * c + b * d) / scale > Math.sin(ANGLE_TOL_RAD) || !isUpright([a, b], up);
}

/** 열린 줄: 글자 범위와 지금의 진행 방향(전진이 0 인 글자는 앞 글자의 방향) */
interface Open { first: number; last: number; dir: Vec | null; units: LineUnit[] }

/**
 * h 와 g 사이(방향 u 기준): 틈 = h 원점 − (g 원점 + g 전진), 물러남 = h 원점 − g 원점(뒤로 감은 g 의 원점에서 잰다 — 요약 시험
 * "6 − 11 = −5pt = −0.5em"), 기준선 거리 = 원점 차의 수직 성분
 */
function measure(g: Glyph, h: Glyph, u: Vec): { gap: number; back: number; base: number } {
  const dx = h.x - g.x, dy = h.y - g.y;
  const back = dx * u[0] + dy * u[1];
  return { gap: back - (g.ax * u[0] + g.ay * u[1]), back, base: Math.abs(-dx * u[1] + dy * u[0]) };
}

/** h 가 열린 줄(끝 글자 g)에 이어지는가. 이어지면 틈(pt), 아니면 null */
function joinGap(open: Open, g: Glyph, h: Glyph): number | null {
  // ① 둘 다 쪽 수준이거나 같은 폼 실행 안
  if (g.inForm !== h.inForm || g.formRun !== h.formRun) return null;
  // ② 진행 방향(전진이 0 인 글자는 앞 글자의 방향)
  const hd = advanceDir(h);
  if (open.dir !== null && hd !== null && Math.hypot(open.dir[0] - hd[0], open.dir[1] - hd[1]) > DIRECTION_TOL) return null;
  const { gap, back, base } = measure(g, h, open.dir ?? hd ?? [1, 0]);
  const em = emOf(g);
  // ③ 기준선 ④ 뒤로는 g 의 원점에서 0.5em 까지, 앞으로는 g 의 끝에서 1.5em 까지
  if (base > BASELINE_TOL_PT + GROUP_EPS_PT) return null;
  if (back < -LINE_BACK_EM * em - GROUP_EPS_PT || gap > LINE_GAP_EM * em + GROUP_EPS_PT) return null;
  return gap;
}

/**
 * 가상의 공백(D8): 앞 글자 g 와 뒤 글(rightText) 사이 틈(pt)이 g 의 0.2em 이상이고 양쪽이 공백 글자가 아니면. 다시 놓기의 간격 규칙도 쓴다.
 * em: 문턱(5단계 B3 과제 14 고침 1 — 찾기 창 요청은 PDF.js 와 같은 FIND_SPACE_EM 으로 따로 센다)
 */
export function virtualSpace(g: Glyph, rightText: string | null, gap: number, em: number = WORD_GAP_EM): boolean {
  return gap >= em * emOf(g) - GROUP_EPS_PT && !isSpaceText(g.text) && !isSpaceText(rightText);
}

const glyphUnit = (g: Glyph): LineUnit => ({ kind: "glyph", k: g.k, text: g.text ?? NO_TEXT });
const isSpaceText = (t: string | null): boolean => t !== null && SPACES.has(t);

/**
 * 쪽의 글자를 줄로 묶는다(찍힌 차례, 번호는 첫 글자의 차례로 0부터). 글자가 없으면 빈 배열.
 * rotate(원본 쪽의 /Rotate)는 "돌린 글"(rotated)의 판정과 바로 선 줄의 상자 방향에만 쓴다 — 줄 경계·번호·글·지문은 rotate 와 무관하다.
 * onJoin: 같은 줄로 이은 글자 쌍마다 그 틈(pt)을 알린다(5단계 B3 과제 14 고침 1 — 찾기 창 요청의 공백 문턱을 따로 센다). 줄 묶기에는 영향이 없다
 */
export function groupLines(read: PageRead, rotate: PageRotation = 0, onJoin?: (g: Glyph, h: Glyph, gap: number) => void): Line[] {
  const glyphs = read.glyphs;
  const frames = new Frames(read, UPRIGHT[rotate]);
  const out: Line[] = [];
  const upright: boolean[] = [];
  let open: Open | null = null;
  for (const h of glyphs) {
    const g = open === null ? null : glyphs[open.last]!;
    const gap = open === null || g === null ? null : joinGap(open, g, h);
    if (open === null || g === null || gap === null) {
      if (open !== null) closeLine(read, frames, open, out, upright);
      open = { first: h.k, last: h.k, dir: advanceDir(h) ?? frames.dir(h), units: [glyphUnit(h)] };
      continue;
    }
    onJoin?.(g, h, gap);
    if (virtualSpace(g, h.text, gap)) {
      open.units.push({ kind: "gap", before: h.k, width: gap });
    }
    open.units.push(glyphUnit(h));
    open.last = h.k;
    open.dir = advanceDir(h) ?? open.dir;
  }
  if (open !== null) closeLine(read, frames, open, out, upright);
  // 줄을 건너 보는 까닭 둘: 겹쳐 찍은 글자(overprint), 다른 줄 사이에 끼어든 줄(interleaved)
  const lineOf: number[] = new Array<number>(glyphs.length);
  out.forEach((l, i) => lineOf.fill(i, l.first, l.last + 1));
  const marked = withBlock(out, overprintLines(glyphs, lineOf), "overprint");
  return withBlock(marked, interleavedLines(glyphs, out, upright, lineOf, frames.up), "interleaved");
}

/** 줄들에 까닭을 건다(LINE_BLOCKS 에서 앞선 까닭이 이미 있으면 그대로) */
function withBlock(lines: Line[], which: ReadonlySet<number>, block: LineBlock): Line[] {
  if (which.size === 0) return lines;
  const rank = LINE_BLOCKS.indexOf(block);
  return lines.map((l, i) => (which.has(i) && (l.block === null || LINE_BLOCKS.indexOf(l.block) > rank) ? { ...l, block } : l));
}

/** 줄 하나를 닫는다: 글·지문·까닭·상자. 바로 선 줄인지도 함께 쌓는다(끼어든 줄 찾기가 쓴다) */
function closeLine(read: PageRead, frames: Frames, open: Open, out: Line[], upright: boolean[]): void {
  const glyphs = read.glyphs.slice(open.first, open.last + 1);
  const text = open.units.map((u) => (u.kind === "gap" ? " " : u.text)).join("");
  const head = glyphs[0]!;
  const block = blockOf(read, frames, glyphs);
  const straight = open.dir !== null && isUpright(open.dir, frames.up) && block !== "rotated" && block !== "vertical";
  const box = glyphsBox(glyphs, straight ? frames.up : null);
  const { ink, inkKnown } = lineInk(glyphs, (g) => frames.inkFrame(g), box);
  out.push({ n: out.length, first: open.first, last: open.last, units: open.units, text, print: linePrint(text, head.x, head.y), box, ink, inkKnown, block });
  upright.push(straight);
}

/** 탭·줄바꿈 밖의 제어·방향 문자가 들었는가(입력 칸이 지우는 글자) */
const hasControl = (t: string): boolean => {
  const plain = t.replace(/[\t\n\r]/g, "");
  return stripControls(plain) !== plain;
};

/** 고칠 수 없는 까닭(LINE_BLOCKS 차례에서 앞선 것). 글자를 내지 못한 찍기가 있는 쪽(skipped > 0)은 모든 줄에 untrusted 가 걸린다 */
function blockOf(read: PageRead, frames: Frames, glyphs: readonly Glyph[]): LineBlock | null {
  const has = new Set<LineBlock>();
  if (read.skipped > 0) has.add("untrusted");
  for (const g of glyphs) {
    if (g.inForm) has.add("form");
    if (g.marked) has.add("marked-alt");
    if (g.font.vertical) has.add("vertical");
    const dir = advanceDir(g);
    const frame = frames.of(g);
    if ((dir !== null && !isUpright(dir, frames.up)) || (frame !== null && tilted(frame, frames.up))) has.add("rotated");
    // 대응표가 제어·방향 문자를 주면 입력 칸(stripControls)이 그 글을 지워 같은 글조차 되돌려 보낼 수 없다 — 대응표 없는 글자와 같이 막는다(과제 15).
    // 탭·줄바꿈은 공백류 글자로 두는 기존 규칙(line-group-edge.test.ts)을 따라 막지 않는다
    if (g.text === null || hasControl(g.text)) has.add("no-unicode");
    // Tr 3(채우지도 긋지도 않음)·7(잘라내기에만 더함)은 보이지 않는다
    if (g.state.mode === 3 || g.state.mode === 7) has.add("invisible");
    if (g.bad === "width-unknown" && g.font.widthless) has.add("no-widths");
    else if (g.bad !== null) has.add("untrusted");
    // 뒤집힌 Type 3 FontMatrix: 글리프 절차가 거꾸로 그렸는지 알 수 없다 — 바로 선 글이라고도 돌린 글이라고도 할 수 없다
    if (g.font.emScale < 0) has.add("untrusted");
  }
  return LINE_BLOCKS.find((b) => has.has(b)) ?? null;
}

/** 줄의 기존 낱말 틈(가상의 공백과 공백 글자의 전진)의 중앙값(pt). 없으면 null */
export function wordGapOf(read: PageRead, line: Line): number | null {
  const gaps: number[] = [];
  for (const u of line.units) {
    if (u.kind === "gap") gaps.push(u.width);
    else if (isSpaceText(read.glyphs[u.k]!.text)) gaps.push(Math.hypot(read.glyphs[u.k]!.ax, read.glyphs[u.k]!.ay));
  }
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return gaps.length % 2 === 1 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
}
