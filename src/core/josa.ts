// 목적격 조사 을/를을 앞말의 끝소리로 고른다(과제 13 검토 Minor 4). 파일 이름처럼 끝이 영문자·숫자일 수 있어 그 읽는 소리
// (알파벳·숫자 이름)로 받침을 판단한다: 영문자 l·m·n(엘·엠·엔), 숫자 0·1·3·6·7·8(영·일·삼·육·칠·팔)은 받침이 있다.
// 끝의 닫는 괄호·따옴표·공백은 건너뛴다. 소리를 알 수 없는 끝(기호·한자·이모지 등)은 「을(를)」로 둔다.
// 이 편집기가 만드는 파일의 확장자는 낱자가 아니라 읽는 말로 본다: .zip 은 「집」(받침 있음), .pdf 는 「피디에프」(받침 없음)
// — 최종 검토 Minor 7(「…-나누기.zip를」).

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const CLOSERS = /[\s)\]}」』"'”’〉》]/u;
const LATIN_WITH_FINAL = new Set(["l", "m", "n"]);
const DIGIT_WITH_FINAL = new Set(["0", "1", "3", "6", "7", "8"]);

/** 확장자를 읽는 말의 받침(낱자로 읽지 않는 것만) */
const EXTENSION_FINAL: Readonly<Record<string, boolean>> = { zip: true, pdf: false };

/** 끝소리에 받침이 있으면 true, 없으면 false, 알 수 없으면 null */
function hasFinal(word: string): boolean | null {
  const ext = /\.([a-z]+)$/iu.exec(word)?.[1]?.toLowerCase();
  if (ext !== undefined && Object.hasOwn(EXTENSION_FINAL, ext)) return EXTENSION_FINAL[ext]!;
  const chars = [...word];
  let i = chars.length - 1;
  while (i >= 0 && CLOSERS.test(chars[i]!)) i--;
  const last = chars[i];
  if (last === undefined) return null;
  const code = last.codePointAt(0)!;
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) return (code - HANGUL_FIRST) % 28 !== 0;
  if (/^[a-z]$/iu.test(last)) return LATIN_WITH_FINAL.has(last.toLowerCase());
  if (/^[0-9]$/u.test(last)) return DIGIT_WITH_FINAL.has(last);
  return null;
}

/** word 뒤에 을/를을 붙인다(띄우지 않는다). 소리를 알 수 없으면 「을(를)」 */
export function withObjectParticle(word: string): string {
  const final = hasFinal(word);
  return `${word}${final === null ? "을(를)" : final ? "을" : "를"}`;
}
