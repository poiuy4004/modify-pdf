// 시험 전용: 풀기 상한 시험의 입력(압축 블록 하나가 아주 크게 풀리는 Flate)과, 설치본 풀개가 실제로 잡은 버퍼를 세는 감시.
// 폰트 읽기(line-font-decode-budget.test.ts)와 2·3단계 내용 스트림 풀기(scan-decode-guard.test.ts)가 함께 쓴다.
// 설치본 pdf-lib 2.11.1 es/core/streams/DecodeStream.js — 풀어낸 바이트는 모두 ensureBuffer 로 늘린 버퍼에 쓰이고, 버퍼는 요청의 2의
// 거듭제곱으로 자란다. FlateStream 은 압축 블록 하나를 readBlock 한 번에 끝까지 푼다.
import { deflateSync } from "node:zlib";
import { PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";

/** 고정 허프만 블록 하나: 'A' 한 번 뒤 (길이 258, 거리 1) 을 n 번 — 블록 하나가 258n + 1 바이트로 풀린다(zlib 머리 0x78 0x01) */
export function oneBlockBomb(n: number): Uint8Array {
  const out: number[] = [0x78, 0x01];
  let acc = 0;
  let bits = 0;
  const put = (v: number, len: number): void => {
    acc |= v << bits;
    bits += len;
    while (bits >= 8) { out.push(acc & 255); acc >>>= 8; bits -= 8; }
  };
  const huff = (code: number, len: number): void => { let r = 0; for (let i = 0; i < len; i++) r |= ((code >> (len - 1 - i)) & 1) << i; put(r, len); };
  put(1, 1); // 마지막 블록
  put(1, 2); // 고정 허프만
  huff(0x30 + 0x41, 8); // 'A'
  for (let i = 0; i < n; i++) { huff(0b11000101, 8); huff(0, 5); } // 길이 258(부호 285), 거리 1(부호 0)
  huff(0, 7); // 블록 끝(256)
  if (bits > 0) put(0, 8 - bits);
  return Uint8Array.from(out);
}

export interface Decoded {
  /** 버퍼를 한 번이라도 늘린 풀개 수 */
  readonly decoders: number;
  /** 풀개마다 마지막으로 잡은 버퍼 크기의 합 */
  readonly held: number;
}

/** 풀개가 결과 버퍼를 늘릴 때마다 그 풀개의 버퍼 크기를 적는다. 돌려준 함수를 부르면 원래대로 돌려놓고 풀개 수·버퍼 합을 준다 */
export function watchDecoders(ctx: PDFContext): () => Decoded {
  const probe = decodePDFRawStream(PDFRawStream.of(ctx.obj({ Filter: "FlateDecode" }), deflateSync(Uint8Array.of(1))));
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(probe)) as { ensureBuffer(n: number): Uint8Array };
  const original = proto.ensureBuffer;
  const held = new Map<object, number>();
  proto.ensureBuffer = function (this: object, n: number): Uint8Array {
    const b = original.call(this, n);
    held.set(this, b.length);
    return b;
  };
  return () => {
    proto.ensureBuffer = original;
    return { decoders: held.size, held: [...held.values()].reduce((a, b) => a + b, 0) };
  };
}
