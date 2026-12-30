// 글꼴 이름 접기·보유 글꼴 후보·대체 고르기(4단계 C D16). 순수 함수 — 이름 문자열만 본다.
import type { FontKey } from "./objects.ts";
import { OWNED_FONT_NAMES } from "./owned-font-names.ts";

/** 대체를 고르는 데 필요한 조각 정보(FontSlot 의 일부 — core 가 engine 을 가져오지 않도록 구조만 적는다) */
export interface FallbackSlot {
  readonly baseName: string;
  readonly serif: boolean | null;
  readonly bold: boolean | null;
}

const TAG = /^[A-Z]{6}\+/;
const HEX_ESCAPE = /#([0-9A-Fa-f]{2})/g;
const SEPARATORS = /[\s\-_,]/g; // 내장되지 않은 TrueType 이름은 `Arial,Bold` 꼴이다(PDF 9.6.3)
const BOLD_WORDS = ["bold", "heavy", "black"]; // ExtraBold·SemiBold 도 "bold" 를 품는다
// 가족 이름 뒤에 남은 부분이 굵기·기울기 낱말뿐일 때만 앞부분 일치로 본다(BatangChe·ArialNarrow 같은 별개 가족을 거른다 — 조정자 판정, D16)
const STYLE_REST = /^(?:regular|normal|book|roman|plain|medium|(?:semi|demi|extra|ultra)?bold|heavy|black|(?:semi|demi|extra|ultra)?light|thin|hairline|italic|oblique|mt|ps)*$/;
const SANS_WORDS = ["gothic", "dotum", "gulim", "sans", "malgun"];
const SERIF_WORDS = ["serif", "myeongjo", "myungjo", "batang", "mincho", "song", "ming", "times", "명조", "바탕"]; // 명조 낱말은 여기 한 곳에만 둔다
const CANDIDATE_KEYS: readonly FontKey[] = ["sans-400", "sans-700", "serif-400", "serif-700"]; // 나눔펜글씨는 후보도 대체도 아니다

/** PDF 이름의 #xx 를 풀고 꼬리표(ABCDEF+)를 빼고 공백·하이픈·밑줄을 지워 소문자로 */
export function foldName(name: string): string {
  const raw = name.replace(HEX_ESCAPE, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  return raw.replace(TAG, "").replace(SEPARATORS, "").toLowerCase();
}

/** 조각 이름이 names 의 어느 하나와 접은 값이 같거나, 그 이름 뒤에 굵기·기울기 낱말만 더 붙은 것인가 */
export function sameFontName(slotBaseName: string, names: readonly string[]): boolean {
  const folded = foldName(slotBaseName);
  if (folded === "") return false;
  return names.some((n) => {
    const f = foldName(n);
    return f !== "" && folded.startsWith(f) && STYLE_REST.test(folded.slice(f.length));
  });
}

const hasWord = (folded: string, words: readonly string[]): boolean => words.some((w) => folded.includes(w));
const ownedNames = (k: FontKey): string[] => {
  const o = OWNED_FONT_NAMES[k];
  return [o.psName, o.fullName, ...o.familyNames];
};

/** 이름이 맞는 보유 글꼴(sans/serif × 400/700). 굵기(조각의 꼴 정보 bold, 없으면 이름)에 맞는 것을 앞에 둔다 */
export function ownedCandidates(slotBaseName: string, slotBold: boolean | null = null): readonly FontKey[] {
  const hits = CANDIDATE_KEYS.filter((k) => sameFontName(slotBaseName, ownedNames(k)));
  const bold = slotBold ?? hasWord(foldName(slotBaseName), BOLD_WORDS);
  return [...hits.filter((k) => k.endsWith("700") === bold), ...hits.filter((k) => k.endsWith("700") !== bold)];
}

const serifFolded = (folded: string): boolean => !hasWord(folded, SANS_WORDS) && hasWord(folded, SERIF_WORDS);

/** 이름으로 본 명조 여부(고딕 낱말이 먼저 — sansserif 는 고딕). 대체 글꼴과 입력 칸 글꼴(line-font-pick)이 같은 낱말 목록을 쓴다(과제 11 수정 1) */
export const serifByName = (name: string): boolean => serifFolded(foldName(name));

/** 대체 글꼴: 명조·고딕 × 보통·굵게. Serif 플래그가 참이면 명조, 아니면 이름(고딕 낱말 먼저 — sansserif 는 고딕), 모르면 sans-400.
 *  플래그가 거짓이어도 이름을 본다: pdf-lib 부분 글꼴은 Serif 비트를 싣지 않는다(과제 11b) */
export function fallbackFor(slot: FallbackSlot): FontKey {
  const folded = foldName(slot.baseName);
  const serif = slot.serif === true || serifFolded(folded);
  const bold = slot.bold ?? hasWord(folded, BOLD_WORDS);
  return `${serif ? "serif" : "sans"}-${bold ? 700 : 400}`;
}
