// 가리기 쪽 훑기(redact-scan.ts)의 걷는 상태(5단계 B1 과제 4 — 계획 D8, 개정 1 I16/D29·M6·M12). 연산자 → 처리 표는 redact-scan-ops.ts.
// 그래픽 상태(CTM·선 굵기·미터·채움/획 무늬)는 q/Q 로 저장·복원한다. 클립 모양은 그림 목록과 같은 ClipTracker 가 따로 추적한다(q 깊이 상한도 그쪽이 지킨다).
// 모르는 값(CTM 넘침·숫자가 아닌 피연산자·숫자가 아닌 /LW)은 null — 그 값에 기대는 상자는 모든 곳이 된다(영역에 다 들지 않으니 지우지 않고, 겹침은 늘 참).
import type { Box, Matrix, Point } from "../core/coords.ts";
import type { ImageClip } from "../core/image-draw-info.ts";
import { quadOf } from "../core/image-matrix.ts";
import { EVERYWHERE } from "../core/redact-geometry.ts";
import { REDACT_MITER_DEFAULT, REDACT_PATH_POINTS } from "../core/redact-limits.ts";
import { ClipTracker } from "./image-draw-clip.ts";
import type { Cmd } from "./line-cmd.ts";
import { MARKED_DEPTH_LIMIT } from "./line-limits.ts";
import { PathBounds, strokePad } from "./redact-path.ts";
import type { PatternKind, ScanResources } from "./redact-scan-res.ts";
import type { MarkedProps, ScanEntry, ScanItem } from "./redact-scan.ts";

/** 쪽을 끝까지 셀 수 없다(표시 중첩·경로 점 상한 초과, 깨진 BDC/BMC) — scanPage 가 "unreadable" 로 */
export class ScanLimitError extends Error {}

/** 어디인지 모르는 그림의 네 점(경계 상자가 모든 곳) */
const EVERYWHERE_QUAD: readonly [Point, Point, Point, Point] = [
  { x: -Infinity, y: -Infinity }, { x: Infinity, y: -Infinity }, { x: Infinity, y: Infinity }, { x: -Infinity, y: Infinity },
];

const FILLS: ReadonlySet<string> = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);
const STROKES: ReadonlySet<string> = new Set(["S", "s", "B", "B*", "b", "b*"]);

interface Gfx {
  ctm: Matrix | null;
  lw: number | null;
  ml: number | null;
  fill: PatternKind | null;
  stroke: PatternKind | null;
}

type Marked = Extract<ScanItem, { kind: "marked" }>;
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** 그리는 연산자가 쓰는 무늬: 하나라도 타일링이면 타일링, 아니면 셰이딩, 둘 다 없으면 null */
function worst(a: PatternKind | null, b: PatternKind | null): PatternKind | null {
  return a === "tiling" || b === "tiling" ? "tiling" : (a ?? b);
}

/** 시작 클립(ScanEntry.clip) → 추적기의 클립 */
function entryClip(c: ScanEntry["clip"]): ImageClip {
  return c === null ? { kind: "none" } : c === "complex" ? { kind: "complex" } : { kind: "rect", box: c };
}

export class ScanState {
  readonly items: ScanItem[] = [];
  readonly clip: ClipTracker; // 소프트 마스크는 보지 않는다(클립 모양만 쓴다)
  gfx: Gfx = { ctm: [1, 0, 0, 1, 0, 0], lw: 1, ml: REDACT_MITER_DEFAULT, fill: null, stroke: null };
  private readonly saved: Gfx[] = [];
  readonly path = new PathBounds();
  private pathStart: number | null = null;
  private pathUnknown = false;
  pendingClip = false;
  private readonly open: Mutable<Marked>[] = [];
  readonly bytes: Uint8Array;
  readonly res: ScanResources;

