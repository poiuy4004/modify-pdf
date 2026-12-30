// 글자 찍기 명령(Tj·'·"·TJ)의 피연산자를 조각으로 푼다: 문자열 조각은 풀린 데이터 바이트와 **바이트마다의 원문 자리**를,
// 숫자 조각(TJ 의 글자 사이 띄기)은 값과 자리를 준다. 줄 편집이 바뀐 바이트의 원문 자리만 고쳐 쓰기 위한 것이다.
// 풀기 규칙(ISO 32000-1 7.3.4)은 content-strings.ts 의 readStringBytes 와 같다(같은 입력에 같은 데이터 바이트 — 시험으로 고정):
// 리터럴은 \n \r \t \b \f \( \) \\, 8진 1~3자리(값 & 0xff), 역슬래시+줄 끝은 바이트 없음, 그 밖의 \x 는 x, 날 줄 끝(CR·CRLF·LF)은 0x0a 하나,
// 짝 맞는 안쪽 괄호는 데이터. 16진은 공백을 건너뛰고 두 자리씩, 홀수로 끝나면 낮은 자리 0.
import {
  GREATER, LEFT_BRACKET, LEFT_PAREN, LESS, RIGHT_BRACKET, RIGHT_PAREN, STRING_ESCAPES, isWhite, latin1, readNumberToken, skipSpace,
} from "./content-lexer.ts";
import type { Cursor } from "./content-lexer.ts";
import type { Patch } from "./line-patch.ts";

export interface ShowString {
  readonly kind: "string";
  /** 문자열 토큰의 자리(여는 괄호·꺾쇠부터 닫는 것 뒤까지) */
  readonly start: number;
  readonly end: number;
  readonly hex: boolean;
  /** 풀린 데이터 바이트 */
  readonly data: Uint8Array;
  /** 데이터 바이트 k 의 원문 자리 [at[2k], at[2k+1]) */
  readonly at: Int32Array;
}
export interface ShowNumber {
  readonly kind: "number";
  readonly start: number;
  readonly end: number;
  readonly value: number;
}
export type ShowPiece = ShowString | ShowNumber;

const BACKSLASH = 0x5c;
const CR = 0x0d;
const LF = 0x0a;
const isOctal = (c: number | undefined): boolean => c !== undefined && c >= 0x30 && c <= 0x37;

/** 어떤 자리 바로 앞 원문이 뒤 글자에 따라 뜻이 바뀌는가: 1~2자리 8진(뒤에 8진 숫자가 오면 붙는다), 홀로 선 CR(뒤에 LF 가 오면 CRLF 로 묶인다) */
const SHORT_OCTAL = 1;
const LONE_CR = 2;
/** 데이터 바이트 원문의 첫 글자: 날 8진 숫자, 날 LF */
const HEAD_OCTAL = 1;
const HEAD_LF = 2;

/**
 * 조각을 다시 적을 때 쓰는 원문의 표기 정보(조각 객체마다 — parseShow 가 붙인다). 인터페이스의 필드를 늘리지 않으려고 따로 붙이므로
 * 조각을 펼쳐 복사(`{...piece}`)하거나 손으로 만들면 이 정보가 없다 → splicePiece 가 RangeError 를 던진다.
 * before[k]: 바이트 k 원문 바로 앞(사이의 줄 이음 포함)의 위험(SHORT_OCTAL·LONE_CR), endBefore: 닫는 글자 바로 앞의 위험,
 * head[k]: 바이트 k 원문의 첫 글자 종류, partners: 이스케이프 없이 짝을 이룬 안쪽 괄호(데이터 색인 ↔ 짝), lower: 16진 소문자로 적는지,
 * oddEnd: 16진이 홀수 자리로 끝났는지(마지막 바이트가 한 자리)
 */
interface Notation {
  readonly before: Uint8Array;
  readonly endBefore: number;
  readonly head: Uint8Array;
  readonly partners: ReadonlyMap<number, number>;
  readonly lower: boolean;
  readonly oddEnd: boolean;
}
const notation = new WeakMap<ShowString, Notation>();
const NO_PARTNERS: ReadonlyMap<number, number> = new Map();

/**
 * 푸는 일을 묶는 감시(선택, 과제 4 수정 2·3). 부르는 쪽이 상한을 넘으면 piece·overflow 에서 던져 큰 피연산자를 다 풀지 않게 한다.
 * 주지 않으면 parseShow 의 동작은 그대로다.
 */
