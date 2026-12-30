// 글자 목록 해석(line-glyphs.ts)의 상태 연산자들(4단계 A 과제 4): q/Q·cm·글자 상태·글자 위치·색·잘라내기·gs·표시 내용.
// 찍기 명령(Tj·TJ·'·")과 Do 는 line-glyphs.ts 에 있다.
// 원칙 — 틀리게 읽느니 믿을 수 없다고 한다: 피연산자 수가 틀리거나(PDF.js 는 남는 피연산자를 다음 명령에 넘겨 쓴다) 수가 아니거나
// 유한하지 않으면 값을 쓰지 않고 "모름" 표시를 남긴다 — 숫자가 아닌 값이 좌표로 새지 않는다. 표시는 그 값을 다시 바르게 정할 때 풀린다.
import type { Matrix } from "../core/coords.ts";
import { LESS, latin1, readName, skipSpace, skipStringOrDict, SOLIDUS, GREATER, LEFT_PAREN } from "./content-lexer.ts";
import type { Cursor } from "./content-lexer.ts";
import { mul, moveTo, nextLine, setMatrix, TEXT_START, type TextState } from "./line-glyph-state.ts";
import type { LineFont } from "./line-font.ts";
import type { ResourceView } from "./line-resources.ts";
import { deviceColorAt, numbers, type Cmd } from "./line-cmd.ts";
import { applyGsPaint, INITIAL_PAINT, PAINT_OPS, type Paint } from "./line-paint.ts";

export { numbers, type Cmd };

/** 그래픽 상태에 남는 "모름" 표시(비트). 글자에 닿으면 after-unknown */
export const BAD_CTM = 1;      // cm 을 읽지 못함 — Q 로 되돌아갈 때까지
export const BAD_SIZE = 4;     // Tf 크기 0·음수
export const BAD_TC = 8;
export const BAD_TW = 16;
export const BAD_TZ = 32;      // Tz 를 읽지 못함 또는 0
export const BAD_TS = 64;
export const BAD_TR = 128;
/** TL 을 읽지 못함 — 글자가 아니라 T*·'·" 의 줄 옮김에 닿는다 */
export const BAD_TL = 256;

/** 그래픽 상태(q 가 통째로 저장한다 — 글자 행렬은 들지 않는다) */
export interface Gfx {
  ctm: Matrix;
  fontName: string | null;
  font: LineFont | null;
  /** ExtGState 가 폰트를 정했다(다음 Tf 까지, q/Q 로 저장·복원) — 그동안 찍기는 글자를 내지 않는다 */
  gsFont: boolean;
  size: number; tc: number; tw: number; hScale: number; leading: number; mode: number; rise: number;
  /** 채움 색 공간과 지문 */
  space: string; fill: string;
  /** 획 색 공간(SC·SCN 이 지문에 쓴다)과 획 상태(불변 값 — line-paint.ts, 4단계 B 과제 2) */
  strokeSpace: string; paint: Paint;
  clip: number;
  bad: number;
}
export const initialGfx = (ctm: Matrix): Gfx => ({
  ctm, fontName: null, font: null, gsFont: false, size: 0, tc: 0, tw: 0, hScale: 1, leading: 0, mode: 0, rise: 0,
  space: "DeviceGray", fill: "DeviceGray|g 0", strokeSpace: "DeviceGray", paint: INITIAL_PAINT, clip: 0, bad: 0,
});

/** 상태 연산자가 만지는 해석기의 몫 */
export interface OpHost {
  readonly bytes: Uint8Array;
  readonly res: ResourceView;
  gfx: Gfx;
  text: TextState;
  inText: boolean;
  /** 펜(Tlm 위의 거리)을 모름 — 줄 옮김에서 풀린다 */
  penUnknown: boolean;
  /** 줄 행렬을 모름 — Tm·BT 에서 풀린다 */
  lineUnknown: boolean;
  /** 그래픽 상태가 바뀌었다(글자 상태 캐시를 버린다) */
  touched(): void;
  nextClip(): number;
  pushQ(): void;
  popQ(): void;
  pushMarked(marked: boolean): void;
  popMarked(): void;
  beginText(): void;
  /** 쪽 수준의 자리 명령 기록 */
  move(c: Cmd): void;
}

/** 피연산자가 이름 하나면 그 이름 */
const oneName = (c: Cmd): string | null => (c.operands.length === 1 && c.operands[0]!.kind === "name" ? c.operands[0]!.value : null);

/** 수 하나짜리 글자 상태: 바르게 읽으면 bit 를 풀고 값을 쓴다 */
function scalar(h: OpHost, c: Cmd, bit: number, set: (g: Gfx, v: number) => boolean): void {
  const v = numbers(c, 1);
  const ok = v !== null && set(h.gfx, v[0]!);
  h.gfx.bad = ok ? h.gfx.bad & ~bit : h.gfx.bad | bit;
  h.touched();
}

