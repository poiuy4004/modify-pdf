// 그림 목록(image-draws.ts)만 쓰는 작은 클립·소프트 마스크 추적기(5단계 A 과제 2 — 계획 D7·D8).
// 글자 읽기(line-glyphs.ts)는 클립 세대 번호만 센다 — 그림을 옮길 수 있는지 알려면 클립의 모양이 필요해 따로 둔다.
// 클립: 경로가 `re` 하나이고 그때 CTM 이 축 정렬(b=c=0) 또는 90° 돌림(a=d=0)이면 사용자 공간 상자, 그 밖의 경로(m l c v y h, re 둘 이상,
// 기운 CTM·모르는 CTM 의 re, 빈 경로)는 "복잡". W·W* 뒤 칠하기·n 에서 지금 클립 ∩ 경로(없음∩상자=상자, 상자∩상자=교집합, 복잡이 이긴다).
// 글자 클립: 덩이(BT…ET) 동안 렌더 모드가 4~7 이었던 적이 있으면 그 ET 에서 복잡. 모르는 Tr 피연산자는 클립 모드로 본다(안전 쪽).
// 소프트 마스크: gs 의 ExtGState 에 /SMask 사전이 있으면 켬, /SMask /None 이면 끔(D8). 어느 사전인지 모르면 켬(안전 쪽).
// 클립·소프트 마스크·렌더 모드는 q/Q 로 저장·복원한다. q 중첩이 Q_DEPTH_LIMIT 를 넘으면 ClipDepthError — 부르는 쪽이 그 쪽을 unreadable 로.
import type { Box, Matrix } from "../core/coords.ts";
import type { ImageClip } from "../core/image-draw-info.ts";
import { IMAGE_MATRIX_EPS } from "../core/image-edit-limits.ts";
import type { ContentOperand } from "./content-tokens.ts";
import { numbers } from "./line-cmd.ts";
import { Q_DEPTH_LIMIT } from "./line-limits.ts";

/** q 중첩이 너무 깊다 — 그 쪽의 그림 목록은 unreadable */
export class ClipDepthError extends Error {}

/** gs 이름 → 소프트 마스크를 켬·끔·그대로(찾지 못한 이름은 그대로 — PDF.js 도 무시한다) */
export type GsLookup = (name: string) => "on" | "off" | "keep";

/** 추적기의 지금 상태 */
export interface ClipState { readonly clip: ImageClip; readonly softMask: boolean }

interface Saved { readonly clip: ImageClip; readonly softMask: boolean; readonly mode: number }

const NONE: ImageClip = { kind: "none" };
const COMPLEX: ImageClip = { kind: "complex" };
/** 칠하기·끝내기 연산자 — 여기서 걸어 둔 클립(W·W*)이 적용되고 경로가 비워진다 */
const PAINT_ENDS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);
const PATH_BUILDERS = new Set(["m", "l", "c", "v", "y", "h"]);