export interface ShowGuard {
  /** 조각 하나를 풀기 **전마다** 부른다. 돌려준 수는 그 조각이 문자열이면 풀 수 있는 데이터 바이트의 상한 */
  piece(): number;
  /** 문자열 조각 하나를 다 풀었다(풀린 데이터 바이트 수) */
  decoded(bytes: number): void;
  /** 문자열의 풀린 바이트가 piece() 가 준 상한을 넘으려 한다 — 던져야 한다(그 바이트를 담기 전에 부른다) */
  overflow(): never;
}

/** 풀린 바이트와 자리, 표기 정보를 모으는 그릇. 감시가 있으면 상한을 넘는 바이트를 담기 전에 끊는다 */
class Collector {
  readonly data: number[] = [];
  readonly at: number[] = [];
  readonly before: number[] = [];
  readonly head: number[] = [];
  private readonly guard: ShowGuard | undefined;
  private readonly limit: number;
  constructor(guard: ShowGuard | undefined) {
    this.guard = guard;
    this.limit = guard === undefined ? Infinity : guard.piece();
  }
  push(value: number, from: number, to: number, before = 0, head = 0): void {
    if (this.data.length >= this.limit) this.guard!.overflow();
    this.data.push(value);
    this.at.push(from, to);
    this.before.push(before);
    this.head.push(head);
  }
  piece(start: number, end: number, hex: boolean, note: Omit<Notation, "before" | "head">): ShowString {
    this.guard?.decoded(this.data.length);
    const piece: ShowString = { kind: "string", start, end, hex, data: Uint8Array.from(this.data), at: Int32Array.from(this.at) };
    notation.set(piece, { ...note, before: Uint8Array.from(this.before), head: Uint8Array.from(this.head) });
    return piece;
  }
}

/** 역슬래시 다음 자리 i 의 이스케이프 하나를 읽는다: 바이트(없으면 -1 — 줄 이음), 다음 자리, 뒤에 남기는 위험 */
function readEscape(b: Uint8Array, i: number, end: number): { value: number; next: number; risk: number } {
  const e = b[i] as number;
  if (isOctal(e)) {
    let v = 0;
    let k = 0;
    for (; k < 3 && i + k < end && isOctal(b[i + k]); k++) v = v * 8 + ((b[i + k] as number) - 0x30);
    return { value: v & 0xff, next: i + k, risk: k < 3 ? SHORT_OCTAL : 0 };
  }
  if (e === CR) return b[i + 1] === LF && i + 1 < end ? { value: -1, next: i + 2, risk: 0 } : { value: -1, next: i + 1, risk: LONE_CR };
  if (e === LF) return { value: -1, next: i + 1, risk: 0 };
  return { value: STRING_ESCAPES[e] ?? e, next: i + 1, risk: 0 };
}

/** `(` 자리 start 에서 짝 맞는 `)` 까지(end 안에서). 닫히지 않으면 null */
function readLiteral(b: Uint8Array, start: number, end: number, guard: ShowGuard | undefined): ShowString | null {
  const out = new Collector(guard);
  const open: number[] = [];
  const partners = new Map<number, number>();
  let depth = 1;
  let risk = 0;
  let i = start + 1;
  while (i < end) {
    const from = i;
    const prior = risk;
    const c = b[i++] as number;
    risk = 0;
    if (c === RIGHT_PAREN && --depth === 0) return out.piece(start, i, false, { endBefore: prior, partners, lower: false, oddEnd: false });
    if (c === LEFT_PAREN) {
      depth++;
      open.push(out.data.length);
    } else if (c === RIGHT_PAREN) {
      const j = open.pop() as number; // depth 가 1 보다 컸으므로 짝이 있다
      partners.set(j, out.data.length).set(out.data.length, j);
    }
    if (c === CR) {
      if (b[i] === LF && i < end) i++; // 날 CRLF 는 0x0a 하나
      else risk = LONE_CR;
      out.push(LF, from, i, prior);
    } else if (c !== BACKSLASH) out.push(c, from, i, prior, isOctal(c) ? HEAD_OCTAL : c === LF ? HEAD_LF : 0);
    else if (i < end) {
      const esc = readEscape(b, i, end);
      i = esc.next;
      risk = esc.risk;
      if (esc.value >= 0) out.push(esc.value, from, i, prior);
    }
  }
  return null;
}

/** 16진 자리 값. 아니면 -1 */
function hexDigit(c: number): number {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
}

