// 글자 목록 해석의 명령 하나(Cmd)와 피연산자 읽기(numbers). line-glyph-ops.ts(글자 상태)와 line-paint.ts(획 상태)가 함께 쓴다 —
// line-glyph-ops.ts 가 line-paint.ts 를 부르므로 둘 사이의 고리 import 를 피하려고 따로 둔다(4단계 B 과제 2). line-glyph-ops.ts 가 다시 내보낸다.
import type { ContentOperand } from "./content-tokens.ts";

/** 연산자 하나(붙어 적힌 낱말을 가른 뒤): 피연산자는 첫 조각만 갖는다 */
export interface Cmd {
  readonly op: string;
  readonly operands: readonly ContentOperand[];
  readonly at: readonly (readonly [number, number])[];
  readonly start: number;
  readonly end: number;
}

/** 장치 색 연산자의 성분 수(PDF.js EvaluatorPreprocessor.opMap 의 numArgs — 가변 인자 아님) */
export const DEVICE_COLOR_ARGS: ReadonlyMap<string, number> = new Map([["g", 1], ["G", 1], ["rg", 3], ["RG", 3], ["k", 4], ["K", 4]]);

/**
 * 장치 색 연산자(g·rg·k·G·RG·K)가 실제로 쓰는 피연산자의 자리. 설치본 PDF.js(pdf.worker.mjs)와 같게 — EvaluatorPreprocessor.read 는 가변 인자가
 * 아닌 연산자의 인자가 모자라면 건너뛰고("Skipping command"), 남으면 앞의 것을 빼고 마지막 numArgs 개만 넘긴다. 그 뒤 isNumberArray 가 아니면
 * `continue` 해 공간도 색도 바꾸지 않는다(4단계 B 과제 2 수정 1·과제 3 — 재검토 m2). 쓰지 않으면 null.
 * 한계: PDF.js 는 남은 인자를 뒤의 모자란 명령이 빌려 쓴다(nonProcessedArgs) — 그 빌림은 따라가지 않고 모자라면 건너뛴 것으로 본다
 */
export function deviceColorAt(c: Cmd): readonly (readonly [number, number])[] | null {
  const n = DEVICE_COLOR_ARGS.get(c.op);
  if (n === undefined || c.operands.length < n) return null;
  const used = c.operands.slice(c.operands.length - n);
  if (!used.every((o) => o.kind === "number" && Number.isFinite(o.value))) return null;
  return c.at.slice(c.at.length - n);
}

/** 피연산자가 정확히 n 개의 유한한 수면 그 값들, 아니면 null(그림 목록 image-draw-clip.ts·image-draws.ts 도 피연산자만 넘겨 쓴다) */
export function numbers(c: Pick<Cmd, "operands">, n: number): number[] | null {
  if (c.operands.length !== n) return null;
  const out: number[] = [];
  for (const o of c.operands) {
    if (o.kind !== "number" || !Number.isFinite(o.value)) return null;
    out.push(o.value);
  }
  return out;
}
