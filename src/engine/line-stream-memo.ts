// 찍힌 글자 집합(과제 6 수정 1)이 문서 전체를 훑는 동안 쓰는 스트림 풀기: 같은 스트림(같은 객체)은 문서 안에서 한 번만 풀고 결과를 기억하며
// (실패도 — 공유된 풀기 폭탄이 쪽마다 다시 풀리지 않게), 실제로 푼 바이트를 성공·실패와 무관하게 센다(문서 작업량에 청구).
// 풀기 규칙은 decodeContentStream 과 같다(상한 PRUNE_STREAM_BYTE_LIMIT, 넘거나 풀지 못하면 던진다). 다만 DecodeOptions 를 넘겨
// 설치본 풀개가 상한을 넘어 버퍼를 늘리려는 순간 멈추게 한다(scan-decode.ts — 같은 결과 "읽지 못함"을 더 적은 일로).
import type { PDFStream } from "@cantoo/pdf-lib";
import { decodeCapped } from "./scan-decode.ts";
import { PRUNE_STREAM_BYTE_LIMIT } from "./build-walk-budget.ts";
import { GLYPH_SET_DECODE_CACHE_BYTES } from "./line-limits.ts";

export interface StreamMemo {
  /**
   * 스트림 하나를 푼다(앞서 풀었으면 기억한 것). 넘거나 풀지 못하면(앞서 못 풀었어도) 던진다.
   * 돌려준 배열은 기억과 같은 것이라 부르는 쪽은 고치지 않는다(과제 6 재검토 Minor 2 — 고치면 다음 호출이 고친 바이트를 받는다)
   */
  decode(s: PDFStream): Uint8Array;
  /** 지금까지 실제로 푼 바이트(필터 겹마다, 실패한 풀기 포함 — 기억에서 꺼낸 것은 세지 않는다) */
  readonly decoded: number;
}

/** 풀린 결과는 cacheBytes 안에서만 기억한다(넘으면 다음에 다시 풀고 다시 센다). 실패는 늘 기억한다 */
export function createStreamMemo(cacheBytes = GLYPH_SET_DECODE_CACHE_BYTES): StreamMemo {
  const seen = new Map<PDFStream, Uint8Array | null>();
  let decoded = 0, kept = 0;
  return {
    get decoded() { return decoded; },
    decode(s) {
      const hit = seen.get(s);
      if (hit === null) throw new RangeError("앞서 풀지 못한 스트림");
      if (hit !== undefined) return hit;
      let bytes: Uint8Array;
      try {
        bytes = decodeCapped(s, PRUNE_STREAM_BYTE_LIMIT, undefined, PRUNE_STREAM_BYTE_LIMIT, { onDecoded: (n) => (decoded += n) });
        if (bytes.length > PRUNE_STREAM_BYTE_LIMIT) throw new RangeError("내용 스트림이 너무 큼");
      } catch (e) {
        seen.set(s, null);
        throw e;
      }
      if (kept + bytes.length <= cacheBytes) {
        seen.set(s, bytes);
        kept += bytes.length;
      }
      return bytes;
    },
  };
}