/** re 의 사용자 공간 상자 — CTM 이 축 정렬·90° 일 때만(아니면 null) */
function rectBox(operands: readonly ContentOperand[], ctm: Matrix | null): Box | null {
  const v = numbers({ operands }, 4);
  if (v === null || ctm === null) return null;
  const [a, b, c, d, e, f] = ctm;
  const small = (x: number): boolean => Math.abs(x) <= IMAGE_MATRIX_EPS;
  if (!((small(b) && small(c)) || (small(a) && small(d)))) return null;
  const [x, y, w, h] = v as [number, number, number, number];
  const xs: number[] = [], ys: number[] = [];
  for (const [u, t] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as const) {
    xs.push(a * u + c * t + e);
    ys.push(b * u + d * t + f);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 지금 클립 ∩ 상자(복잡이 이긴다). 겹치지 않으면 넓이 0 인 상자 */
function intersect(clip: ImageClip, box: Box | null): ImageClip {
  if (clip.kind === "complex" || box === null) return COMPLEX;
  if (clip.kind === "none") return { kind: "rect", box };
  const x0 = Math.max(clip.box[0], box[0]), y0 = Math.max(clip.box[1], box[1]);
  return { kind: "rect", box: [x0, y0, Math.max(x0, Math.min(clip.box[2], box[2])), Math.max(y0, Math.min(clip.box[3], box[3]))] };
}

/** 렌더 모드(PDF.js 처럼 `(v | 0) & 7` 로 접는다 — line-glyph-ops.ts renderMode). 모르면 7(클립 모드 — 안전 쪽) */
function renderMode(operands: readonly ContentOperand[]): number {
  const v = numbers({ operands }, 1);
  return v === null ? 7 : (v[0]! | 0) & 7;
}

export class ClipTracker {
  private readonly gs: GsLookup;
  private clip: ImageClip = NONE;
  private softMask = false;
  private mode = 0;
  private readonly stack: Saved[] = [];
  /** 지금 경로: 사각 상자(re 하나일 때), 복잡 여부, 경로 조각 수 */
  private path: { box: Box | null; complex: boolean; count: number } = { box: null, complex: false, count: 0 };
  private pendingClip = false;
  /** 지금 글자 덩이에서 클립 모드였던 적이 있다 */
  private textClip = false;
  private inText = false;

  /** initial: 시작 클립·소프트 마스크(폼을 따로 훑을 때 부른 자리의 것 — 5단계 B2 과제 7). 없으면 클립 없음·마스크 끔 */
  constructor(gs: GsLookup, initial?: ClipState) {
    this.gs = gs;
    if (initial !== undefined) {
      this.clip = initial.clip;
      this.softMask = initial.softMask;
    }
  }

  current(): ClipState {
    return { clip: this.clip, softMask: this.softMask };
  }

  push(): void {
    if (this.stack.length >= Q_DEPTH_LIMIT) throw new ClipDepthError("q 중첩이 너무 깊음");
    this.stack.push({ clip: this.clip, softMask: this.softMask, mode: this.mode });
  }

  /** 쪽 수준의 남는 Q 는 무시한다(PDF.js 와 같다) */
  pop(): void {
    const s = this.stack.pop();
    if (s === undefined) return;
    this.clip = s.clip;
    this.softMask = s.softMask;
    this.mode = s.mode;
  }

  /** 연산자 하나. ctm = 그 연산자 때의 CTM(모르면 null) */
  op(op: string, operands: readonly ContentOperand[], ctm: Matrix | null): void {
    if (op === "q") return this.push();
    if (op === "Q") return this.pop();
    if (op === "re") return this.addRect(operands, ctm);
    if (PATH_BUILDERS.has(op)) return this.addPath();
    if (op === "W" || op === "W*") {
      this.pendingClip = true;
      return;
    }
    if (PAINT_ENDS.has(op)) return this.endPath();
    if (op === "gs") return this.setGs(operands);
    this.textOp(op, operands);
  }

  private addRect(operands: readonly ContentOperand[], ctm: Matrix | null): void {
    const box = this.path.count === 0 ? rectBox(operands, ctm) : null;
    this.path = { box, complex: this.path.complex || box === null, count: this.path.count + 1 };
  }

  /** 선·곡선 경로 조각은 늘 복잡 */
  private addPath(): void {
    this.path = { box: null, complex: true, count: this.path.count + 1 };
  }

  private endPath(): void {
    if (this.pendingClip) this.clip = intersect(this.clip, this.path.complex || this.path.count === 0 ? null : this.path.box);
    this.pendingClip = false;
    this.path = { box: null, complex: false, count: 0 };
  }

  private setGs(operands: readonly ContentOperand[]): void {
    const only = operands.length === 1 ? operands[0]! : null;
    const verdict = only?.kind === "name" ? this.gs(only.value) : "on";
    if (verdict !== "keep") this.softMask = verdict === "on";
  }

  private textOp(op: string, operands: readonly ContentOperand[]): void {
    if (op === "Tr") {
      this.mode = renderMode(operands);
      if (this.inText && this.mode >= 4) this.textClip = true;
    } else if (op === "BT") {
      this.inText = true;
      this.textClip = this.mode >= 4;
    } else if (op === "ET") {
      if (this.inText && this.textClip) this.clip = COMPLEX;
      this.inText = false;
      this.textClip = false;
    }
  }
}
