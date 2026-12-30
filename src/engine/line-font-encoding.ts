// 단순 폰트의 기본 인코딩 고르기 — 설치본 PDF.js(pdfjs-dist 6.5.438 build/pdf.worker.mjs 의 PartialEvaluator.extractDataStructures,
// 36749~36836행, 그리고 기술자가 없을 때 Flags 를 꾸미는 translateFont 37335~37348행)를 옮겼다. PDF.js 가 폰트 프로그램을 읽어야 아는 경우와
// 기호 폰트를 MacRoman 으로 짐작하는 경우는 "모름"(null)으로 둔다 — 틀리게 읽느니 못 읽는다.
//
// | 경우                                                        | PDF.js                         | 여기                      |
// |-------------------------------------------------------------|--------------------------------|---------------------------|
// | 이름(/Encoding 또는 /BaseEncoding)이 MacRoman·MacExpert·WinAnsi | 그 이름                        | 같다                      |
// | 그 밖의 이름(Standard·Symbol 등)                             | 이름을 버리고 아래 기본값       | 같다                      |
// | 이름 있음 + 내장 안 됨 + 이름이 기호 폰트 목록(Symbol 등)       | 이름을 버리고 아래 기본값       | 같다                      |
// | WinAnsi + 내장 안 됨 + 중국어 폰트 이름 열 가지                | GBK-EUC-H 합성 폰트로 바꿔 읽음 | "composite"(읽지 못함)    |
// | Type3, 이름 없음                                             | Standard 등                    | 모름(Differences 만)      |
// | TrueType, Symbolic(4)·Nonsymbolic(32) 둘 다 + Differences 있음 | 기호 아님으로 본다             | 같다                      |
// | 기호(4) 또는 이름이 기호 폰트 목록, 내장 안 됨, 이름에 Symbol    | SymbolSetEncoding              | 같다                      |
// | 〃 이름에 Dingbats                                           | ZapfDingbatsEncoding           | 같다                      |
// | 〃 이름에 Wingdings                                          | WinAnsiEncoding                | 모름(그림 글자를 글자로 읽지 않는다) |
// | 〃 그 밖, 또는 내장됨                                         | MacRomanEncoding               | 모름                      |
// | TrueType, 기호 아님, Nonsymbolic(32) 없음                      | WinAnsiEncoding                | 같다                      |
// | TrueType, 기호 아님, Nonsymbolic(32) 있음                      | StandardEncoding               | 같다                      |
// | Type1 계열, 기호 아님, 내장 안 됨                              | StandardEncoding               | 같다                      |
// | Type1 계열, 기호 아님, 내장됨                                  | Standard(그 뒤 폰트 프로그램의 인코딩) | 모름                |
//
// 폰트 이름은 PDF.js 와 같이 기술자가 있으면 /FontName(없거나 /BaseFont 와 다르면 /BaseFont 일 수도 있다 — PDF.js 는 알려진 폰트
// 이름표로 고른다), 기술자가 없으면 /BaseFont 의 쉼표·밑줄을 하이픈으로 바꾸고 공백을 뺀 것. 후보가 둘이고 결과가 갈리면 모름.
// 기술자가 없으면 PDF.js 처럼 Flags 를 꾸민다: 하이픈 앞 이름이 기호 폰트 목록에 있으면 Symbolic, 아니면 Nonsymbolic.
import type { EncodingName } from "./font-tables.ts";

const NAMED = new Set(["MacRomanEncoding", "MacExpertEncoding", "WinAnsiEncoding"]);
/** PDF.js getSymbolsFonts(18355행) */
const SYMBOLS_FONTS = new Set(["Dingbats", "Symbol", "ZapfDingbats", "Wingdings", "Wingdings-Bold", "Wingdings-Regular"]);
/** PDF.js 가 GBK 합성 폰트로 바꿔 읽는 이름(36789행, latin1 바이트 그대로) */
const CHINESE = ["\xCB\xCE\xCC\xE5", "\xBA\xDA\xCC\xE5", "\xBF\xAC\xCC\xE5", "\xB7\xC2\xCB\xCE", "\xBF\xAC\xCC\xE5_GB2312", "\xB7\xC2\xCB\xCE_GB2312", "\xC1\xA5\xCA\xE9", "\xD0\xC2\xCB\xCE", "\xB7\xC2\xCB\xCE\xCC\xE5", "\xD0\xA1\xB1\xEA\xCB\xCE"];
const SYMBOLIC = 4;
const NONSYMBOLIC = 32;

