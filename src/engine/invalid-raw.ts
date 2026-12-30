// pdf-lib 가 읽지 못한 객체(PDFInvalidObject)의 날바이트 읽기(invalid-objects.ts 는 앞부분만, invalid-visibility.ts 는 상한까지 전체를).
// 설치본 2.11.1 확인(es/core/objects/PDFInvalidObject.js): data 는 타입에서 private 이고, 공개 메서드는 sizeInBytes()·copyBytesInto(buffer,
// offset) 뿐이다. copyBytesInto 는 data 전체를 `buffer[offset++] = …` 로 적으므로, 앞부분 크기의 Uint8Array 를 넘기면 그 뒤는 형식 배열의
// 범위 밖 쓰기라 버려진다 — 날바이트가 커도(30MB 문자열 등, 과제 6 재검토 r3 Minor 5) 메모리는 앞부분만큼만 쓴다.
import type { PDFInvalidObject } from "@cantoo/pdf-lib";
import { readName, readWord, skipSpace, skipStringOrDict } from "./content-lexer.ts";
import type { Cursor } from "./content-lexer.ts";

/** 날바이트에서 읽는 앞부분 크기 */
export const INVALID_HEAD_LIMIT = 64 * 1024;

/** 날바이트 앞부분(많아야 limit 바이트)과, 그것이 전부인지 */
export function invalidHead(obj: PDFInvalidObject, limit = INVALID_HEAD_LIMIT): { bytes: Uint8Array; whole: boolean } {
  const size = obj.sizeInBytes();
  const bytes = new Uint8Array(Math.min(size, limit));
  obj.copyBytesInto(bytes, 0);
  return { bytes, whole: size <= limit };
}

/** `[` 에서 시작해 짝이 맞는 `]` 다음까지(안의 문자열·사전은 그 규칙대로). 닫히지 않으면 던진다 */
function skipArray(cur: Cursor): void {
  cur.pos++;
  for (let depth = 1; depth > 0; ) {
    skipSpace(cur);
    const c = cur.bytes[cur.pos];
    if (c === undefined) throw new RangeError("닫히지 않은 배열");
    if (c === 0x5b) depth++;
    if (c === 0x5d) depth--;
    if (c === 0x28 || c === 0x3c) skipStringOrDict(cur);
    else cur.pos++;
  }
}

/** 낱말 값이 끝나는 자리의 첫 글자: `/` `<` `>` `(` `[` */
const VALUE_STOP: ReadonlySet<number> = new Set([0x2f, 0x3c, 0x3e, 0x28, 0x5b]);

/** 값 하나를 건너뛴다(사전·배열·문자열은 통째로, 낱말은 이어진 낱말까지 — `12 0 R`). 이름이면 그 이름 */
function skipValue(cur: Cursor): string | undefined {
  const c = cur.bytes[cur.pos];
  if (c === 0x2f) return readName(cur);
  if (c === 0x28 || c === 0x3c) skipStringOrDict(cur);
  else if (c === 0x5b) skipArray(cur);
  else {
    // 숫자·참조(`12 0 R`)·true 같은 낱말: 다음 키(이름)나 사전·문자열·배열 앞까지
    while (cur.pos < cur.bytes.length && !VALUE_STOP.has(cur.bytes[cur.pos] as number)) {
      const before = cur.pos;
      readWord(cur);
      if (cur.pos === before) cur.pos++; // 낱말이 아닌 구분 문자(`)`·`{` 등)는 넘긴다
      skipSpace(cur);
    }
  }
  return undefined;
}

/**
 * 날바이트 맨 바깥 사전의 키들과 /Subtype 값(이름은 #xx 를 푼다). 문자열·사전·배열 값은 건너뛰고, 닫히지 않은 것을 만나면 거기까지
 * 읽은 것을 준다(실제 표본의 깨진 링크 주석은 URI 문자열의 괄호가 짝이 맞지 않아 뒤가 모두 문자열로 읽힌다). 같은 키가 두 번
 * 이상 나오면 duplicated(뷰어마다 고르는 값이 다르다). 사전이 아니면 null
 */
export function topLevelKeys(bytes: Uint8Array): { keys: Set<string>; subtype: string | undefined; duplicated: boolean } | null {
  const cur: Cursor = { bytes, pos: 0 };
  skipSpace(cur);
  if (bytes[cur.pos] !== 0x3c || bytes[cur.pos + 1] !== 0x3c) return null;
  cur.pos += 2;
  const keys = new Set<string>();
  let subtype: string | undefined;
  let duplicated = false;
  try {
    for (skipSpace(cur); bytes[cur.pos] === 0x2f; skipSpace(cur)) {
      const key = readName(cur);
      duplicated ||= keys.has(key);
      keys.add(key);
      skipSpace(cur);
      const value = skipValue(cur);
      if (key === "Subtype") subtype = value;
    }
  } catch {
    // 닫히지 않은 문자열·사전·배열 — 읽은 데까지
  }
  return { keys, subtype, duplicated };
}
