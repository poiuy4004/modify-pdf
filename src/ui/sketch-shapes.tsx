// 덧그리기 층(ObjectSketch — 3단계 과제 12)의 SVG 모양: 개체 하나를 쪽 공간 좌표 그대로 그린다(바깥 <g> 가 쪽 공간 → 층 px 변환을 건다 —
// 선 굵기도 PDF 처럼 함께 늘어난다). 엔진(engine/draw-content.ts·draw-annots.ts)과 같은 core 함수·상수를 써서 놓은 뒤 미리보기 PDF 그림과
// 1px 안에서 겹치게 한다:
//  - 사각형·타원: 상자 틀(frameMatrix) 안 가운데 원점, 선은 가운데 정렬. 채움·선은 따로 칠해 불투명도를 각각(PDF 의 ca·CA 와 같다)
//  - 선: 둥근 끝. 화살표: 각진 끝으로 from → base, 촉 삼각형 채움(arrowHead)
//  - 그리기: 모든 획을 한 경로로(smoothPath — 둥근 끝·둥근 이음), 겹친 획이 두 번 진해지지 않는다
//  - 글자 표시: 형광펜은 곱하기 섞기(ObjectSketch 가 형광펜만 따로 곱하기 섞는 SVG 에 담는다) + SKETCH_HIGHLIGHT_ALPHA(엔진 HIGHLIGHT_ALPHA 와 같은 값),
//    밑줄·취소선은 막대(barOf — 엔진과 같은 식).
//  - 메모: 쪽 공간에 그리지 않는다(SketchShape 는 null). 아이콘은 화면에 똑바로 서야 해서(덧붙임 A7 — 과제 16 판정) NoteIcons.tsx 가 층 px 에
//    따로 그린다. 그림(NoteIconShape)만 여기 둔다 — noteAppearanceOps 와 같은 그림.
// 이미지는 SVG 가 아니라 캔버스(ObjectSketch), 텍스트는 과제 15 가 더한다.
import { memo } from "react";
import { arrowHead } from "../core/arrow.ts";
import { inkPathsInPage, type PathSeg } from "../core/ink.ts";
import { SKETCH_HIGHLIGHT_ALPHA } from "../core/mark-geometry.ts";
import { BAR_AT, barOf, type QuadPoint } from "../core/mark-shape.ts";
import { frameMatrix } from "../core/object-geometry.ts";
import type { Color, InkObject, LineObject, MarkObject, PageObject, ShapeObject } from "../core/objects.ts";

const matrixAttr = (m: readonly number[]): string => `matrix(${m.join(" ")})`;

function pathD(segs: readonly PathSeg[]): string {
  return segs
    .map((s) => (s.op === "C" ? `C${s.c1.x} ${s.c1.y} ${s.c2.x} ${s.c2.y} ${s.p.x} ${s.p.y}` : `${s.op}${s.p.x} ${s.p.y}`))
    .join("");
}

function ShapeSketch({ o }: { o: ShapeObject }) {
  if (o.stroke === null && o.fill === null) return null;
  const { w, h } = o.frame;
  const paint = {
    fill: o.fill ?? "none", fillOpacity: o.opacity,
    stroke: o.stroke ?? "none", strokeOpacity: o.opacity, strokeWidth: o.strokeWidth,
  };
  return (
    <g transform={matrixAttr(frameMatrix(o.frame))}>
      {o.shape === "rect" ? <rect x={-w / 2} y={-h / 2} width={w} height={h} {...paint} /> : <ellipse rx={w / 2} ry={h / 2} {...paint} />}
    </g>
  );
}

function LineSketch({ o }: { o: LineObject }) {
  const head = o.arrow ? arrowHead(o.from, o.to, o.strokeWidth) : null;
  const pen = { stroke: o.stroke, strokeWidth: o.strokeWidth, strokeOpacity: o.opacity };
  if (head === null) return <line x1={o.from.x} y1={o.from.y} x2={o.to.x} y2={o.to.y} strokeLinecap="round" {...pen} />;
  const tri = [head.tip, head.left, head.right].map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <g>
      <line x1={o.from.x} y1={o.from.y} x2={head.base.x} y2={head.base.y} strokeLinecap="butt" {...pen} />
      <polygon points={tri} fill={o.stroke} fillOpacity={o.opacity} />
    </g>
  );
}

function InkSketch({ o }: { o: InkObject }) {
  const d = inkPathsInPage(o).map(pathD).join("");
  return <path d={d} fill="none" stroke={o.color} strokeWidth={o.width} strokeOpacity={o.opacity} strokeLinecap="round" strokeLinejoin="round" />;
}

/** 사각 영역들(UL UR LL LR × n) */
function quadsOf(o: MarkObject): { UL: QuadPoint; UR: QuadPoint; LL: QuadPoint; LR: QuadPoint }[] {
  const out = [];
  for (let i = 0; i + 8 <= o.quads.length; i += 8) {
    const p = (k: number): QuadPoint => [o.quads[i + k]!, o.quads[i + k + 1]!];
    out.push({ UL: p(0), UR: p(2), LL: p(4), LR: p(6) });
  }
  return out;
}

const polyPoints = (pts: readonly QuadPoint[]): string => pts.map((p) => `${p[0]},${p[1]}`).join(" ");

function MarkSketch({ o }: { o: MarkObject }) {
  const quads = quadsOf(o);
  if (o.style === "highlight") {
    return (
      <g fill={o.color} fillOpacity={SKETCH_HIGHLIGHT_ALPHA}>
        {quads.map((q, i) => <polygon key={i} points={polyPoints([q.UL, q.UR, q.LR, q.LL])} />)}
      </g>
    );
  }
  const k = BAR_AT[o.style];
  return (
    <g fill={o.color}>
      {quads.map((q, i) => {
        const bar = barOf(q, k);
        return bar === null ? null : <polygon key={i} points={polyPoints(bar)} />;
      })}
    </g>
  );
}

const NOTE_LINES = [[4, 14, 16, 14], [4, 10, 16, 10], [4, 6, 12, 6]] as const;

/** 메모 아이콘 그림: noteAppearanceOps 와 같은 그림(20×20, 왼쪽 아래 원점·y 위로 — 바깥이 아이콘 자리로 옮긴다) */
export function NoteIconShape({ color }: { color: Color }) {
  return (
    <g>
      <rect x={0.5} y={0.5} width={19} height={19} fill={color} stroke="#000000" strokeWidth={0.75} />
      {NOTE_LINES.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#000000" strokeWidth={0.75} />)}
    </g>
  );
}

/** 개체 하나의 SVG 모양. 이미지·텍스트는 null(다른 길) */
function SketchShapeImpl({ obj }: { obj: PageObject }) {
  switch (obj.kind) {
    case "shape":
      return <ShapeSketch o={obj} />;
    case "line":
      return <LineSketch o={obj} />;
    case "ink":
      return <InkSketch o={obj} />;
    case "mark":
      return <MarkSketch o={obj} />;
    default: // 이미지·텍스트는 다른 길, 메모는 NoteIcons

      return null;
  }
}

export const SketchShape = memo(SketchShapeImpl);

/** 곱하기 섞기로 그리는 개체(형광펜) — 덧그리기 층이 따로 섞는 SVG 에 담는다 */
export function blendsMultiply(o: PageObject): boolean {
  return o.kind === "mark" && o.style === "highlight";
}
