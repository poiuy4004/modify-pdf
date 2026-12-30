// 지운 내용이 결과 파일에 남았는지 찾는다: ① 날바이트 ② 파일의 모든 `stream … endstream` 을 Flate 로 풀어 본 것(객체 스트림 포함 —
// pdf-lib 를 거치지 않는다) ③ pdf-lib 로 다시 읽어 모든 스트림을 decodePDFRawStream 으로 푼 것.
import { inflateSync } from "node:zlib";
import { PDFRawStream, decodePDFRawStream } from "./pdflib.mjs";

const latin1 = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1");

/** 파일 안의 Flate 스트림을 풀어 본 글들(풀리지 않는 것은 건너뜀) */
export function inflateAll(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const s = buf.toString("latin1");
  const out = [];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const st = m.index + m[0].length;
    const en = s.indexOf("endstream", st);
    if (en < 0) continue;
    try { out.push(inflateSync(buf.subarray(st, en), { finishFlush: 2 }).toString("latin1")); } catch { /* 압축 아님 */ }
  }
  return out;
}

/** pdf-lib 로 읽은 문서의 모든 스트림을 푼 글들 */
export function decodedStreams(doc) {
  const out = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFRawStream) {
      try { out.push(latin1(decodePDFRawStream(o).decode())); } catch { out.push(latin1(o.contents)); }
    }
  }
  return out;
}

/**
 * needles: [{ label, text?: string, bytes?: Uint8Array }]
 * 결과: { [label]: { raw, inflated, decoded } } (각각 찾았으면 true)
 */
export function findResidue(fileBytes, doc, needles) {
  const raw = Buffer.from(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  const inflated = inflateAll(fileBytes);
  const decoded = doc ? decodedStreams(doc) : [];
  const out = {};
  for (const n of needles) {
    const s = n.text ?? latin1(n.bytes);
    out[n.label] = { raw: raw.indexOf(Buffer.from(s, "latin1")) >= 0, inflated: inflated.some((t) => t.includes(s)), decoded: decoded.some((t) => t.includes(s)) };
  }
  return out;
}

export const anyFound = (r) => Object.values(r).some((v) => v.raw || v.inflated || v.decoded);