export interface EncodingFacts {
  /** /Subtype 이름 */
  readonly subtype: string | undefined;
  readonly embedded: boolean;
  /** 기술자가 있는가(없으면 Flags 를 꾸민다) */
  readonly hasDescriptor: boolean;
  /** 기술자의 /Flags(정수가 아니면 0) */
  readonly flags: number;
  /** 기술자의 /FontName */
  readonly fontName: string | undefined;
  readonly baseFont: string | undefined;
  /** /Encoding 이름 또는 /Encoding 사전의 /BaseEncoding 이름 */
  readonly encodingName: string | undefined;
  readonly hasDifferences: boolean;
  /** /FontName·/BaseFont 가 있는데 이름 객체가 아니다 — 이름에 기대는 갈래는 모름 */
  readonly namesBroken?: boolean;
}

/** 고른 기본 인코딩. null 은 모름, "composite" 는 PDF.js 가 합성 폰트로 바꿔 읽는 경우(1바이트로 읽으면 틀린다) */
export type BaseEncoding = EncodingName | null | "composite";

export const normalizeFontName = (name: string): string => name.replaceAll(/[,_]/g, "-").replaceAll(/\s/g, "");

function pick(f: EncodingFacts, name: string, flags: number): BaseEncoding {
  const nonEmbedded = !f.embedded;
  const symbolsName = SYMBOLS_FONTS.has(name);
  let base = f.encodingName !== undefined && NAMED.has(f.encodingName) ? f.encodingName : null;
  if (base !== null && nonEmbedded && symbolsName) base = null;
  if (base === "WinAnsiEncoding" && nonEmbedded && CHINESE.includes(name)) return "composite";
  if (base !== null) return base as EncodingName;
  if (f.subtype === "Type3") return null;
  const trueType = f.subtype === "TrueType";
  const nonsymbolic = (flags & NONSYMBOLIC) !== 0;
  let symbolic = (flags & SYMBOLIC) !== 0;
  if (trueType && symbolic && nonsymbolic && f.hasDifferences) symbolic = false;
  if (symbolic || symbolsName) {
    if (!nonEmbedded) return null;
    if (/Symbol/i.test(name)) return "SymbolSetEncoding";
    if (/Dingbats/i.test(name)) return "ZapfDingbatsEncoding";
    return null;
  }
  if (trueType) return nonsymbolic ? "StandardEncoding" : "WinAnsiEncoding";
  return nonEmbedded ? "StandardEncoding" : null;
}

/** 폰트 이름 후보(PDF.js 의 properties.name 이 될 수 있는 것) */
function nameCandidates(f: EncodingFacts, described: boolean): string[] {
  if (!described) return f.baseFont === undefined ? [] : [normalizeFontName(f.baseFont)];
  const names = [...new Set([f.fontName, f.baseFont].filter((n): n is string => n !== undefined))];
  // Type3 에 이름이 없으면 PDF.js 는 "Type3" 을 이름으로 쓴다
  return names.length === 0 && f.subtype === "Type3" ? ["Type3"] : names;
}

/** 이름을 알 수 없을 때 넣어 보는 이름들 — 결과가 이름에 따라 갈리면 모름(기호 목록·Symbol·Dingbats·Wingdings·중국어·보통 이름) */
const PROBE_NAMES = ["Symbol", "ZapfDingbats", "Wingdings", "Dingbats", CHINESE[0]!, "Helvetica"];

export function baseEncoding(f: EncodingFacts): BaseEncoding {
  // Type3 은 기술자가 없어도 PDF.js 가 빈 기술자(Flags 0)로 본다 — Flags 를 꾸미는 것은 단순 폰트뿐
  const described = f.hasDescriptor || f.subtype === "Type3";
  // 기술자가 없는데 /BaseFont 가 이름이 아니면 PDF.js 는 폰트를 읽지 못한다("Base font is not specified")
  if (!described && f.baseFont === undefined) return null;
  const names = nameCandidates(f, described);
  if (f.namesBroken === true) names.push(...PROBE_NAMES);
  if (names.length === 0) return null;
  const results = names.map((name) => {
    const flags = described ? f.flags : SYMBOLS_FONTS.has(name.split("-", 1)[0]!) ? SYMBOLIC : NONSYMBOLIC;
    return pick(f, name, flags);
  });
  return results.every((r) => r === results[0]) ? results[0]! : null;
}
