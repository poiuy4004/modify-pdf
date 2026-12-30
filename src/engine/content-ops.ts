// 개체 써넣기의 내용 스트림 조각(3단계 계획 과제 5). 숫자는 1e-4 로 반올림해 지수 표기 없이 적는다(같은 입력 → 같은 바이트).
import type { Matrix } from "../core/coords.ts";
import type { PathSeg } from "../core/ink.ts";
import type { Color } from "../core/objects.ts";
import { num } from "./build-flatten-geom.ts";
import { EngineError } from "./errors.ts";

/** 유한하지 않은 수는 파일에 적지 않는다(num 은 조용히 "0" 으로 적는다 — 값 검사를 지나친 값의 이중 안전) */
function finite(x: number): number {
  if (!Number.isFinite(x)) throw new EngineError("object-unwritable", `유한하지 않은 수: ${x}`);
  return x;
}

/** 1e-4 로 반올림한 뒤 num(지수 표기 없음, -0 은 "0"). 유한하지 않으면 EngineError("object-unwritable") */
export function fmt(x: number): string {
  return num(Math.round(finite(x) * 1e4) / 1e4);
}

/** 반올림하지 않고 전체 정밀도로(원본에서 온 값 — 쪽의 보이는 영역 원점). 유한하지 않으면 EngineError("object-unwritable") */
export function exact(x: number): string {
  return num(finite(x));
}

/** 불투명도·색처럼 적는 값과 같게 맞춘 수(1e-4 반올림) — 같은 값을 하나로 묶는 열쇠에 쓴다 */
export function round4(x: number): number {
  return Math.round(finite(x) * 1e4) / 1e4;
}

/** "#rrggbb" → 0~1 세 값 */
export function rgbOf(c: Color): [number, number, number] {
  const v = (i: number): number => parseInt(c.slice(i, i + 2), 16) / 255;
  return [v(1), v(3), v(5)];
}

/** "r g b RG"(선) / "r g b rg"(채움) */
export function colorOps(c: Color, stroke: boolean): string {
  return `${rgbOf(c).map(fmt).join(" ")} ${stroke ? "RG" : "rg"}`;
}

/** "a b c d e f cm" */
export function matrixOp(m: Matrix): string {
  return `${m.map(fmt).join(" ")} cm`;
}

/** 점 → "x y" */
export const pt = (p: { x: number; y: number }): string => `${fmt(p.x)} ${fmt(p.y)}`;

/** 경로 조각 → m·l·c 연산(공백으로 이음) */
export function pathOps(segs: readonly PathSeg[]): string {
  return segs
    .map((s) => (s.op === "M" ? `${pt(s.p)} m` : s.op === "L" ? `${pt(s.p)} l` : `${pt(s.c1)} ${pt(s.c2)} ${pt(s.p)} c`))
    .join(" ");
}

const KAPPA = 0.5522847498;

/** 가운데가 원점인 w×h 타원: 오른쪽 끝에서 시작해 반시계로 베지어 4개, 닫기(h) */
export function ellipseOps(w: number, h: number): string {
  const rx = w / 2, ry = h / 2, kx = rx * KAPPA, ky = ry * KAPPA;
  const P = (x: number, y: number) => ({ x, y });
  return pathOps([
    { op: "M", p: P(rx, 0) },
    { op: "C", c1: P(rx, ky), c2: P(kx, ry), p: P(0, ry) },
    { op: "C", c1: P(-kx, ry), c2: P(-rx, ky), p: P(-rx, 0) },
    { op: "C", c1: P(-rx, -ky), c2: P(-kx, -ry), p: P(0, -ry) },
    { op: "C", c1: P(kx, -ry), c2: P(rx, -ky), p: P(rx, 0) },
  ]) + " h";
}
