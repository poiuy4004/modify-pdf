// 바이트 하나 = 글자 하나(U+0000~U+00FF)로 바꾸는 공용 도우미. TextDecoder("latin1") 는 windows-1252 로 바꾸므로 쓰지 않는다.
// 펼침 인자 한도(긴 배열에서 RangeError)에 걸리지 않게 8192 개씩 끊어 잇는다. build-pdfa.ts·redact-show.ts 가 함께 쓴다.

const CHUNK = 8192;

/** 바이트 하나 = 글자 하나 */
export function byteChars(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return s;
}
