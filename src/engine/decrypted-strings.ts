// 암호 문서를 읽을 때 푼 리터럴 문자열을 PDF 문법에 맞는 꼴로 고쳐 둔다(엔진 고침 5 — @cantoo/pdf-lib 2.11.1 결함 우회).
//
// 결함(설치본 소스로 확인 — core/parser/PDFObjectParser.js parseString, core/objects/PDFString.js):
//  - PDFString 의 값은 "괄호 안에 적힌 글 그대로"(탈출 포함)이다. asBytes() 가 \( \) \\ \ddd 등을 풀어 바이트를 내고, 쓰기는 값을
//    `(값)` 으로 그대로 적는다.
//  - 그런데 암호 문서를 풀어 읽을 때(cryptoFactory 가 있고 간접 객체 안일 때) parseString 은 푼 바이트를 탈출 없이 그 값으로 둔다.
//    그래서 푼 값에 괄호 하나·역빗금·CR 이 있으면 다시 쓴 파일의 문자열이 끝나지 않거나(Unterminated string) 뒤 객체까지 먹고,
//    역빗금 뒤 글자는 다른 바이트로 읽힌다. 16진 문자열(parseHexString)은 16진으로 다시 적어 문제가 없다.
//  - 이 값은 정규화본(화면)과 저장본에 같이 실린다. 1단계부터 있던 결함이다(같은 pdf-lib 읽기).
//  - pdf-lib 가 암호를 건 파일(arxiv 재현)은 문자열이 평문으로 남아 있어(encrypt-strings.ts) 그것을 "푼" 값이 거의 무작위 바이트라
//    거의 모든 문자열에서 깨진다. 규격대로 건 파일(LibreOffice 등)도 푼 값에 괄호 하나·역빗금이 있으면 깨진다(URL·UTF-16 한글 등).
//
// 우회: PDFDocument.load 가 부르는 PDFParser.forBytesWithOptions(공개 정적 속성 — parse-watch.ts 와 같은 자리)를 감싸, 푼다는 인자
// (cryptoFactory)를 받은 파서에만 parseString 을 덧씌운다. 원래 parseString 이 푼 문자열(cryptoFactory 가 있고 ref 가 있을 때 —
// 설치본이 푸는 조건 그대로)의 값을 탈출한 꼴로 바꾼다. 바이트는 그대로이고 PDFString 형도 그대로다(엔진의 instanceof 검사가 같다).
// 객체 스트림 안 문자열(PDFObjectStreamParser — cryptoFactory 없음)과 16진 문자열은 손대지 않는다.
// 갈고리가 실제로 걸렸는지(엔진 마무리 — fix5 검토 Minor 4): 고친 파서의 문서(context)를 기억해 두고, 풀어 읽은 문서가 그 문서가 아니면
// (load 가 forBytesWithOptions 를 거치지 않게 바뀐 설치본) 읽기를 멈춘다(load.ts). 파서 단위로 보므로 문자열이 없는 문서도 거짓 오류가 없다.
import { PDFContext, PDFParser, PDFString } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";

/** 바이트(한 글자 = 한 바이트)를 리터럴 문자열 안에 적는 꼴로: \ ( ) 와 줄바꿈(CR·LF — 읽는 쪽이 CR LF 를 LF 하나로 바꾼다)만 탈출 */
export function escapeLiteral(raw: string): string {
  return raw.replace(/[\\()\r\n]/g, (c) => (c === "\r" ? "\\r" : c === "\n" ? "\\n" : "\\" + c));
}

interface StringParser {
  cryptoFactory?: unknown;
  context?: unknown;
  parseString(ref?: PDFRef): PDFString;
}

let installed: boolean | null = null;
/** 고친 파서(푸는 읽기)가 채운 문서들 */
const fixedContexts = new WeakSet<PDFContext>();

/** 이 문서를 고친 파서가 읽었는가(풀어 읽은 문서에서 거짓이면 갈고리가 걸리지 않은 것이다) */
export const readByFixedParser = (ctx: PDFContext): boolean => fixedContexts.has(ctx);

/**
 * PDFParser.forBytesWithOptions 를 한 번만 감싼다. 감싸지 못하면 false(부르는 쪽이 암호 문서 읽기를 멈춘다).
 * 푼다는 인자를 받은 파서에 parseString 이 없으면(설치본 모양이 다름) 그 읽기를 던져 멈춘다.
 */
export function installDecryptedStringFix(): boolean {
  if (installed !== null) return installed;
  const original = PDFParser.forBytesWithOptions;
  if (typeof original !== "function") return (installed = false);
  PDFParser.forBytesWithOptions = (...args: Parameters<typeof original>) => {
    const parser = original(...args);
    if (args[5] !== undefined) fixParser(parser as unknown as StringParser);
    return parser;
  };
  return (installed = true);
}

function fixParser(parser: StringParser): void {
  const parseString = parser.parseString;
  if (typeof parseString !== "function" || !(parser.context instanceof PDFContext)) {
    throw new Error("pdf-lib 파서의 모양이 달라 암호 문서의 문자열을 바로잡을 수 없습니다");
  }
  fixedContexts.add(parser.context);
  parser.parseString = function (this: StringParser, ref?: PDFRef): PDFString {
    const s = parseString.call(this, ref);
    return this.cryptoFactory && ref ? PDFString.of(escapeLiteral(s.asString())) : s;
  };
}
