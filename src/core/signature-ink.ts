// 서명 그리기 칸의 획(3단계 과제 17): 칸 CSS px(왼위 원점, y 아래)로 모은 점을 그린 서명 틀(비율 좌표·가로/세로)로 바꾼다.
//  - 줄이기·상자는 그리기 도구와 엔진이 쓰는 같은 함수(ink.ts inkFromStrokes — 허용 오차 0.25, 최소 크기 4)로 한다. 칸 px 은 대략 pt 와 같은
//    크기라 그대로 쓴다. 상자는 획의 경계 상자다(칸의 빈 여백은 잘려 나간다). y 를 뒤집어 쪽 공간과 같은 왼아래 원점으로.
//  - 누르고 바로 뗀 점 하나도 서명이다(과제 13 그리기의 "둥근 점 하나" 규칙과 같다) — 최소 크기 정사각 상자, 비율 1.
//  - 점 수는 서명 전체(획 모두)를 개체 하나로 넣으므로 과제 13 의 한 획 상한 INK_MAX_POINTS 를 서명 전체에 건다.
import { inkFromStrokes } from "./ink.ts";
import { INK_MAX_POINTS } from "./shape-draw.ts";

export interface PadSize {
  readonly width: number;
  readonly height: number;
}

const clamp = (v: number, hi: number): number => (Number.isFinite(v) ? Math.min(hi, Math.max(0, v)) : 0);

/** 칸 안으로 죈 점(포인터를 붙잡아 칸 밖으로 나가도 획은 가장자리를 따라 이어진다) */
export function padPoint(x: number, y: number, pad: PadSize): { x: number; y: number } {
  return { x: clamp(x, pad.width), y: clamp(y, pad.height) };
}

/** 획들의 점 수 */
export function strokePointCount(strokes: readonly (readonly number[])[]): number {
  let n = 0;
  for (const s of strokes) n += s.length / 2;
  return n;
}

/** 더 받을 수 있는 점 수(0 이면 더 받지 않는다) */
export function pointRoom(strokes: readonly (readonly number[])[]): number {
  return Math.max(0, INK_MAX_POINTS - strokePointCount(strokes));
}

/** 칸 px 획 → 비율 좌표 획과 가로/세로. 점이 하나도 없으면 null */
export function inkSignature(strokes: readonly (readonly number[])[], pad: PadSize): { strokes: number[][]; aspect: number } | null {
  const flipped = strokes.filter((s) => s.length >= 2).map((s) => s.map((v, i) => (i % 2 === 0 ? v : pad.height - v)));
  if (flipped.length === 0) return null;
  const { frame, strokes: ratio } = inkFromStrokes(flipped, 0);
  return { strokes: ratio, aspect: frame.w / frame.h };
}
