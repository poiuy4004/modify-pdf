// 검증 스크립트 여럿이 함께 쓰는 작은 도우미(GC5 — 두 파일 이상에서 쓰는 같은 함수는 한 곳에): 사각형 넓히기·점들의 경계 상자·오류 문구.
// 사각형은 [x0, y0, x1, y1], 점은 { x, y }.

/** 사각형을 네 변으로 d 만큼 넓힌다(음수면 좁힌다) */
export const grow = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];

/** 점들의 축 정렬 경계 상자 */
export const bboxOf = (pts) => [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];

/** 던져진 값의 문구 */
export const message = (e) => (e instanceof Error ? e.message : String(e));
