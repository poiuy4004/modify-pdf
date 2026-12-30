// 파일 바이트에서 /Encrypt 키 언급을 찾는 보수적인 훑기. findEncryptDict 가 사전을 못 찾았을 때 암호 문서일 가능성을 가린다.
// 원칙: 틀릴 때는 「언급 있음」(보기 전용) 쪽으로 틀리게 한다. 단 이 원칙이 지켜지지 않는 입력이 확인되어 있다(아래 「알려진 구멍」).
//
// 한 번 앞에서 뒤로 훑으며 문자열 상태(리터럴 `(…)` 의 중첩·역슬래시 이스케이프, 16진 `<…>`)를 따라간다.
//  - 이름(`/…`)은 어디서나(문자열 안 포함) `#xx` 이스케이프를 풀어 본다. "Encrypt"(또는 뒤에 숫자가 붙은 꼴)면 언급이다.
//    이름은 공백류·구분자(`()<>[]{}/%`)에서 끝나므로 `/Encrypt%주석`·`/Encrypt(…)` 도 잡는다.
//  - 건너뛰는 것은 둘뿐이다: 문자열 밖의 주석(`%` ~ 줄 끝), 문자열 밖의 `>> stream` 줄바꿈 ~ 첫 `endstream` 사이 본문.
//    그것도 그 구간에 `<`·`>`·`)` 가 하나도 없을 때만이다. 문자열 상태를 잘못 따라갔다면(참조되지 않는 쓰레기 바이트의 `(` 등)
//    진짜 해석기는 그 구간 앞에서 문자열 안에 있을 수 있는데, 그 문자열은 `)`(16진이면 `>`)에서만 끝나고 사전은 `<<`·`>>` 가
//    있어야 하므로, 셋이 없는 구간에는 진짜 키가 숨기 어렵다.
//    알려진 구멍: 이 훑기는 배열을 따라가지 않는다. 사전의 배열 안이나 값 자리에 놓인 `>> stream` 을 스트림 시작으로 보고 그 뒤의 진짜 키를
//    건너뛸 수 있다(`/X [ >> stream⏎ ] /Encrypt … /Y [endstream]`). 이 구멍은 과제 2 의 암호 판정 맞대기(R3-1 — 화면의 PDF.js 가
//    본 암호 여부와 엔진 판정이 어긋나면 보기 전용)가 막는다. docs/stage2-notes.md 1절 10번.
//  - 건너뛰지 못한 주석·본문은 문자열 상태를 바꾸지 않고 그 안의 이름만 본다. `endstream` 이 없으면 파일 끝까지 본다.
//  - 닫히지 않은 문자열은 파일 끝까지 문자열이고, 그 안의 이름도 센다.
// 일의 양: 바이트마다 상수 시간(건너뛰는 구간의 검사도 구간 길이만큼 한 번).

const SLASH = 0x2f;
const PAREN_OPEN = 0x28;
const PAREN_CLOSE = 0x29;
const LT = 0x3c;
const GT = 0x3e;
const BACKSLASH = 0x5c;
const PERCENT = 0x25;
const LF = 0x0a;
const CR = 0x0d;
const HASH = 0x23;

const isWhite = (c: number) => c === 0x00 || c === 0x09 || c === LF || c === 0x0c || c === CR || c === 0x20;
// 구분자: ( ) < > [ ] { } / %
const isDelimiter = (c: number) =>
  c === PAREN_OPEN || c === PAREN_CLOSE || c === LT || c === GT || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d ||
  c === SLASH || c === PERCENT;
const hexValue = (c: number | undefined): number => {
  if (c === undefined) return -1;
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x37;
  if (c >= 0x61 && c <= 0x66) return c - 0x57;
  return -1;
};

const KEY = "Encrypt";
const STREAM = [0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]; // "stream"
const ENDSTREAM = [0x65, 0x6e, 0x64, 0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]; // "endstream"

/** bytes[at] 이 "/" 인 이름을 limit 앞까지 읽는다. 끝 위치와 /Encrypt 키인지 */
function readName(bytes: Uint8Array, at: number, limit: number): { end: number; key: boolean } {
  let j = at + 1;
  let name = "";
  while (j < limit) {
    const c = bytes[j] ?? 0;
    if (isWhite(c) || isDelimiter(c)) break;
    const hi = c === HASH ? hexValue(bytes[j + 1]) : -1;
    const lo = c === HASH ? hexValue(bytes[j + 2]) : -1;
    if (hi >= 0 && lo >= 0 && j + 2 < limit) {
      name += String.fromCharCode(hi * 16 + lo);
      j += 3;
    } else {
      name += String.fromCharCode(c);
      j += 1;
    }
    if (name.length > KEY.length + 16) break; // 이보다 긴 이름은 키가 아니다(남은 글자는 이름의 일부로 지나감)
  }
  while (j < limit && !isWhite(bytes[j] ?? 0) && !isDelimiter(bytes[j] ?? 0)) j++;
  const key = name.startsWith(KEY) && /^\d*$/.test(name.slice(KEY.length));
  return { end: j, key };
}

