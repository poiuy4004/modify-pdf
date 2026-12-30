// 위젯 굳히기(build-flatten.ts)의 계산: 모양 스트림을 /Rect 에 놓는 행렬(ISO 32000-1 12.5.5)과, 기존 쪽 내용의 그래픽 상태 균형.
import { PDFArray, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";

type Box = [number, number, number, number];
export type Matrix = [number, number, number, number, number, number];

/** 숫자 배열(간접이면 따라감). 길이가 다르거나 숫자가 아니면 undefined */
export function numbers(ctx: PDFContext, v: PDFObject | undefined, length: number): number[] | undefined {
  const arr = ctx.lookup(v);
  if (!(arr instanceof PDFArray) || arr.size() !== length) return undefined;
  const out = arr.asArray().map((x) => ctx.lookup(x)).map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN));
  return out.every(Number.isFinite) ? out : undefined;
}

const normalize = (b: number[]): Box => [Math.min(b[0] as number, b[2] as number), Math.min(b[1] as number, b[3] as number), Math.max(b[0] as number, b[2] as number), Math.max(b[1] as number, b[3] as number)];

/**
 * 12.5.5 알고리즘: 모양의 /BBox 를 /Matrix 로 변환한 경계 상자를 /Rect 에 맞추는 행렬 A. 그릴 때 `q A cm /Fm Do Q`
 * (Do 가 모양의 /Matrix 를 스스로 적용한다). /Rect 는 정규화한다. 넓이·높이가 0 이거나 계산할 수 없으면 undefined.
 */
export function placement(rect: number[], bbox: number[], matrix: Matrix = [1, 0, 0, 1, 0, 0]): Matrix | undefined {
  const [rx1, ry1, rx2, ry2] = normalize(rect);
  const [bx1, by1, bx2, by2] = normalize(bbox);
  const [a, b, c, d, e, f] = matrix;
  const pts = [[bx1, by1], [bx2, by1], [bx1, by2], [bx2, by2]].map(([x, y]) => [a * (x as number) + c * (y as number) + e, b * (x as number) + d * (y as number) + f] as const);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = maxX - minX, h = maxY - minY;
  if (!(w > 0 && h > 0 && rx2 - rx1 > 0 && ry2 - ry1 > 0)) return undefined;
  const sx = (rx2 - rx1) / w, sy = (ry2 - ry1) / h;
  const out: Matrix = [sx, 0, 0, sy, rx1 - minX * sx, ry1 - minY * sy];
  return out.every(Number.isFinite) ? out : undefined;
}

/**
 * 내용 스트림에 적을 숫자: 전체 정밀도(다시 읽으면 같은 수 — 엔진 재검토 r4 Minor 7, 소수 6자리 반올림은 PDF.js 화소를 ±1 바꿨다),
 * 지수 표기 없이(내용 스트림 문법에 없다). 아주 작은 수는 지수만큼 소수 자리를 늘려 적는다(toFixed 한도 100자리)
 */
export function num(x: number): string {
  if (x === 0 || !Number.isFinite(x)) return "0"; // -0 도 "0"(placement 가 유한한 수만 준다)
  const s = x.toString();
  const e = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (e === null) return s;
  if (Math.abs(x) >= 1) return BigInt(x).toString(); // 1e21 이상 — 정수다
  const digits = Math.min(100, -Number(e[4]) + (e[3]?.length ?? 0));
  const fixed = x.toFixed(digits).replace(/\.?0+$/, "");
  return fixed === "-0" || fixed === "" ? "0" : fixed;
}

// 기존 쪽 내용의 균형 세기는 content-balance.ts 로 옮겼다(열린 표시 내용·호환 구역까지 센다 — 3단계 과제 5 수정 1회차).
// 사전 실험 스크립트(spike/exp3)가 이 경로에서 가져오므로 다시 내보낸다.
export { contentBalance, withoutExcessQ } from "./content-balance.ts";
export type { Balance } from "./content-balance.ts";
