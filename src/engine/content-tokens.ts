// 내용 스트림 바이트를 연산자 단위로 훑는다. 피연산자는 숫자·이름만 해석하고 나머지는 건너뛴다.
// 스캔 판정이 이 읽기에 기대므로, 닫히지 않은 문자열·배열·사전·인라인 그림은 조용히 넘기지 않고
// ContentSyntaxError 를 던진다(호출하는 쪽이 그 쪽을 "알 수 없음"으로 처리한다).
// 규칙은 ISO 32000-1 7.2(공백·구분 문자·주석)·7.3(객체)·8.9.7(인라인 그림)을 따랐고,
// spike/lib/content-stream.mjs 의 사전 검증 규칙(요구 19)을 참고해 다시 썼다. 바이트 수준 읽기(공백·문자열·사전·이름·숫자)는
// content-lexer.ts 에 있다.

import { ContentSyntaxError } from "./content-syntax-error.ts";
import { InlineImageFinder } from "./inline-image.ts";
import {
  LEFT_BRACKET, LEFT_PAREN, LESS, RIGHT_BRACKET, SOLIDUS, isDelimiter, latin1, readName, readNumberToken, readWord, skipSpace, skipStringOrDict,
} from "./content-lexer.ts";
import type { Cursor } from "./content-lexer.ts";

export { ContentSyntaxError };

export interface ContentOp {
  op: string;
  operands: readonly ContentOperand[];
  /** hooks.spans 가 참이면 연산자 낱말 바로 뒤 바이트 자리(연산자의 시작 = end - op.length). BI 는 `EI` 낱말 바로 뒤 */
  end?: number;
  /** hooks.spans 가 참일 때: 첫 피연산자의 시작 자리(피연산자가 없으면 연산자 낱말의 시작). BI 는 `BI` 낱말의 시작 */
  start?: number;
  /** hooks.spans 가 참일 때: operands 와 같은 차례의 바이트 자리 [시작, 끝) — 숫자·이름 포함. BI 는 빈 목록 */
  at?: readonly (readonly [number, number])[];
  /**
   * hooks.spans 가 참일 때 BI 에만: [headerStart, headerEnd) = `BI` 낱말 끝부터 `ID` 낱말 시작까지(헤더 사전 내용),
   * [dataStart, dataEnd) = `ID` 뒤 공백 한 바이트 다음부터 `EI` 낱말 시작까지(그림 바이트 — EI 앞 공백이 있으면 그것도 든다).
   * 과제 5 에 알림: 종료 표지가 있는 필터는 표지 뒤 EI 앞까지의 바이트도 든다 — DCT 는 EOI(FF D9) 뒤, A85 는 `~` 뒤, AHx 는 `>` 뒤.
   * PDF.js 가 풀개에 넘기는 그림 길이는 표지까지다. 풀개에 넘기거나 길이를 셀 때 이 꼬리를 감안한다(다시 쓰기는 [start, end) 전체를 바꾼다).
   */
  inline?: { readonly headerStart: number; readonly headerEnd: number; readonly dataStart: number; readonly dataEnd: number };
}
export type ContentOperand =
  | { kind: "number"; value: number }
  | { kind: "name"; value: string }
  /** 문자열·배열·사전 등. hooks.spans 가 참이면 그 토큰의 바이트 자리 [start, end) 를 싣는다 */
  | { kind: "other"; start?: number; end?: number };

const MAX_NESTING = 64;
/** 연산자 하나가 쓰는 피연산자는 많아야 6개(cm). 쓰레기 입력에서 메모리가 늘지 않게 마지막 몇 개만 둔다 */
const MAX_KEPT_OPERANDS = 8;
/** 읽은 바이트(인라인 그림 끝 찾기의 일 포함)가 이만큼 쌓일 때마다 checkpoint 를 부른다 */
const CHECKPOINT_INTERVAL = 16 * 1024;