/** `<` 자리 start 에서 `>` 까지(end 안에서). 16진이 아닌 글자가 있거나 닫히지 않으면 null */
function readHex(b: Uint8Array, start: number, end: number, guard: ShowGuard | undefined): ShowString | null {
  const out = new Collector(guard);
  let lower = false;
  let upper = false;
  let high = -1;
  let highAt = 0;
  for (let i = start + 1; i < end; i++) {
    const c = b[i] as number;
    if (c === GREATER) {
      if (high >= 0) out.push(high << 4, highAt, highAt + 1); // 홀수로 끝남: 낮은 자리 0
      return out.piece(start, i + 1, true, { endBefore: 0, partners: NO_PARTNERS, lower: lower && !upper, oddEnd: high >= 0 });
    }
    if (isWhite(c)) continue;
    const v = hexDigit(c);
    if (v < 0) return null;
    if (c >= 0x61) lower = true;
    else if (c >= 0x41) upper = true;
    if (high < 0) {
      high = v;
      highAt = i;
    } else {
      out.push((high << 4) | v, highAt, i + 1);
      high = -1;
    }
  }
  return null;
}

/** 문자열 토큰 하나(첫 글자가 `(` 또는 `<`, `<<` 는 아님). 아니면 null. 감시의 piece() 는 문자열일 때만 여기서 부른다 */
function readString(b: Uint8Array, pos: number, end: number, guard: ShowGuard | undefined): ShowString | null {
  if (b[pos] === LEFT_PAREN) return readLiteral(b, pos, end, guard);
  if (b[pos] === LESS && b[pos + 1] !== LESS) return readHex(b, pos, end, guard);
  return null;
}

/** `[` 자리에서 `]` 까지의 조각들(문자열·숫자만). 닫는 `]` 다음 자리와 함께. 다른 것이 있으면 null. 감시의 piece() 는 원소를 풀기 전마다 */
function readArray(b: Uint8Array, start: number, end: number, guard: ShowGuard | undefined): { pieces: ShowPiece[]; next: number } | null {
  const pieces: ShowPiece[] = [];
  const cur: Cursor = { bytes: b, pos: start + 1 };
  for (;;) {
    skipSpace(cur);
    if (cur.pos >= end) return null;
    const c = b[cur.pos] as number;
    if (c === RIGHT_BRACKET) return { pieces, next: cur.pos + 1 };
    const s = readString(b, cur.pos, end, guard);
    if (s !== null) {
      pieces.push(s);
      cur.pos = s.end;
      continue;
    }
    if (c === LEFT_PAREN || c === LESS) return null;
    const n = readNumberToken(cur); // pdf.js 와 같은 숫자 규칙(과제 8 수정 1)
    if (n === null || n === "bad" || cur.pos + n.length > end) return null;
    guard?.piece();
    pieces.push({ kind: "number", start: cur.pos, end: cur.pos + n.length, value: n.value });
    cur.pos += n.length;
  }
}

/**
 * 찍기 명령의 피연산자 [start, end) — 문자열 하나 또는 배열 — 를 조각으로. 그 꼴이 아니면 null.
 * 문자열의 풀린 데이터는 readStringBytes 와 같지만 배열 수준은 렉서(content-lexer.ts)를 따라 다르다: 배열 안 주석을 허용하고(readStringBytes 는 null),
 * 숫자는 pdf.js 규칙(readNumberToken): `1.2.3` 은 수 둘(`1.2`·`.3`), `-50-30` 은 −5030, 홀로 선 `-` 는 0, `+-1` 은 null(readStringBytes 는 건너뜀).
 * 두 함수를 함께 쓰는 곳은 "읽을 수 있음" 판정이 갈릴 수 있다.
 * guard(선택, ShowGuard): 조각마다·풀린 바이트마다 부르는 쪽의 상한을 확인한다. 주지 않으면 동작은 그대로다.
 */
export function parseShow(bytes: Uint8Array, start: number, end: number, guard?: ShowGuard): ShowPiece[] | null {
  const cur: Cursor = { bytes, pos: start };
  skipSpace(cur);
  if (cur.pos >= end) return null;
  let pieces: ShowPiece[];
  if (bytes[cur.pos] === LEFT_BRACKET) {
    const array = readArray(bytes, cur.pos, end, guard);
    if (array === null) return null;
    pieces = array.pieces;
    cur.pos = array.next;
  } else {
    const s = readString(bytes, cur.pos, end, guard);
    if (s === null) return null;
    pieces = [s];
    cur.pos = s.end;
  }
  let tail = cur.pos;
  while (tail < end && isWhite(bytes[tail] as number)) tail++;
  return tail === end ? pieces : null; // 범위 끝까지 그 하나여야 한다(뒤 공백은 범위 안만)
}