function setFont(h: OpHost, c: Cmd): void {
  const [name, size] = c.operands;
  h.gfx.gsFont = false;
  if (c.operands.length !== 2 || name?.kind !== "name" || size?.kind !== "number" || !Number.isFinite(size.value)) {
    // 어느 폰트인지 모른다 — 폰트 없음과 같다(글자를 내지 않는다). 크기도 모른다
    h.gfx.fontName = null;
    h.gfx.font = null;
    h.gfx.bad |= BAD_SIZE;
  } else {
    h.gfx.fontName = name.value;
    h.gfx.font = h.res.font(name.value);
    h.gfx.size = size.value;
    h.gfx.bad = (h.gfx.bad & ~BAD_SIZE) | (size.value > 0 ? 0 : BAD_SIZE);
  }
  h.touched();
}

/** 줄 옮김 하나를 적용한다(읽지 못한 피연산자면 줄 행렬을 모른다) */
function lineMove(h: OpHost, c: Cmd, apply: () => TextState | null): void {
  if (h.inText) h.move(c);
  const next = apply();
  if (next === null) {
    h.lineUnknown = true;
    h.penUnknown = true;
    return;
  }
  h.text = next;
  h.penUnknown = false;
}

const td = (h: OpHost, c: Cmd, leading: boolean): void => lineMove(h, c, () => {
  const v = numbers(c, 2);
  if (v === null) return null;
  if (leading) {
    h.gfx.leading = -v[1]!;
    h.gfx.bad &= ~BAD_TL;
  }
  return moveTo(h.text, v[0]!, v[1]!);
});

/** T* 와 '·" 의 줄 옮김 */
export function starLine(h: OpHost): boolean {
  if (h.gfx.bad & BAD_TL) return false;
  h.text = nextLine(h.text, h.gfx.leading);
  h.penUnknown = false;
  return true;
}

function textMatrixOp(h: OpHost, c: Cmd): void {
  if (h.inText) h.move(c);
  const v = numbers(c, 6);
  if (v === null) {
    h.lineUnknown = true;
    h.penUnknown = true;
    return;
  }
  h.text = setMatrix(v as unknown as Matrix);
  h.lineUnknown = false;
  h.penUnknown = false;
}

/**
 * 채움 색 지문: 색 공간 + 연산자 + 피연산자의 원문. 장치 색 연산자(device)는 PDF.js 가 실제로 쓰는 피연산자(deviceColorAt — 모자라거나 수가
 * 아니면 바꾸지 않고, 남으면 마지막 n 개)의 원문만 싣는다(B 과제 2 수정 1·과제 3)
 */
function fill(h: OpHost, c: Cmd, space: string | null, device = false): void {
  const at = device ? deviceColorAt(c) : c.at;
  if (at === null) return;
  const raw = at.map(([s, e]) => latin1(h.bytes, s, e)).join(" ");
  if (space !== null) h.gfx.space = space;
  h.gfx.fill = `${h.gfx.space}|${c.op} ${raw}`;
  h.touched();
}

/** BDC 의 사전 피연산자 << … >> 의 맨 위 수준에 /ActualText·/Alt·/E 가 있는가(속 사전은 건너뛴다 — 값 자리의 이름도 보수적으로 센다) */
export function inlineDictMarked(bytes: Uint8Array, start: number, end: number): boolean {
  const cur: Cursor = { bytes, pos: start + 2 };
  while (cur.pos < end - 2) {
    skipSpace(cur);
    const c = bytes[cur.pos];
    if (c === GREATER && bytes[cur.pos + 1] === GREATER) return false;
    if (c === SOLIDUS) {
      const name = readName(cur);
      if (name === "ActualText" || name === "Alt" || name === "E") return true;
    } else if (c === LEFT_PAREN || c === LESS) skipStringOrDict(cur);
    else cur.pos++;
  }
  return false;
}

function beginMarked(h: OpHost, c: Cmd): void {
  const props = c.operands[1];
  if (c.operands.length !== 2 || props === undefined) return h.pushMarked(true); // 모르면 걸린 것으로(고칠 수 없는 쪽)
  if (props.kind === "name") return h.pushMarked(h.res.propsMarked(props.value));
  const [s, e] = c.at[1]!;
  h.pushMarked(props.kind === "other" && h.bytes[s] === LESS && h.bytes[s + 1] === LESS ? inlineDictMarked(h.bytes, s, e) : true);
}