export interface ContentScanHooks {
  /**
   * 일정한 양을 읽을 때마다 부른다(연산자 경계가 아니라 일한 양 기준 — 연산자 하나 안의 긴 작업 중에도 불린다).
   * 던지면 읽기를 멈추고 그 예외가 그대로 올라간다(시간 마감에 쓴다).
   */
  checkpoint?: () => void;
  /** 참이면 kind "other" 피연산자에 바이트 자리(start·end)를, 연산자에 끝 자리(end)를 싣는다(build-type3.ts·build-flatten-geom.ts) */
  spans?: boolean;
}

type Token = { type: "operand"; operand: ContentOperand } | { type: "op"; word: string };

/** 읽는 상태(바이트 수준 읽기는 content-lexer.ts, 토큰 읽기는 아래 함수들) */
class Scanner implements Cursor {
  pos = 0;
  readonly bytes: Uint8Array;
  private readonly checkpoint: (() => void) | undefined;
  /** 위치 이동 말고 한 일(인라인 그림 끝 찾기에서 다시 읽은 바이트 등) */
  extraWork = 0;
  private lastCheck = 0;
  finder: InlineImageFinder | null = null;
  readonly spans: boolean;
  /** 마지막으로 낸 토큰의 시작 자리(readOne 이 매긴다 — 배열 안의 토큰을 읽은 뒤에는 배열의 시작으로 되돌린다) */
  tokenStart = 0;

  constructor(bytes: Uint8Array, checkpoint?: () => void, spans = false) {
    this.bytes = bytes;
    this.checkpoint = checkpoint;
    this.spans = spans;
  }

  /** 지난 확인 뒤로 일한 양이 간격을 넘었으면 checkpoint 를 부른다 */
  maybeCheckpoint(): void {
    if (this.checkpoint === undefined) return;
    const work = this.pos + this.extraWork;
    if (work - this.lastCheck < CHECKPOINT_INTERVAL) return;
    this.lastCheck = work;
    this.checkpoint();
  }

  next(): Token | null {
    return readOne(this);
  }
}

/** kind "other" 피연산자(spans 면 start 부터 지금 위치까지의 자리를 싣는다) */
function other(s: Scanner, start: number): Token {
  return { type: "operand", operand: s.spans ? { kind: "other", start, end: s.pos } : { kind: "other" } };
}

/** `[` 에서 시작해 `]` 다음까지. 배열 안에는 연산자가 올 수 없으므로 단어가 나오면 닫히지 않은 것으로 본다 */
function skipArray(s: Scanner, nesting: number): void {
  if (nesting > MAX_NESTING) throw new ContentSyntaxError("배열이 너무 깊게 중첩됨");
  s.pos++;
  for (;;) {
    skipSpace(s);
    const c = s.bytes[s.pos];
    if (c === undefined) throw new ContentSyntaxError("닫히지 않은 배열");
    if (c === RIGHT_BRACKET) {
      s.pos++;
      return;
    }
    if (c === LEFT_BRACKET) {
      skipArray(s, nesting + 1);
      continue;
    }
    const token = readOne(s);
    s.maybeCheckpoint();
    if (token === null) throw new ContentSyntaxError("닫히지 않은 배열");
    if (token.type === "op" && !isArrayKeyword(token.word)) {
      throw new ContentSyntaxError(`배열 안에 연산자가 있음: ${token.word}`);
    }
  }
}