const HEX_UPPER = "0123456789ABCDEF";
const HEX_LOWER = "0123456789abcdef";

/** 두 자리 16진으로 */
function hexDigits(values: Uint8Array, digits: string): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  values.forEach((v, k) => {
    out[2 * k] = digits.charCodeAt(v >> 4);
    out[2 * k + 1] = digits.charCodeAt(v & 15);
  });
  return out;
}

/**
 * 리터럴 표기로 바이트들을 적는다(직접 쓰지 말 것 — splicePiece 가 자리에 맞게 부른다). `(`·`)`·`\` 는 역슬래시를 붙이고, 0x0d 는 `\r`,
 * 0x0a 는 `\n`, 나머지는 날바이트. 그래서 결과는 괄호 짝에 영향이 없고 홀로 선 CR·짧은 8진으로 끝나지 않는다.
 * afterShortOctal: 바로 앞 원문이 1~2자리 8진이면 첫 바이트가 숫자 0~7 일 때 3자리 8진(`\067`)으로 적는다(날 숫자는 앞 8진에 붙는다).
 */
function encodeLiteral(values: Uint8Array, afterShortOctal: boolean): Uint8Array {
  const out: number[] = [];
  values.forEach((v, k) => {
    if (k === 0 && afterShortOctal && isOctal(v)) out.push(BACKSLASH, 0x30, 0x30 + (v >> 3), 0x30 + (v & 7));
    else if (v === LEFT_PAREN || v === RIGHT_PAREN || v === BACKSLASH) out.push(BACKSLASH, v);
    else if (v === CR) out.push(BACKSLASH, 0x72);
    else if (v === LF) out.push(BACKSLASH, 0x6e);
    else out.push(v);
  });
  return Uint8Array.from(out);
}

/** 다시 적을 데이터 구간 [k0, k1) 을 넓힌다: 이스케이프 없는 괄호의 짝을 함께, 비는 결과가 앞뒤 원문을 붙이면 뒤 바이트를 함께, 홀수 16진 끝 뒤 넣기는 끝 바이트를 함께 */
function widen(piece: ShowString, note: Notation, from: number, to: number, count: number): [number, number] {
  const n = piece.data.length;
  let k0 = from;
  let k1 = to;
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = k0; k < k1; k++) {
      const p = note.partners.get(k);
      if (p === undefined || (p >= k0 && p < k1)) continue;
      k0 = Math.min(k0, p);
      k1 = Math.max(k1, p + 1);
      changed = true;
    }
    if (piece.hex && note.oddEnd && k0 === n && n > 0 && count > 0) {
      k0 = n - 1; // 한 자리로 끝난 마지막 바이트 뒤에 자리를 넣으면 짝이 바뀐다
      changed = true;
    }
    const left = k0 < n ? (note.before[k0] as number) : note.endBefore;
    const empty = (from - k0) + count + (k1 - to) === 0;
    // 사이에 줄 이음이 있으면(뒤 원문이 `\` 로 시작) 붙지 않는다
    if (empty && k0 < k1 && k1 < n && piece.at[2 * k1] === piece.at[2 * k1 - 1]) {
      const head = note.head[k1] as number;
      if ((left === SHORT_OCTAL && head === HEAD_OCTAL) || (left === LONE_CR && head === HEAD_LF)) {
        k1++; // 지운 자리 뒤 원문이 앞 원문에 붙는다 → 뒤 바이트를 안전한 표기로 다시 적는다
        changed = true;
      }
    }
  }
  return [k0, k1];
}

/** 조각 하나의 편집: 데이터 구간 [from, to) 를 values 로(from === to 는 끼워 넣기, values 가 비면 지우기) */
export interface PieceEdit {
  readonly from: number;
  readonly to: number;
  readonly values: Uint8Array;
}

/** 바이트 덩어리들을 이은 새 배열(펼침 `push(...x)` 은 큰 덩어리에서 스택이 넘치므로 미리 잡은 배열에 set 한다) */
function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let size = 0;
  for (const c of chunks) size += c.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * 편집들을 데이터 자리 차례로 늘어놓고 첫 편집 시작 ~ 끝 편집 끝을 덮는 편집 하나로 합친다(사이의 바뀌지 않는 바이트는 같은 값으로 넣는다).
 * 차례는 (from, to) 의 안정 정렬이다: 같은 자리에서는 끼워 넣기(to === from)가 그 자리에서 시작하는 바꾸기·지우기보다 앞에 오고(받은 차례와 무관),
 * 같은 자리의 끼워 넣기끼리는 받은 차례대로다. 범위 밖·겹침·빈 목록은 RangeError
 */
