// 공백 없이 붙은 연산자 낱말(`BDCq`·`qBT`·`ETQ`)을 PDF.js 렉서와 같은 규칙으로 나눈다 — 균형 세기(content-balance.ts) 전용.
// 앱의 미리보기·저장 그림은 PDF.js 이므로, 열린 것을 셀 때도 PDF.js 가 읽는 대로 읽어야 닫는 꼬리가 맞는다(검토 재검토 M1).
// 내용 토크나이저(content-lexer.ts readWord)는 공백·구분 문자까지를 한 낱말로 읽고, 2단계의 다른 코드도 그것을 쓰므로 거기는 바꾸지 않는다.
//
// 설치본 pdfjs-dist 6.5.438 `build/pdf.worker.mjs` 의 Lexer.getObj(낱말 읽기 끝부분)를 옮겼다:
//  - 첫 글자가 0x20 미만·0x7f 초과이고 다음 글자가 0x20..0x7f 이면 그 한 글자가 연산자다.
//  - 그 밖에는 글자를 하나씩 붙여 가다가, 지금까지 읽은 것이 아는 연산자(접두 포함)인데 한 글자를 더 붙이면 아는 것이 아니게 될 때 끊는다.
//  - 끊긴 뒤는 새 토큰으로 처음부터 다시 읽는다(숫자 글자로 시작하면 숫자).
// 아는 연산자 목록은 EvaluatorPreprocessor.opMap 의 열쇠(연산자와 null 로 적힌 접두 BM·BD·true·fa…·nu…)를 그대로 옮겼다.

const KNOWN: ReadonlySet<string> = new Set([
  "w", "J", "j", "M", "d", "ri", "i", "gs", "q", "Q", "cm", "m", "l", "c", "v", "y", "h", "re", "S", "s", "f", "F", "f*", "B", "B*",
  "b", "b*", "n", "W", "W*", "BT", "ET", "Tc", "Tw", "Tz", "TL", "Tf", "Tr", "Ts", "Td", "TD", "Tm", "T*", "Tj", "TJ", "'", "\"",
  "CS", "cs", "SC", "SCN", "sc", "scn", "G", "g", "RG", "rg", "K", "k", "sh", "BI", "ID", "EI", "Do", "MP", "DP", "BMC", "BDC",
  "EMC", "BX", "EX", "d0", "d1", // d0·d1(Type 3 글리프 폭)은 4단계 A 과제 4 에서 더함 — 빠져 있어 `d0` 이 `d` + 숫자로 갈려 null 이 됐다
  // 접두(값 null) — 더 긴 연산자로 이어질 수 있어 끊지 않는다
  "BM", "BD", "true", "fa", "fal", "fals", "false", "nu", "nul", "null",
]);

/** PDF.js 가 피연산자로 읽는 낱말 */
const VALUES: ReadonlySet<string> = new Set(["true", "false", "null"]);

/** 인라인 그림 연산자 — 붙은 낱말에서 나오면 인라인 그림 바이트를 다르게 읽게 되므로 셀 수 없다 */
const INLINE_IMAGE: ReadonlySet<string> = new Set(["BI", "ID", "EI"]);

const isNumberStart = (c: number): boolean => (c >= 0x30 && c <= 0x39) || c === 0x2b || c === 0x2d || c === 0x2e;

/** 낱말 안의 PDF.js 연산자 하나와 낱말 안 자리 */
export interface CommandPiece {
  readonly op: string;
  readonly at: number;
}

/** at 에서 시작하는 PDF.js 명령 토큰의 길이 */
function commandLength(word: string, at: number): number {
  const c = word.charCodeAt(at);
  if ((c < 0x20 || c > 0x7f) && at + 1 < word.length) {
    const next = word.charCodeAt(at + 1);
    if (next >= 0x20 && next <= 0x7f) return 1;
  }
  let end = at + 1;
  let found = KNOWN.has(word.slice(at, end));
  while (end < word.length) {
    const longer = word.slice(at, end + 1);
    if (found && !KNOWN.has(longer)) break;
    end++;
    found = KNOWN.has(longer);
  }
  return end - at;
}

/**
 * 토크나이저가 준 연산자 낱말을 PDF.js 처럼 나눈 연산자들(true·false·null 은 피연산자라 뺀다). 나뉘지 않으면 낱말 그대로 하나.
 * 나뉜 꼴이 PDF.js 와 같게 셀 수 없는 것 — 끊긴 뒤가 숫자 글자로 시작(PDF.js 의 숫자 읽기는 규칙이 달라 오류가 날 수 있다)하거나
 * 인라인 그림 연산자(BI·ID·EI)가 나옴 — 이면 null.
 */
export function splitLikePdfjs(word: string): CommandPiece[] | null {
  const first = commandLength(word, 0);
  if (first === word.length) return VALUES.has(word) ? [] : [{ op: word, at: 0 }];
  const out: CommandPiece[] = [];
  for (let at = 0; at < word.length; ) {
    if (at > 0 && isNumberStart(word.charCodeAt(at))) return null;
    const len = at === 0 ? first : commandLength(word, at);
    const op = word.slice(at, at + len);
    if (INLINE_IMAGE.has(op)) return null;
    if (!VALUES.has(op)) out.push({ op, at });
    at += len;
  }
  return out;
}