function gstate(h: OpHost, c: Cmd): void {
  const name = oneName(c);
  // 피연산자가 틀리면 어느 ExtGState 인지 몰라 폰트를 정했는지도 모른다 — 정한 것으로 본다(그 뒤 글자를 내지 않는다)
  if (name === null || h.res.gsSetsFont(name)) h.gfx.gsFont = true;
  h.touched();
  // 획 값(4단계 B 과제 2): 어느 사전인지 모르면 모두 모른다. 찾지 못한 이름은 바꾸지 않는다(gsPaint 가 {} — PDF.js 도 무시한다)
  applyGsPaint(h, name === null ? "unknown" : h.res.gsPaint(name));
}

function concat(h: OpHost, c: Cmd): void {
  const v = numbers(c, 6);
  if (v === null) h.gfx.bad |= BAD_CTM;
  else h.gfx.ctm = mul(v as unknown as Matrix, h.gfx.ctm);
  h.touched();
}

/**
 * 설치본 PDF.js(6.5.438)는 Tr 값을 검사 없이 저장하고 그릴 때 `mode & 3`(채움·획·보이지 않음)과 `mode & 4`(잘라내기)로만 본다
 * (pdf.mjs showText — FILL_STROKE_MASK·ADD_TO_PATH_FLAG, 비트 연산이라 ToInt32 뒤). 그래서 범위 밖 값(11, −1, 2.5)도 `(v | 0) & 7` 로
 * 접어 같은 뜻으로 둔다 — 11·−1 은 보이지 않음(3·7). 이렇게 하면 mode 는 늘 0~7 이고 "보이지 않음 = 3·7" 판정(줄 묶기·찍힌 글자 집합)이 PDF.js 와 같다
 */
function renderMode(g: Gfx, v: number, h: OpHost): boolean {
  const m = (v | 0) & 7;
  if (m >= 4 && g.mode !== m) g.clip = h.nextClip();
  g.mode = m;
  return true;
}

type Handler = (h: OpHost, c: Cmd) => void;
/** 연산자 → 처리. 여기 없는 연산자(경로·그림·sh·d0·d1·BX·EX·모르는 낱말 등)는 글자 상태에 닿지 않으므로 넘긴다. 획 연산자는 line-paint.ts */
const STATE_ROWS: readonly (readonly [string, Handler])[] = [
  ["q", (h) => h.pushQ()],
  ["Q", (h) => h.popQ()],
  ["cm", concat],
  ["BT", (h, c) => { h.beginText(); h.text = TEXT_START; h.lineUnknown = false; h.penUnknown = false; h.move(c); }],
  ["ET", (h, c) => { if (h.inText) h.move(c); h.inText = false; }],
  ["Tf", setFont],
  ["Tc", (h, c) => scalar(h, c, BAD_TC, (g, v) => ((g.tc = v), true))],
  ["Tw", (h, c) => scalar(h, c, BAD_TW, (g, v) => ((g.tw = v), true))],
  ["Tz", (h, c) => scalar(h, c, BAD_TZ, (g, v) => ((g.hScale = v / 100), v !== 0))],
  ["TL", (h, c) => scalar(h, c, BAD_TL, (g, v) => ((g.leading = v), true))],
  ["Ts", (h, c) => scalar(h, c, BAD_TS, (g, v) => ((g.rise = v), true))],
  ["Tr", (h, c) => scalar(h, c, BAD_TR, (g, v) => renderMode(g, v, h))],
  ["Td", (h, c) => td(h, c, false)],
  ["TD", (h, c) => td(h, c, true)],
  ["Tm", textMatrixOp],
  ["T*", (h, c) => lineMove(h, c, () => (c.operands.length === 0 && starLine(h) ? h.text : null))],
  ["g", (h, c) => fill(h, c, "DeviceGray", true)],
  ["rg", (h, c) => fill(h, c, "DeviceRGB", true)],
  ["k", (h, c) => fill(h, c, "DeviceCMYK", true)],
  ["cs", (h, c) => fill(h, c, c.at.map(([s, e]) => latin1(h.bytes, s, e)).join(" "))],
  ["sc", (h, c) => fill(h, c, null)],
  ["scn", (h, c) => fill(h, c, null)],
  ["W", (h) => { h.gfx.clip = h.nextClip(); h.touched(); }],
  ["W*", (h) => { h.gfx.clip = h.nextClip(); h.touched(); }],
  ["gs", gstate],
  ["BMC", (h, c) => h.pushMarked(c.operands.length !== 1)],
  ["BDC", beginMarked],
  ["EMC", (h) => h.popMarked()],
];
export const STATE_OPS: ReadonlyMap<string, Handler> = new Map<string, Handler>([...STATE_ROWS, ...PAINT_OPS]);
