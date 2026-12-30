// 스트림이 "풀리는가" 만 볼 때 쓰는, 상한이 있는 풀기.
// decode() 는 끝까지 풀어 압축 폭탄(작은 스트림이 GB 단위로 풀리는 입력)에서 메모리를 다 쓴다.
// 설치본 @cantoo/pdf-lib 2.11.1 core/streams/DecodeStream.js 의 getBytes(length) 는 버퍼가 length 에 닿을 때까지만
// 블록을 읽는다(readBlock 반복을 bufferLength < pos + length 동안만 한다).
import { decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFRawStream } from "@cantoo/pdf-lib";

/** 첫 쪽 내용 스트림 검사에서 읽는 최대 바이트 수 */
export const DECODE_PROBE_LIMIT = 64 * 1024;

/** 스트림을 풀어 앞쪽 최대 limit 바이트만 돌려준다. 풀 수 없으면 예외 */
export function decodePrefix(stream: PDFRawStream, limit: number = DECODE_PROBE_LIMIT): Uint8Array | Uint8ClampedArray {
  return decodePDFRawStream(stream).getBytes(limit);
}
