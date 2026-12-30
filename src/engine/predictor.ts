// FlateDecode·LZWDecode 의 /DecodeParms /Predictor 되돌리기(ISO 32000-1 7.4.4.4). 교차 참조 스트림은 거의 늘 PNG 예측(12)을 쓰는데
// 설치본 pdf-lib 2.11.1 의 decodePDFRawStream 은 예측을 되돌리지 않는다(src/core/streams/decode.ts 에 Predictor 처리가 없다).
// PDF.js 의 PredictorStream 과 같은 규칙: 1 은 그대로, 2 는 TIFF(8비트 성분만), 10~15 는 줄마다 앞 바이트로 PNG 필터 종류.
import { PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";

export class PredictorError extends Error {}

const num = (dict: PDFDict, key: string, fallback: number): number => {
  const v = dict.get(PDFName.of(key));
  if (v === undefined) return fallback;
  if (!(v instanceof PDFNumber) || !Number.isInteger(v.asNumber()) || v.asNumber() < 0) throw new PredictorError(`${key} 가 틀림`);
  return v.asNumber();
};

function png(data: Uint8Array, rowBytes: number, pixBytes: number): Uint8Array {
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  let prev = new Uint8Array(rowBytes);
  for (let r = 0; r < rows; r++) {
    const kind = data[r * (rowBytes + 1)];
    const src = data.subarray(r * (rowBytes + 1) + 1, (r + 1) * (rowBytes + 1));
    const row = out.subarray(r * rowBytes, (r + 1) * rowBytes);
    for (let i = 0; i < rowBytes; i++) {
      const raw = src[i] ?? 0;
      const left = i >= pixBytes ? (row[i - pixBytes] ?? 0) : 0;
      const up = prev[i] ?? 0;
      const upLeft = i >= pixBytes ? (prev[i - pixBytes] ?? 0) : 0;
      let v: number;
      if (kind === 0) v = raw;
      else if (kind === 1) v = raw + left;
      else if (kind === 2) v = raw + up;
      else if (kind === 3) v = raw + ((left + up) >> 1);
      else if (kind === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      } else throw new PredictorError(`PNG 필터 종류가 틀림: ${kind}`);
      row[i] = v & 0xff;
    }
    prev = row;
  }
  return out;
}

function tiff(data: Uint8Array, rowBytes: number, colors: number): Uint8Array {
  const out = data.slice(0, Math.floor(data.length / rowBytes) * rowBytes);
  for (let r = 0; r < out.length; r += rowBytes) {
    for (let i = colors; i < rowBytes; i++) out[r + i] = ((out[r + i] ?? 0) + (out[r + i - colors] ?? 0)) & 0xff;
  }
  return out;
}

/** 풀린 바이트에 예측을 되돌린다. 예측이 없으면 그대로. 받아들이지 못하는 값이면 PredictorError */
export function undoPredictor(data: Uint8Array, params: PDFObject | undefined): Uint8Array {
  if (!(params instanceof PDFDict)) return data;
  const predictor = num(params, "Predictor", 1);
  if (predictor === 1) return data;
  const colors = num(params, "Colors", 1);
  const bits = num(params, "BitsPerComponent", 8);
  const columns = num(params, "Columns", 1);
  if (colors < 1 || bits < 1 || columns < 1) throw new PredictorError("예측 매개변수가 틀림");
  const rowBytes = Math.ceil((colors * bits * columns) / 8);
  if (predictor === 2) {
    if (bits !== 8) throw new PredictorError("8비트가 아닌 TIFF 예측");
    return tiff(data, rowBytes, colors);
  }
  if (predictor >= 10 && predictor <= 15) return png(data, rowBytes, Math.ceil((colors * bits) / 8));
  throw new PredictorError(`예측 종류가 틀림: ${predictor}`);
}
