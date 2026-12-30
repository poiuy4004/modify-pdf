// 새 글자의 표시선(4단계 C 과제 12 — 계획 D13): 이중선(가져온 글자)·점-파선(같은 이름 글꼴)·물결(대체 글꼴)을 SVG 로 그린다. CSS 테두리로는
// 2px 안의 이중선이 보이지 않고 물결을 낼 수 없다. 자리·두께는 markStrokes, 경로는 markPaths(line-marks.ts — 순수 함수).
// 색은 강조색 하나(--accent 를 currentColor 로 — CSS .line-mark-svg). 장식이라 aria-hidden(뜻은 고친 줄 단추 이름이 전한다), 움직이지 않는다.
// 세로선(돌린 쪽)은 가로 경로를 가로·세로 맞바꿈(matrix(0 1 1 0 0 0))으로 그린다 — 세 모양 모두 두께 축으로 대칭이라 바깥·안쪽이 같다.
// 자리는 화소에 맞춘다(svgRect — 수정 1 m2). 곧은 선은 shape-rendering crispEdges, 물결은 매끄럽게.
import { markPaths, svgRect, type MarkStroke } from "./line-marks.ts";

export function LineMarkSvg({ stroke }: { readonly stroke: MarkStroke }) {
  const vertical = stroke.axis === "v";
  const box = svgRect(stroke);
  const paths = markPaths(stroke.style, vertical ? box.height : box.width);
  return (
    <svg className="line-mark-svg" data-mark={stroke.style} aria-hidden="true" focusable="false" width={box.width} height={box.height}
      style={{ left: box.left, top: box.top }}>
      <g transform={vertical ? "matrix(0 1 1 0 0 0)" : undefined} fill="none" stroke="currentColor">
        {paths.map((p, i) => <path key={i} d={p.d} strokeWidth={p.width} strokeDasharray={p.dash} shapeRendering={p.crisp ? "crispEdges" : undefined} />)}
      </g>
    </svg>
  );
}
