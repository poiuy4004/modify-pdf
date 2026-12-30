// 텍스트 상자에 들어갈 글 거르기(3단계 과제 15 수정 1회차 M4·M5). 입력·붙여넣기·끝내기와 개체 이름(objects.ts)이 함께 쓴다.
//  - "\r\n"·"\r" → "\n", 탭 → 공백 하나(과제 7 줄 나눔 text-wrap.ts 와 같은 규칙).
//  - 지운다: 줄바꿈 밖의 C0 제어 문자·DEL·C1 제어 문자, 방향 제어 문자(U+200E·200F, U+202A–202E, U+2066–2069, U+061C) — 화면 읽기 이름과
//    찍는 글자를 속이거나(방향 뒤집기) 네모로 찍힌다.
//  - 지우지 않는다: ZWJ(U+200D)·ZWNJ(U+200C)·이체 선택자·결합 문자 — 이모지 묶음과 철자를 깨뜨린다(줄 나눔이 글자 단위로 다룬다).
//  - 길이 상한 MAX_TEXT_BOX_CHARS(limits.ts): 거른 뒤 길이로 세고, 넘으면 글자(grapheme)를 쪼개지 않는 자리에서 자른다.
import { graphemeSegmenter } from "./graphemes.ts";
import { MAX_LINE_CHARS, MAX_NOTE_CHARS, MAX_SIGNATURE_CHARS, MAX_TEXT_BOX_CHARS } from "./limits.ts";

const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g;

/**
 * 찍으면 아무것도 보이지 않는 글인가: 제어 문자를 지운 뒤 공백과 엔진이 찍지 않는 글자(Default_Ignorable — engine/text-layout.ts IGNORABLE:
 * 폭 0 글자·이체 선택자 등)뿐(최종 검토 A2.M10 — 전에는 trim() 이라 "\u200b" 만 든 보이지 않는 상자·서명이 생겼다)
 */
export function isBlankText(s: string): boolean {
  return /^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(stripControls(s));
}

/** 줄바꿈 정리·탭을 공백으로 바꾼 뒤 제어 문자와 방향 제어 문자를 지운다 */
export function stripControls(s: string): string {
  return s.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(CONTROLS, "");
}

/** max(UTF-16 단위)에서 글자(grapheme)를 쪼개지 않고 자른다. clipped = 잘랐다 */
function clipGraphemes(text: string, max: number): { readonly text: string; readonly clipped: boolean } {
  if (text.length <= max) return { text, clipped: false };
  let end = 0;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  return { text: text.slice(0, end), clipped: true };
}

/** 거르고 상한에서 자른다. clipped = 잘랐다(알릴 것) */
export function cleanBoxText(raw: string): { readonly text: string; readonly clipped: boolean } {
  return clipGraphemes(stripControls(raw), MAX_TEXT_BOX_CHARS);
}

/** 글자 서명(과제 17): 같은 걷기에 줄바꿈도 공백 하나로(한 줄), 상한 MAX_SIGNATURE_CHARS */
export function cleanSignatureText(raw: string): { readonly text: string; readonly clipped: boolean } {
  return clipGraphemes(stripControls(raw).replace(/\n/g, " "), MAX_SIGNATURE_CHARS);
}

/** 메모 글(과제 16 수정 1회차 — 검토 Minor 4): 텍스트 상자와 같은 걷기(줄바꿈은 남긴다)와 상한 MAX_NOTE_CHARS */
export function cleanNoteText(raw: string): { readonly text: string; readonly clipped: boolean } {
  return clipGraphemes(stripControls(raw), MAX_NOTE_CHARS);
}

/** 줄 입력 걸러내기: 줄바꿈·탭 → 공백 한 칸, 제어·방향 문자 빼기, MAX_LINE_CHARS 에서 자름(4단계 A — 서명과 같은 걷기, 한 줄) */
export function cleanLineText(raw: string): { readonly text: string; readonly clipped: boolean } {
  return clipGraphemes(stripControls(raw).replace(/\n/g, " "), MAX_LINE_CHARS);
}