/** 공백·주석을 건너뛰고 토큰 하나. 끝이면 null. 짝 없는 `)` `>` `]` `{` `}` 는 건너뛴다 */
function readOne(s: Scanner): Token | null {
  for (;;) {
    skipSpace(s);
    const c = s.bytes[s.pos];
    if (c === undefined) return null;
    const start = s.pos;
    s.tokenStart = start;
    if (c === LEFT_PAREN || c === LESS) {
      skipStringOrDict(s);
      return other(s, start);
    }
    if (c === LEFT_BRACKET) {
      skipArray(s, 0);
      s.tokenStart = start; // 배열 안의 토큰이 덮어쓴 자리를 배열의 시작으로 되돌린다
      return other(s, start);
    }
    if (c === SOLIDUS) return { type: "operand", operand: { kind: "name", value: readName(s) } };
    if (isDelimiter(c)) {
      s.pos++; // 짝 없는 닫는 문자나 PostScript 괄호: 연산자가 아니므로 버린다
      continue;
    }
    // 숫자류(숫자·+·-·.)로 시작하면 늘 숫자다 — pdf.js Lexer.getNumber 와 같은 규칙(readNumberToken). 숫자 뒤에 구분자 없이 연산자가
    // 붙어도(`5Tj`, `0cm`) 숫자까지만 읽는다. pdf.js 가 읽기를 멈추는 꼴(`+-1`)은 이 쪽을 알 수 없음으로 둔다(과제 8 수정 1)
    const number = readNumberToken(s);
    if (number === "bad") throw new ContentSyntaxError("pdf.js 가 읽지 못하는 숫자");
    if (number !== null) {
      s.pos += number.length;
      return { type: "operand", operand: { kind: "number", value: number.value } };
    }
    const word = readWord(s);
    if (isArrayKeyword(word)) return other(s, start);
    return { type: "op", word };
  }
}

/** 인라인 그림의 바이트 자리(skipInlineImage 가 준다 — 뜻은 ContentOp.inline 과 같다) */
interface InlineSpan {
  readonly headerEnd: number;
  readonly dataStart: number;
  readonly dataEnd: number;
  readonly end: number;
}

/** 필터 값 토큰의 이름: 이름이면 그것, 배열이면 첫 원소가 이름일 때 그것(PDF.js makeInlineImage 와 같다 — 설치본 pdf.worker.mjs 10358행), 아니면 null */
function filterNameOf(s: Scanner, token: Token): string | null {
  if (token.type !== "operand") return null;
  if (token.operand.kind === "name") return token.operand.value;
  if (token.operand.kind !== "other" || s.bytes[s.tokenStart] !== LEFT_BRACKET) return null;
  const cur: Cursor = { bytes: s.bytes, pos: s.tokenStart + 1 };
  skipSpace(cur);
  return cur.bytes[cur.pos] === SOLIDUS ? readName(cur) : null;
}

/**
 * `BI` 다음에서 호출: `ID` 까지 헤더를 읽고(필터 이름을 기억), 이미지 바이트를 건너뛰어 EI 다음에 선다.
 * 헤더는 열쇠·값을 번갈아 읽는다(열쇠 자리에 이름이 아닌 것이 오면 건너뛴다). PDF.js 처럼 /F 가 있으면 /Filter 보다 /F 를 쓴다(Dict.get("F", "Filter")
 * — 헤더 읽기 redact-inline.ts 의 "줄임말이 이긴다"와 같은 규칙). 같은 열쇠가 두 번이면 나중 것.
 */
