// 인라인 사전 바이트 읽기·다시 쓰기(5단계 B3 과제 10 고침 1 — redact-marked.ts 에서 나눔, 검토 M5): 내용 스트림 안 `<< … >>` 의 맨 위 항목을
// 내용 렉서(content-lexer.ts)로 읽고, 고른 열쇠를 뺀 사전 바이트 패치를 만든다(나머지 항목은 원문 바이트 그대로). 간접 참조(`1 0 R`)처럼
// 이름·값 차례가 아닌 꼴은 읽지 못한다(InlineUnreadable). 가리기의 대체 글 빼기(redact-marked.ts)와 지우기(scrub-alt.ts), 그리고 지우기의
// 훑기(remnant-marked-props.ts — 지우기가 다시 쓰지 못하는 사전을 곳이 아니라 읽지 못함으로 세려고)가 같은 이것을 쓴다.
import { GREATER, LEFT_BRACKET, LEFT_PAREN, LESS, RIGHT_BRACKET, SOLIDUS, readName, readWord, skipSpace, skipStringOrDict, type Cursor } from "./content-lexer.ts";
import type { Patch } from "./line-patch.ts";

const NESTING_LIMIT = 64;

/** 인라인 사전을 읽을 수 없음 */
export class InlineUnreadable extends Error {}
const Unreadable = InlineUnreadable;

/** 지금 자리의 값 하나를 건너뛴다(이름·수·낱말·문자열·사전·배열) */
function skipValue(cur: Cursor, depth: number): void {
  if (depth > NESTING_LIMIT) throw new Unreadable("너무 깊음");
  const c = cur.bytes[cur.pos];
  if (c === undefined) throw new Unreadable("값이 없음");
  if (c === SOLIDUS) return void readName(cur);
  if (c === LEFT_PAREN || c === LESS) return skipStringOrDict(cur);
  if (c === LEFT_BRACKET) {
    cur.pos++;
    for (;;) {
      skipSpace(cur);
      if (cur.bytes[cur.pos] === RIGHT_BRACKET) return void cur.pos++;
      skipValue(cur, depth + 1);
    }
  }
  if (readWord(cur) === "") throw new Unreadable("읽을 수 없는 값");
}

/** 인라인 사전 [s, e)(<< 부터 >> 다음까지)의 맨 위 항목들: 열쇠와 [항목 시작, 값 끝) */
export function entriesOf(bytes: Uint8Array, s: number, e: number): { key: string; start: number; end: number }[] {
  const cur: Cursor = { bytes: bytes.subarray(0, e), pos: s + 2 };
  const out: { key: string; start: number; end: number }[] = [];
  for (;;) {
    skipSpace(cur);
    if (bytes[cur.pos] === GREATER && bytes[cur.pos + 1] === GREATER && cur.pos + 2 === e) return out;
    if (bytes[cur.pos] !== SOLIDUS) throw new Unreadable("열쇠가 이름이 아님");
    const start = cur.pos;
    const key = readName(cur);
    skipSpace(cur);
    skipValue(cur, 0);
    out.push({ key, start, end: cur.pos });
  }
}

/**
 * 인라인 사전 [s, e)(<< 부터 >> 다음까지)를 drop 의 열쇠 없이 다시 쓴 패치(나머지 항목은 원문 바이트 그대로). 뺄 열쇠가 없으면 null.
 * 읽을 수 없으면 InlineUnreadable 을 던진다
 */
export function dropInlineKeys(content: Uint8Array, s: number, e: number, drop: ReadonlySet<string>): Patch | null {
  const entries = entriesOf(content, s, e);
  if (!entries.some((x) => drop.has(x.key))) return null;
  const kept = entries.filter((x) => !drop.has(x.key)).map((x) => content.subarray(x.start, x.end));
  const parts: Uint8Array[] = [Uint8Array.of(LESS, LESS)];
  kept.forEach((k, i) => parts.push(...(i > 0 ? [Uint8Array.of(0x20)] : []), k));
  parts.push(Uint8Array.of(GREATER, GREATER));
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { start: s, end: e, bytes };
}
