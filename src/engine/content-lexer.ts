// 내용 스트림 읽기(content-tokens.ts)의 바이트 수준 도구: 글자 종류와, 지금 자리(Cursor)에서 공백·문자열·사전을 건너뛰고
// 이름·낱말·숫자 접두를 읽는 함수. 규칙은 ISO 32000-1 7.2(공백·구분 문자·주석)·7.3(객체)를 따른다.
// content-tokens.ts 의 Scanner 를 50줄 규칙에 맞게 나누며 옮겼다(동작은 그대로).
import { ContentSyntaxError } from "./content-syntax-error.ts";

/** 읽는 바이트와 지금 자리 */
export interface Cursor {
  readonly bytes: Uint8Array;
  pos: number;
}

export const LEFT_PAREN = 0x28;
export const RIGHT_PAREN = 0x29;
export const LESS = 0x3c;
export const GREATER = 0x3e;
export const LEFT_BRACKET = 0x5b;
export const RIGHT_BRACKET = 0x5d;
const LEFT_BRACE = 0x7b;
const RIGHT_BRACE = 0x7d;
export const SOLIDUS = 0x2f;
const PERCENT = 0x25;
const BACKSLASH = 0x5c;
const HASH = 0x23;
const DIGIT_0 = 0x30;
const DIGIT_9 = 0x39;
const PLUS = 0x2b;
const MINUS = 0x2d;
const DOT = 0x2e;

/** 문자열 이스케이프 `\n \r \t \b \f` 의 값(그 밖의 `\x` 는 x — content-strings.ts·text-show.ts 가 함께 쓴다) */
export const STRING_ESCAPES: Readonly<Record<number, number>> = { 0x6e: 0x0a, 0x72: 0x0d, 0x74: 0x09, 0x62: 0x08, 0x66: 0x0c };

/** PDF 공백 글자(ISO 32000-1 7.2.2) */
export function isWhite(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;
}

export function isDelimiter(c: number): boolean {
  return (
    c === LEFT_PAREN || c === RIGHT_PAREN || c === LESS || c === GREATER || c === LEFT_BRACKET ||
    c === RIGHT_BRACKET || c === LEFT_BRACE || c === RIGHT_BRACE || c === SOLIDUS || c === PERCENT
  );
}

function hexValue(c: number | undefined): number {
  if (c === undefined) return -1;
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
}

function isDigit(c: number | undefined): boolean {
  return c !== undefined && c >= DIGIT_0 && c <= DIGIT_9;
}

/** bytes[start, end) 를 바이트 하나가 글자 하나인 문자열로. 큰 덩어리로 만들어 긴 토큰도 선형이다 */
export function latin1(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  if (end - start <= 32) {
    // 짧은 토큰(대부분)은 글자씩 잇는 편이 빠르다
    for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i] as number);
    return out;
  }
  for (let i = start; i < end; i += 8192) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(end, i + 8192)) as unknown as number[]);
  }
  return out;
}

/** 공백과 주석(% 부터 줄 끝)을 건너뛴다 */
export function skipSpace(cur: Cursor): void {
  for (;;) {
    let c = cur.bytes[cur.pos];
    while (c !== undefined && isWhite(c)) c = cur.bytes[++cur.pos];
    if (c !== PERCENT) return;
    while (c !== undefined && c !== 0x0a && c !== 0x0d) c = cur.bytes[++cur.pos];
  }
}

/** `(` 에서 시작해 짝이 맞는 `)` 다음까지. 역슬래시는 다음 한 바이트를 가린다(`\(`, `\)`, `\\`) */
function skipLiteralString(cur: Cursor): void {
  cur.pos++;
  let depth = 1;
  while (depth > 0) {
    const c = cur.bytes[cur.pos++];
    if (c === undefined) throw new ContentSyntaxError("닫히지 않은 문자열");
    if (c === BACKSLASH) cur.pos++;
    else if (c === LEFT_PAREN) depth++;
    else if (c === RIGHT_PAREN) depth--;
  }
}

function skipHexString(cur: Cursor): void {
  cur.pos++;
  while (cur.bytes[cur.pos] !== GREATER) {
    if (cur.bytes[cur.pos] === undefined) throw new ContentSyntaxError("닫히지 않은 16진 문자열");
    cur.pos++;
  }
  cur.pos++;
}

/** `<<` 에서 시작해 짝이 맞는 `>>` 다음까지. 안의 문자열·16진 문자열·주석은 그 규칙대로 건너뛴다 */
function skipDict(cur: Cursor): void {
  cur.pos += 2;
  let depth = 1;
  while (depth > 0) {
    const c = cur.bytes[cur.pos];
    if (c === undefined) throw new ContentSyntaxError("닫히지 않은 사전");
    if (c === LESS && cur.bytes[cur.pos + 1] === LESS) {
      depth++;
      cur.pos += 2;
    } else if (c === GREATER && cur.bytes[cur.pos + 1] === GREATER) {
      depth--;
      cur.pos += 2;
    } else if (c === LEFT_PAREN) skipLiteralString(cur);
    else if (c === LESS) skipHexString(cur);
    else if (c === PERCENT) skipSpace(cur);
    else cur.pos++;
  }
}

