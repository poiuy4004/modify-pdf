// 예측 되돌리기: 교차 참조 스트림에 흔한 PNG 예측(줄마다 필터 종류)과 TIFF 예측.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFContext } from "@cantoo/pdf-lib";
import { PredictorError, undoPredictor } from "./predictor.ts";

const ctx = PDFContext.create();
const parms = (o: Record<string, number>) => ctx.obj(o);

/** PNG 필터로 원래 줄들을 예측한 바이트(시험 기준을 따로 계산한다) */
function encodePng(rows: number[][], kinds: number[], pix: number): Uint8Array {
  const out: number[] = [];
  let prev = rows[0]!.map(() => 0);
  rows.forEach((row, r) => {
    const kind = kinds[r]!;
    out.push(kind);
    row.forEach((x, i) => {
      const left = i >= pix ? row[i - pix]! : 0;
      const up = prev[i]!;
      const ul = i >= pix ? prev[i - pix]! : 0;
      const p = left + up - ul;
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - ul) ? left : Math.abs(p - up) <= Math.abs(p - ul) ? up : ul;
      const pred = [0, left, up, (left + up) >> 1, paeth][kind]!;
      out.push((x - pred) & 0xff);
    });
    prev = row;
  });
  return Uint8Array.from(out);
}

test("PNG 예측(12): 다섯 필터 종류가 섞인 줄을 원래 바이트로 되돌린다", () => {
  const rows = [
    [1, 0, 0, 16, 0, 0, 0],
    [1, 0, 0, 200, 0, 1, 7],
    [2, 0, 3, 4, 255, 255, 9],
    [1, 1, 2, 3, 4, 5, 6],
    [0, 250, 3, 0, 0, 0, 1],
  ];
  const data = encodePng(rows, [0, 1, 2, 3, 4], 1);
  const out = undoPredictor(data, parms({ Predictor: 12, Columns: 7 }));
  assert.deepEqual([...out], rows.flat());
});

test("예측이 없거나 1 이면 그대로, TIFF(2)는 왼쪽 성분을 더한다", () => {
  const data = Uint8Array.from([1, 2, 3, 4]);
  assert.equal(undoPredictor(data, undefined), data);
  assert.equal(undoPredictor(data, parms({ Predictor: 1 })), data);
  assert.deepEqual([...undoPredictor(Uint8Array.from([1, 1, 1, 5, 1, 1]), parms({ Predictor: 2, Columns: 3 }))], [1, 2, 3, 5, 6, 7]);
});

test("받아들이지 못하는 값은 PredictorError(풀지 않는 쪽)", () => {
  assert.throws(() => undoPredictor(Uint8Array.from([7, 0]), parms({ Predictor: 12, Columns: 1 })), PredictorError);
  assert.throws(() => undoPredictor(Uint8Array.from([0]), parms({ Predictor: 99 })), PredictorError);
  assert.throws(() => undoPredictor(Uint8Array.from([0]), parms({ Predictor: 2, BitsPerComponent: 4 })), PredictorError);
});
