// 개체 종류별 내용 스트림 덩어리(3단계 계획 과제 5, 스펙 5.2). 모두 q … Q 로 닫힌 한 덩어리이고 좌표는 쪽 공간 그대로다
// (쪽 공간 → PDF 사용자 공간 옮김은 바깥 draw-objects.ts 가 한 번). 기하·곡선·화살촉은 화면과 같은 core 함수를 쓴다.
// gs: 불투명도 그래픽 상태의 자원 이름(불투명도 1 이면 null) — 덩어리 안 맨 앞에 "/이름 gs".
import { arrowHead } from "../core/arrow.ts";
import { inkStrokesInPage, smoothPath } from "../core/ink.ts";
import { frameMatrix } from "../core/object-geometry.ts";
import type { ImageObject, InkObject, LineObject, ShapeObject } from "../core/objects.ts";
import { colorOps, ellipseOps, fmt, matrixOp, pathOps, pt } from "./content-ops.ts";

/** q [/gs gs] 본문 Q */
function chunk(gs: string | null, parts: readonly string[]): string {
  return ["q", ...(gs === null ? [] : [`/${gs} gs`]), ...parts, "Q"].join(" ");
}

/** 사각형·타원: 상자 틀(frameMatrix) 안에서 가운데 원점으로 그린다. 선·채움이 모두 없으면 빈 덩어리("") */
export function shapeOps(o: ShapeObject, gs: string | null): string {
  if (o.stroke === null && o.fill === null) return "";
  const { w, h } = o.frame;
  const path = o.shape === "rect" ? `${fmt(-w / 2)} ${fmt(-h / 2)} ${fmt(w)} ${fmt(h)} re` : ellipseOps(w, h);
  const paint = o.stroke !== null && o.fill !== null ? "B" : o.stroke !== null ? "S" : "f";
  return chunk(gs, [
    matrixOp(frameMatrix(o.frame)),
    ...(o.stroke === null ? [] : [colorOps(o.stroke, true), `${fmt(o.strokeWidth)} w`]),
    ...(o.fill === null ? [] : [colorOps(o.fill, false)]),
    path,
    paint,
  ]);
}

/** 선: 둥근 끝(1 J). 화살표: 각진 끝(0 J)으로 from → base 를 긋고 촉 삼각형을 선 색으로 채운다(촉이 없으면 선만) */
export function lineOps(o: LineObject, gs: string | null): string {
  const head = o.arrow ? arrowHead(o.from, o.to, o.strokeWidth) : null;
  const pen = [colorOps(o.stroke, true), `${fmt(o.strokeWidth)} w`];
  if (head === null) return chunk(gs, [...pen, "1 J", `${pt(o.from)} m`, `${pt(o.to)} l`, "S"]);
  return chunk(gs, [
    ...pen,
    colorOps(o.stroke, false),
    "0 J",
    `${pt(o.from)} m`,
    `${pt(head.base)} l`,
    "S",
    `${pt(head.tip)} m`,
    `${pt(head.left)} l`,
    `${pt(head.right)} l`,
    "h f",
  ]);
}

/** 그리기: 획들을 한 경로의 하위 경로로 모아 한 번 긋는다(둥근 끝·둥근 이음 — 점 하나인 획은 M + L 로 둥근 점) */
export function inkOps(o: InkObject, gs: string | null): string {
  const paths = inkStrokesInPage(o).map((s) => pathOps(smoothPath(s)));
  return chunk(gs, [colorOps(o.color, true), `${fmt(o.width)} w`, "1 J", "1 j", ...paths, "S"]);
}

/** 이미지: 상자 틀 안에서 단위 정사각형 그림을 w×h 로 늘려 가운데에 놓는다 */
export function imageOps(o: ImageObject, xobject: string, gs: string | null): string {
  const { w, h } = o.frame;
  return chunk(gs, [matrixOp(frameMatrix(o.frame)), `${fmt(w)} 0 0 ${fmt(h)} ${fmt(-w / 2)} ${fmt(-h / 2)} cm`, `/${xobject} Do`]);
}