/** 지금 자리의 문자열 `( … )`, 16진 문자열 `< … >` 또는 사전 `<< … >>` 을 건너뛴다(첫 글자가 `(` 나 `<` 일 때) */
export function skipStringOrDict(cur: Cursor): void {
  if (cur.bytes[cur.pos] === LEFT_PAREN) skipLiteralString(cur);
  else if (cur.bytes[cur.pos + 1] === LESS) skipDict(cur);
  else skipHexString(cur);
}

/** 공백·구분 문자 전까지의 끝 자리 */
function wordEnd(cur: Cursor, from: number): number {
  let i = from;
  while (i < cur.bytes.length && !isWhite(cur.bytes[i] as number) && !isDelimiter(cur.bytes[i] as number)) i++;
  return i;
}

/** `/` 에서 시작하는 이름(#xx 를 푼 것) */
export function readName(cur: Cursor): string {
  const start = ++cur.pos;
  cur.pos = wordEnd(cur, start);
  // 이름 범위 안에서만 찾는다(버퍼 끝까지 찾으면 이름마다 스트림 전체를 훑는다)
  if (!cur.bytes.subarray(start, cur.pos).includes(HASH)) return latin1(cur.bytes, start, cur.pos);
  let out = "";
  for (let i = start; i < cur.pos; i++) {
    const c = cur.bytes[i] as number;
    const hi = hexValue(cur.bytes[i + 1]);
    const lo = hexValue(cur.bytes[i + 2]);
    if (c === HASH && hi >= 0 && lo >= 0 && i + 2 < cur.pos) {
      out += String.fromCharCode(hi * 16 + lo);
      i += 2;
    } else out += String.fromCharCode(c);
  }
  return out;
}

export function readWord(cur: Cursor): string {
  const start = cur.pos;
  cur.pos = wordEnd(cur, start);
  return latin1(cur.bytes, start, cur.pos);
}

/** 숫자 낱말(readNumberToken): 길이와 값. "bad" = pdf.js 가 FormatError 로 읽기를 멈추는 꼴(부호·점 뒤가 숫자·공백·`(`·`<`·끝이 아님) */
export type NumberToken = { readonly length: number; readonly value: number } | "bad";

/** pdf.js Lexer 의 공백(isWhiteSpace — 0x00·0x0c 는 들지 않는다) */
const pdfjsWhite = (c: number | undefined): boolean => c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;

/**
 * 지금 위치에서 시작하는 숫자 낱말(과제 8 수정 1 — 설치본 pdfjs-dist 6.5.438 의 Lexer.getNumber 와 같은 규칙. 우리 읽기가 보는 프로그램과
 * 같아야 편집 뒤 확인이 뜻이 있다). 숫자·`+`·`-`·`.` 로 시작하면 늘 숫자다(pdf.js getObj 가 그렇게 보낸다):
 * - 앞: `-` 하나(바로 뒤 `-` 하나 더는 버린다 — `--5` = −5) 또는 `+`. 그 뒤 줄바꿈(LF·CR)들은 건너뛴다. 그 뒤 `.` 하나.
 * - 그 뒤가 숫자가 아니면: 공백·`(`·`<`·끝이면 값 0(그 글자 앞까지), 아니면 "bad"(`+-1`, `-a`).
 * - 몸: 숫자가 이어지고, 첫 `.` 은 소수점, 둘째 `.` 에서 멈춘다(`1.2.3` = 1.2 와 .3), 가운데 `-` 는 버리고 이어 간다(`-50-30` = −5030,
 *   `5-` = 5). 그 밖의 글자에서 멈춘다(`5Tj`).
 * 시작 글자가 숫자류가 아니면 null. 단어 전체를 먼저 읽지 않고 한 번 훑는다 — `1.1.1.1…` 같은 긴 단어도 선형(64KB 에 7초 걸리던 사례).
 */
export function readNumberToken(cur: Cursor): NumberToken | null {
  const b = cur.bytes, start = cur.pos;
  let i = start, c = b[i];
  if (!(isDigit(c) || c === PLUS || c === MINUS || c === DOT)) return null;
  let text = "";
  if (c === MINUS) {
    text = "-";
    if (b[++i] === MINUS) i++;
  } else if (c === PLUS) i++;
  while (b[i] === 0x0a || b[i] === 0x0d) i++;
  let dot = false;
  if (b[i] === DOT) {
    dot = true;
    text += ".";
    i++;
  }
  if (!isDigit(b[i])) return i >= b.length || pdfjsWhite(b[i]) || b[i] === LEFT_PAREN || b[i] === LESS ? { length: i - start, value: 0 } : "bad";
  for (; i < b.length; i++) {
    c = b[i]!;
    if (isDigit(c)) text += String.fromCharCode(c);
    else if (c === DOT && !dot) {
      dot = true;
      text += ".";
    } else if (c !== MINUS) break;
  }
  return { length: i - start, value: Number(text) };
}
