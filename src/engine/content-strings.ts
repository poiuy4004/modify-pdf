// 내용 스트림의 문자열 피연산자(리터럴 `( … )`·16진 `< … >`, 또는 그것을 담은 TJ 배열 `[ … ]`)를 바이트로 푼다(ISO 32000-1 7.3.4).
// content-tokens.ts 가 spans 로 넘긴 자리 [start, end) 만 읽는다. 배열 안의 숫자(글자 사이 띄기)는 건너뛰고, 그 밖의 것이 나오면
// 읽지 못한 것으로 null 을 준다(부르는 쪽이 보수적으로 처리한다).

import { STRING_ESCAPES as ESCAPES, isWhite } from "./content-lexer.ts";

/** `(` 다음부터 짝이 맞는 `)` 까지 풀어 out 에 넣는다. 닫는 괄호 다음 자리, 닫히지 않으면 -1 */
function literal(b: Uint8Array, i: number, end: number, out: number[]): number {
  let depth = 1;
  while (i < end) {
    const c = b[i++] as number;
    if (c === 0x29 && --depth === 0) return i;
    if (c === 0x28) depth++;
    if (c === 0x0d) {
      if (b[i] === 0x0a) i++; // 따옴표 안의 줄 끝은 \n 하나
      out.push(0x0a);
    } else if (c !== 0x5c) out.push(c);
    else if (i < end) i = escape(b, i, end, out);
  }
  return -1;
}

/** 역슬래시 다음: \n \r \t \b \f \( \) \\ · 8진수 1~3자리 · 줄 이음(줄 끝을 버림) · 그 밖은 글자 그대로 */
function escape(b: Uint8Array, i: number, end: number, out: number[]): number {
  const c = b[i] as number;
  if (c >= 0x30 && c <= 0x37) {
    let v = 0;
    let k = 0;
    for (; k < 3 && i + k < end && (b[i + k] as number) >= 0x30 && (b[i + k] as number) <= 0x37; k++) v = v * 8 + ((b[i + k] as number) - 0x30);
    out.push(v & 0xff);
    return i + k;
  }
  if (c === 0x0d) return b[i + 1] === 0x0a ? i + 2 : i + 1;
  if (c === 0x0a) return i + 1;
  out.push(ESCAPES[c] ?? c);
  return i + 1;
}

/** `<` 다음부터 `>` 까지 16진수를 풀어 out 에 넣는다(공백 무시, 홀수 자리는 0 을 붙인다). `>` 다음 자리, 잘못되면 -1 */
function hex(b: Uint8Array, i: number, end: number, out: number[]): number {
  let digits = "";
  while (i < end && b[i] !== 0x3e) {
    const c = b[i++] as number;
    if (isWhite(c)) continue;
    if (!/[0-9a-fA-F]/.test(String.fromCharCode(c))) return -1;
    digits += String.fromCharCode(c);
  }
  if (i >= end) return -1;
  if (digits.length % 2 === 1) digits += "0";
  for (let k = 0; k < digits.length; k += 2) out.push(parseInt(digits.slice(k, k + 2), 16));
  return i + 1;
}

/** 문자열 하나 또는 TJ 배열 안 문자열들의 바이트를 이어서. 읽지 못하면 null */
export function readStringBytes(b: Uint8Array, start: number, end: number): Uint8Array | null {
  const out: number[] = [];
  const inArray = b[start] === 0x5b;
  let i = inArray ? start + 1 : start;
  while (i < end) {
    const c = b[i] as number;
    if (c === 0x28) i = literal(b, i + 1, end, out);
    else if (c === 0x3c) i = hex(b, i + 1, end, out);
    else if (inArray && (isWhite(c) || c === 0x2b || c === 0x2d || c === 0x2e || (c >= 0x30 && c <= 0x39))) i++;
    else if (inArray && c === 0x5d) return Uint8Array.from(out);
    else return null;
    if (i < 0) return null;
    if (!inArray) return Uint8Array.from(out);
  }
  return null;
}