function mergeEdits(data: Uint8Array, edits: readonly PieceEdit[]): { from: number; to: number; values: Uint8Array } {
  if (edits.length === 0) throw new RangeError("조각 편집이 없습니다");
  const sorted = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  const chunks: Uint8Array[] = [];
  let last = -1;
  for (const e of sorted) {
    const ok = Number.isInteger(e.from) && Number.isInteger(e.to) && 0 <= e.from && e.from <= e.to && e.to <= data.length;
    if (!ok || (last >= 0 && e.from < last)) throw new RangeError("조각 편집의 구간이 잘못되었거나 겹칩니다");
    if (last >= 0) chunks.push(data.subarray(last, e.from));
    chunks.push(e.values);
    last = e.to;
  }
  return { from: (sorted[0] as PieceEdit).from, to: last, values: concatBytes(chunks) };
}

/**
 * 한 조각의 편집들(PieceEdit — 데이터 자리 기준, 겹치지 않음, 차례 무관)을 **패치 하나**로 낸다. 줄 편집이 조각을 고치는 유일한 길이다.
 * 같은 자리에서는 끼워 넣기가 그 자리에서 시작하는 바꾸기·지우기보다 앞에 온다(받은 차례와 무관). 같은 자리의 끼워 넣기끼리는 받은 차례대로 잇는다.
 * **한 조각의 편집은 반드시 한 번에 넘긴다 — 따로 부른 패치를 함께 적용하면 오류 없이 틀릴 수 있다**(맞닿은 두 패치는 겹침이 아니라
 * applyPatches 가 받지만, 각 패치가 상대가 없는 원문을 전제로 넓히기를 정하므로 짧은 8진 뒤 같은 곳에서 이웃 바이트가 바뀐다).
 * - 패치를 적용한 뒤 그 조각을 다시 풀면 데이터 = 원 데이터에 모든 편집을 적용한 것과 정확히 같다.
 * - 패치 [start, end) 는 조각의 여닫는 글자 안이고, 밖의 원문 바이트는 그대로다. 편집이 하나면 패치는 [from, to) 의 원문 자리만 덮는 것이
 *   기본이고, 이웃이 위험할 때만 넓힌다: 이스케이프 없는 안쪽 괄호를 바꾸거나 지우면 그 짝까지(사이 바이트는 같은 값으로 다시 적는다),
 *   1~2자리 8진·홀로 선 CR 뒤를 지워 뒤 원문(날 8진 숫자·날 LF)이 바로 붙게 되면 그 뒤 바이트까지, 홀수 자리로 끝난 16진의 끝에 넣으면 끝 바이트까지.
 *   편집이 여럿이면 첫 편집 시작 ~ 끝 편집 끝을 한 구간으로 덮는다(사이 바이트는 값 그대로 다시 적는다).
 * - 표기: 16진은 원문이 소문자만 쓰면 소문자, 아니면 대문자. 리터럴은 encodeLiteral.
 * 편집이 없거나, 구간이 틀리거나(0 ≤ from ≤ to ≤ 바이트 수가 아님) 겹치거나, parseShow 가 만든 조각이 아니면 RangeError.
 */
export function splicePiece(piece: ShowString, edits: readonly PieceEdit[]): Patch {
  const note = notation.get(piece);
  const n = piece.data.length;
  if (note === undefined) throw new RangeError("parseShow 가 만든 조각이 아닙니다");
  const { from, to, values } = mergeEdits(piece.data, edits);
  const [k0, k1] = widen(piece, note, from, to, values.length);
  const runs = concatBytes([piece.data.subarray(k0, from), values, piece.data.subarray(to, k1)]);
  const start = k0 < n ? (piece.at[2 * k0] as number) : piece.end - 1;
  const end = k0 < k1 ? (piece.at[2 * k1 - 1] as number) : start;
  if (piece.hex) return { start, end, bytes: hexDigits(runs, note.lower ? HEX_LOWER : HEX_UPPER) };
  const left = k0 < n ? (note.before[k0] as number) : note.endBefore;
  return { start, end, bytes: encodeLiteral(runs, left === SHORT_OCTAL) };
}

/** 새 16진 문자열 토큰(`<…>`, 대문자) — 조각을 새로 만들 때 */
export function hexString(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(values.length * 2 + 2);
  out[0] = LESS;
  out.set(hexDigits(values, HEX_UPPER), 1);
  out[out.length - 1] = GREATER;
  return out;
}
