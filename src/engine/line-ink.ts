// 줄의 잉크 상자(4단계 B 과제 12b — 조정자 판정 「bColor ink」): ink = 줄 상자(box) ∪ 줄 글자마다의 글리프 윤곽 경계(기본 사용자 공간).
// box 는 전진폭으로 셈해 결합 글자(전진 0)·꼬리·기울인 글자의 잉크를 덮지 못한다. 조판(맞힘·차례·선반·겹침·넘침·곳 상자)은 그대로 box 를 쓰고,
// "이 편집이 그리는 곳"(검증의 편집 상자, 화면의 가리개·줄 강조·표시)만 ink 를 쓴다.
// 윤곽은 LineFont.ink(1/1000 글자 공간, 원점 기준)를 글자 렌더링 행렬(Tf 크기 × Tz, 글자 행렬 × CTM — 올림 Ts 는 원점 Glyph.x·y 에 이미 들었다)로
// 옮긴다. 글자 하나라도 윤곽을 모르면(폰트에 ink 가 없음·null) 그 글자는 box 로 대신하고 inkKnown = false. 일은 줄 글자 수에 선형이다
// (윤곽은 폰트·글리프마다 한 번만 읽는다 — line-font-program.ts).
// 획 그리기 모드(Tr 1·2·5·6 — 수정 1): 윤곽 밖으로 선 굵기 w 의 반이 더 나간다. 두 렌더러의 값 가운데 큰 것을 더한다(둘 다 덮게):
//  - PDF 규칙(poppler): 사용자 공간의 반지름 w/2 원을 CTM 으로 → 축마다 (w/2)·|CTM 의 그 축 열|.
//  - PDF.js 6.5.438(pdf.mjs showText — lineWidth /= textMatrixScale(= |Tm 의 x 행|, BT 에서 1), paintChar 는 글꼴 크기로 늘리고 줄여 상쇄):
//    반지름 w/(2s) 원을 diag(Tz, −1) × Tm × CTM 으로.
// 패턴 획은 모름(patternStroke). 이음이 둥글게(1)·깎기(2)일 때만 정확하다. 뾰족 이음(0)은 뾰족 한도(M — 추적하지 않음)만큼 더 나가므로, 선 굵기를 모르거나 0(장치 1화소)이면 모름.
import type { Glyph } from "./line-glyphs.ts";

type Box = readonly [number, number, number, number];
type Lin = readonly [number, number, number, number];
/** 글자의 행렬들(선형 부분): frame = 글자 행렬 × CTM, tm = 글자 행렬, ctm. 폼 안 글자 등 모르면 null */
export interface GlyphFrame { readonly frame: Lin; readonly tm: Lin; readonly ctm: Lin }
export type FrameOf = (g: Glyph) => GlyphFrame | null;

export interface LineInk {
  readonly ink: Box;
  readonly inkKnown: boolean;
}

const STROKE_MODES = new Set([1, 2, 5, 6]);

/**
 * 패턴 획인가(수정 2): 획 색 공간이 이름 /Pattern 이거나, 마지막 획 색 명령이 이름 피연산자를 가진 SCN(패턴 고르기 — 이름 붙은 색 공간이
 * Pattern 인 경우). PDF.js(pdf.mjs paintChar 17455~17463)는 패턴 획의 굵기를 패턴 행렬의 최대 특이값으로 다시 맞춘다 — 셈에 넣지 않으므로 모름
 */
export function patternStroke(stroke: string): boolean {
  const bar = stroke.indexOf("|");
  const space = stroke.slice(0, bar), cmd = stroke.slice(bar + 1);
  return space === "/Pattern" || /^SCN\b.*\/\S+\s*$/.test(cmd);
}

/** 획 모드 글자의 윤곽 밖 여유 [dx, dy](기본 사용자 공간). 획을 그리지 않으면 [0, 0], 정확히 모르면 null */
export function strokePad(g: Glyph, f: GlyphFrame): readonly [number, number] | null {
  if (!STROKE_MODES.has(g.state.mode)) return [0, 0];
  if (patternStroke(g.paint.stroke)) return null;
  const w = g.paint.width === "" ? NaN : Number(g.paint.width);
  const join = g.paint.join === "" ? NaN : Number(g.paint.join);
  if (!(w > 0) || !Number.isFinite(w) || (join !== 1 && join !== 2)) return null;
  const [ca, cb, cc, cd] = f.ctm;
  const spec = [(w / 2) * Math.hypot(ca, cc), (w / 2) * Math.hypot(cb, cd)];
  const s = Math.hypot(f.tm[0], f.tm[1]);
  if (!(s > 0)) return null;
  const r = w / (2 * s), h = g.state.hScale;
  const [a, b, c, d] = f.frame;
  const pdfjs = [r * Math.hypot(h * a, c), r * Math.hypot(h * b, d)];
  const pad = [Math.max(spec[0]!, pdfjs[0]!), Math.max(spec[1]!, pdfjs[1]!)] as const;
  return pad.every(Number.isFinite) ? pad : null;
}

/** 글자 하나의 윤곽 경계(기본 사용자 공간 — 획 모드면 획 여유까지). 그리는 것이 없으면 "empty", 모르면 null */
export function glyphInk(g: Glyph, f: GlyphFrame | null): Box | "empty" | null {
  if (f === null || g.font.ink === undefined || g.font.vertical) return null;
  const b = g.font.ink(g.unit);
  if (b === null || b === "empty") return b;
  const pad = strokePad(g, f);
  if (pad === null) return null;
  const sx = (g.state.size * g.state.hScale) / 1000, sy = g.state.size / 1000;
  const [a, bb, c, d] = f.frame;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [u, v] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]] as const) {
    const tx = u * sx, ty = v * sy;
    const x = g.x + tx * a + ty * c, y = g.y + tx * bb + ty * d;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const out = [x0 - pad[0], y0 - pad[1], x1 + pad[0], y1 + pad[1]] as const;
  return out.every(Number.isFinite) ? out : null;
}

/** 줄 글자들의 ink(box 를 늘 덮는다) */
export function lineInk(glyphs: readonly Glyph[], frameOf: FrameOf, box: Box): LineInk {
  let [x0, y0, x1, y1] = box;
  let known = true;
  for (const g of glyphs) {
    const b = glyphInk(g, frameOf(g));
    if (b === null) {
      known = false;
      continue;
    }
    if (b === "empty") continue;
    x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
  }
  return { ink: [x0, y0, x1, y1], inkKnown: known };
}