/** [from, to) 안의 이름 가운데 /Encrypt 키가 있는가(문자열 상태와 상관없이) */
function rawHasKey(bytes: Uint8Array, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    if (bytes[i] !== SLASH) continue;
    const r = readName(bytes, i, to);
    if (r.key) return true;
    i = r.end - 1;
  }
  return false;
}

/** [from, to) 에 `<`·`>`·`)` 가 없는가 — 건너뛰어도 진짜 키를 숨길 수 없는 구간 */
function isInert(bytes: Uint8Array, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const c = bytes[i];
    if (c === LT || c === GT || c === PAREN_CLOSE) return false;
  }
  return true;
}

const matchesAt = (bytes: Uint8Array, at: number, word: readonly number[]) => word.every((b, k) => bytes[at + k] === b);

function indexOfWord(bytes: Uint8Array, word: readonly number[], from: number): number {
  for (let i = bytes.indexOf(word[0] ?? 0, from); i >= 0; i = bytes.indexOf(word[0] ?? 0, i + 1)) {
    if (matchesAt(bytes, i, word)) return i;
  }
  return -1;
}

/** at 에서 스트림 본문이 시작하는가: 앞이 (공백류를 건너) `>>`, 뒤가 줄바꿈인 "stream". 본문 시작 위치 또는 -1 */
function streamBodyStart(bytes: Uint8Array, at: number): number {
  if (!matchesAt(bytes, at, STREAM)) return -1;
  let k = at - 1;
  while (k >= 0 && isWhite(bytes[k] ?? 0)) k--;
  if (k < 1 || bytes[k] !== GT || bytes[k - 1] !== GT) return -1;
  const after = at + STREAM.length;
  if (bytes[after] === CR) return bytes[after + 1] === LF ? after + 2 : after + 1;
  return bytes[after] === LF ? after + 1 : -1;
}

/** 줄 끝(CR 또는 LF) 위치. 없으면 길이 */
function lineEnd(bytes: Uint8Array, from: number): number {
  for (let i = from; i < bytes.length; i++) if (bytes[i] === LF || bytes[i] === CR) return i;
  return bytes.length;
}

/**
 * 파일에 /Encrypt 키 언급이 있으면 참. 확실히 키가 될 수 없는 문자열 밖 주석·스트림 본문의 글자만 빼고 센다(위 머리 주석).
 * 틀리게 참이 되면 보기 전용으로 열릴 뿐 암호가 사라지지 않는다. 틀리게 거짓이 되면 암호 문서가 편집 가능으로 열릴 수 있으므로
 * 애매하면 늘 참 쪽이다(최종 수정 재검토 R2-1).
 */
export function mentionsEncryptKey(bytes: Uint8Array): boolean {
  const n = bytes.length;
  let depth = 0; // 리터럴 문자열 중첩
  let hex = false;
  let i = 0;
  while (i < n) {
    const c = bytes[i] ?? 0;
    if (c === SLASH) {
      const r = readName(bytes, i, n);
      if (r.key) return true;
      i = r.end;
      continue;
    }
    if (depth > 0) {
      if (c === BACKSLASH) {
        const d = bytes[i + 1];
        i += d === PAREN_OPEN || d === PAREN_CLOSE || d === BACKSLASH ? 2 : 1;
        continue;
      }
      if (c === PAREN_OPEN) depth++;
      else if (c === PAREN_CLOSE) depth--;
      i++;
      continue;
    }
    if (hex) {
      if (c === GT) hex = false;
      i++;
      continue;
    }
    if (c === PAREN_OPEN) {
      depth = 1;
      i++;
      continue;
    }
    if (c === LT) {
      if (bytes[i + 1] === LT) i += 2;
      else {
        hex = true;
        i++;
      }
      continue;
    }
    if (c === PERCENT) {
      const end = lineEnd(bytes, i + 1);
      if (!isInert(bytes, i + 1, end) && rawHasKey(bytes, i + 1, end)) return true;
      i = end;
      continue;
    }
    if (c === 0x73) {
      const body = streamBodyStart(bytes, i);
      if (body >= 0) {
        const end = indexOfWord(bytes, ENDSTREAM, body);
        if (end < 0) return rawHasKey(bytes, body, n);
        if (!isInert(bytes, body, end) && rawHasKey(bytes, body, end)) return true;
        i = end + ENDSTREAM.length;
        continue;
      }
    }
    i++;
  }
  return false;
}