function skipInlineImage(s: Scanner): InlineSpan {
  let short: { name: string | null } | undefined;
  let long: { name: string | null } | undefined;
  let key: string | null = null;
  for (;;) {
    const token = readOne(s);
    s.maybeCheckpoint();
    if (token === null) throw new ContentSyntaxError("인라인 그림에 ID 가 없음");
    if (token.type === "op" && token.word === "ID") break;
    // 간접 참조(`5 0 R`): PDF.js 는 참조를 풀어 필터를 고르지만(Dict.get) 여기서는 풀 수 없다 — 다른 EI 를 고를 수 있으니 읽지 못함
    if (token.type === "op" && token.word === "R") throw new ContentSyntaxError("인라인 그림 헤더에 간접 참조가 있음");
    if (key === null) {
      if (token.type === "operand" && token.operand.kind === "name") key = token.operand.value;
      continue;
    }
    if (key === "F") short = { name: filterNameOf(s, token) };
    else if (key === "Filter") long = { name: filterNameOf(s, token) };
    key = null;
  }
  const headerEnd = s.tokenStart;
  const idEnd = s.pos;
  s.finder ??= new InlineImageFinder(s.bytes, lookaheadTokens, (units) => {
    s.extraWork += units;
    s.maybeCheckpoint();
  });
  const end = s.finder.findEnd(idEnd, (short ?? long)?.name ?? null);
  s.pos = end;
  // ID 뒤 공백 한 바이트는 데이터가 아니다. 데이터는 EI 낱말 앞까지(끝 찾기는 늘 EI 다음 자리를 준다)
  return { headerEnd, dataStart: Math.min(idEnd + 1, end - 2), dataEnd: end - 2, end };
}

/** 인라인 그림 끝 확인용: 바이트열을 토큰으로 읽는다(피연산자는 null, 연산자는 단어). 읽다 깨지면 거기까지 */
function lookaheadTokens(bytes: Uint8Array): (string | null)[] {
  const out: (string | null)[] = [];
  try {
    const scanner = new Scanner(bytes);
    for (let t = scanner.next(); t !== null; t = scanner.next()) out.push(t.type === "op" ? t.word : null);
  } catch {
    // 창 끝에서 잘린 문자열 등
  }
  return out;
}

function isArrayKeyword(word: string): boolean {
  return word === "true" || word === "false" || word === "null";
}

/**
 * 내용 스트림의 연산자를 순서대로 준다. 인라인 그림은 연산자 `BI` 하나로 준다(헤더·바이트는 건너뜀 — spans 면 그 자리를 ContentOp.inline 에).
 * 문법이 깨졌으면 ContentSyntaxError 를 던진다. 읽는 시간은 바이트 수에 선형이다(인라인 그림 끝 찾기 포함 —
 * 그림 하나의 비싼 후보 수에 상한이 있다). hooks.checkpoint 로 읽는 중간에 마감을 확인할 수 있다.
 */
export function* iterateContentOps(bytes: Uint8Array, hooks: ContentScanHooks = {}): Generator<ContentOp> {
  const scanner = new Scanner(bytes, hooks.checkpoint, hooks.spans === true);
  let operands: ContentOperand[] = [];
  /** spans 일 때 operands 와 나란한 자리(spans 가 꺼져 있으면 처음의 빈 배열 그대로 — 연산자마다 새로 만들지 않는다) */
  let at: (readonly [number, number])[] = [];
  for (let token = scanner.next(); token !== null; token = scanner.next()) {
    scanner.maybeCheckpoint();
    if (token.type === "operand") {
      operands.push(token.operand);
      if (scanner.spans) at.push([scanner.tokenStart, scanner.pos]);
      if (operands.length > MAX_KEPT_OPERANDS) {
        operands.shift();
        if (scanner.spans) at.shift();
      }
      continue;
    }
    if (token.word === "BI") {
      const biStart = scanner.tokenStart; // BI 낱말의 시작(헤더를 읽으면 덮어쓰인다)
      const span = skipInlineImage(scanner);
      operands = [];
      if (!scanner.spans) {
        yield { op: "BI", operands: [] };
        continue;
      }
      at = [];
      const inline = { headerStart: biStart + 2, headerEnd: span.headerEnd, dataStart: span.dataStart, dataEnd: span.dataEnd };
      yield { op: "BI", operands: [], end: span.end, start: biStart, at: [], inline };
      continue;
    }
    const done = operands;
    operands = [];
    if (!scanner.spans) {
      yield { op: token.word, operands: done };
      continue;
    }
    const spans = at;
    at = [];
    yield { op: token.word, operands: done, end: scanner.pos, start: spans[0]?.[0] ?? scanner.tokenStart, at: spans };
  }
}
