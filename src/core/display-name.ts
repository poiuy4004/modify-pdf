// 알림·이름표 같은 문장 안에 넣을 파일 이름. 보이지 않는 글자(방향 제어 문자 포함)를 빼서 문장이 뒤집히지 않게 하고,
// 너무 긴 이름은 가운데를 줄임표로 줄인다(앞은 이름을 알아보게, 뒤는 "_v3"·"(2)" 같은 구분과 확장자를 남기게).

import { removeInvisible } from "./invisible-chars.ts";

/**
 * 보일 이름의 상한(글자 묶음 수, 줄임표·확장자 포함).
 * 근거: 알림 문장의 나머지("의 쪽 12개를 8번째 자리에 넣었습니다")가 약 20자다. 좁은 화면(폭 360px, 글자 14px 안팎)에서
 * 한글은 한 줄에 20자 남짓 들어가므로 40자 이름이면 알림이 세 줄 안에 끝난다. 흔한 파일 이름(40자 이하)은 줄이지 않는다.
 */
export const MAX_DISPLAY_NAME_CHARS = 40;
const ELLIPSIS = "…";
// 확장자로 보는 꼴: 끝의 ".글자"(점·공백 없이 1~8자). 더 길면 확장자가 아니라 이름의 일부로 본다
const EXTENSION = /\.[^.\s]{1,8}$/u;

const segmenter = new Intl.Segmenter("ko", { granularity: "grapheme" });
const graphemes = (s: string) => Array.from(segmenter.segment(s), (part) => part.segment);

/** 문장에 넣을 파일 이름. 보이는 글자가 없으면 "" */
export function displayFileName(name: string): string {
  const clean = removeInvisible(name).normalize("NFC").trim();
  const all = graphemes(clean);
  if (all.length <= MAX_DISPLAY_NAME_CHARS) return clean;

  const extMatch = EXTENSION.exec(clean);
  const ext = extMatch !== null && extMatch.index > 0 ? extMatch[0] : "";
  const stem = graphemes(clean.slice(0, clean.length - ext.length));
  const budget = MAX_DISPLAY_NAME_CHARS - graphemes(ext).length - ELLIPSIS.length;
  const head = Math.ceil(budget / 2);
  const tail = budget - head;
  return stem.slice(0, head).join("") + ELLIPSIS + stem.slice(stem.length - tail).join("") + ext;
}