  /** entry: 폼을 따로 훑을 때 부른 자리의 시작 상태(5단계 B2 과제 7 — 위 기본값을 덮는다) */
  constructor(bytes: Uint8Array, res: ScanResources, entry?: ScanEntry) {
    this.bytes = bytes;
    this.res = res;
    this.clip = new ClipTracker(() => "keep", entry === undefined ? undefined : { clip: entryClip(entry.clip), softMask: false });
    if (entry !== undefined) this.gfx = { ctm: entry.ctm, lw: entry.lw, ml: entry.ml, fill: entry.fillPattern, stroke: entry.strokePattern };
  }

  push(): void {
    this.saved.push({ ...this.gfx });
  }

  /** 쪽 수준의 남는 Q 는 무시한다(ClipTracker·PDF.js 와 같다) */
  pop(): void {
    this.gfx = this.saved.pop() ?? this.gfx;
  }

  /** 사용자 공간 점(CTM 을 모르면 null) */
  point(x: number, y: number): Point | null {
    const m = this.gfx.ctm;
    return m === null ? null : { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
  }

  /** 경로 연산자 하나를 만났다: 경로 시작을 기억하고, 모르는 피연산자·CTM 이면 경로를 모름으로. 점 상한을 지킨다 */
  pathOp(c: Cmd, known: boolean): void {
    this.pathStart ??= c.start;
    if (!known || this.gfx.ctm === null) this.pathUnknown = true;
    if (this.path.points > REDACT_PATH_POINTS) throw new ScanLimitError("경로 점이 너무 많음");
  }

  /** 칠하기 연산자(D8·M12·D29). 빈 경로면 그리는 것이 없어 내지 않는다 */
  paint(c: Cmd): void {
    const stroke = STROKES.has(c.op), fill = FILLS.has(c.op);
    const raw = this.pathUnknown ? EVERYWHERE : this.path.bounds();
    if (this.pathStart !== null && raw !== null) {
      const pattern = worst(fill ? this.gfx.fill : null, stroke ? this.gfx.stroke : null);
      const box = stroke ? this.padded(raw) : raw;
      this.items.push({ kind: "paint", op: c.op, pathStart: this.pathStart, opStart: c.end - c.op.length, opEnd: c.end, box, stroke, clipping: this.pendingClip, pattern, rect: !this.pathUnknown && this.path.isRect() });
    }
    this.endPath();
  }

  private padded(b: Box): Box {
    const { lw, ml, ctm } = this.gfx;
    if (lw === null || ml === null || ctm === null) return EVERYWHERE;
    const pad = strokePad(lw, ml, ctm);
    return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  }

  endPath(): void {
    this.path.reset();
    this.pathStart = null;
    this.pathUnknown = false;
    this.pendingClip = false;
  }

  /** 지금 클립이 사각이면 그 상자, 없거나 복잡하면 null(D9 — 쪽 전체로 본다) */
  clipBox(): Box | null {
    const c = this.clip.current().clip;
    return c.kind === "rect" ? c.box : null;
  }

  /** CTM 아래 단위 정사각형의 네 점(모르면 모든 곳) */
  quad(): readonly [Point, Point, Point, Point] {
    return this.gfx.ctm === null ? EVERYWHERE_QUAD : quadOf(this.gfx.ctm);
  }

  beginMarked(c: Cmd, tag: string, props: MarkedProps): void {
    if (this.open.length >= MARKED_DEPTH_LIMIT) throw new ScanLimitError("표시 내용 중첩이 너무 깊음");
    const item: Mutable<Marked> = { kind: "marked", tag, start: c.start, end: this.bytes.length, opStart: c.start, opEnd: c.end, props };
    this.items.push(item);
    this.open.push(item);
  }

  /** 짝 없는 EMC 는 무시한다. 닫히지 않은 묶음은 끝이 내용 끝(beginMarked 의 처음 값) */
  endMarked(c: Cmd): void {
    const item = this.open.pop();
    if (item !== undefined) item.end = c.end;
  }
}
