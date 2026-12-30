// 내려받을 파일 이름(과제 14). 변경 없음은 원래 이름, 변경 있음은 "이름-편집.pdf". 추출·나누기 이름(2단계 과제 13)도 같은 규칙.
// brief 규칙(확장자·못 쓰는 글자·빈 이름) 밖에, 저장이 깨지지 않게 다음을 더한다:
//  - 보이지 않는 글자를 지운다(_ 로 바꾸지 않는다 — 수정 1차 조정자 지시). 지우는 범위는 invisible-chars.ts
//    (제어 문자, 방향 제어 문자, 폭 없는 문자 등. U+200C(ZWNJ)는 남긴다 — 과제 14 Ruling).
//    한글 조합에 쓰이는 글자(첫가끝 자모, 채움 문자 U+115F·1160·3164·FFA0)는 이 범위 밖이라 그대로다. 단 이름이 채움 문자
//    (와 공백)뿐이면 보이는 글자가 없으므로 기본 이름으로 한다.
//    U+200D(ZWJ)는 이모지 이음에도 쓰여 가족 이모지(사람 이모지를 ZWJ 로 이은 것) 같은 이름은 낱 이모지로 갈라진다 — 받아들인다(표시만 달라지고 저장은 된다).
//  - NFC 로 모은다(macOS 의 파일 이름은 NFD 로 들어올 수 있다).
//  - 끝의 점·공백을 지운다(Windows 가 지워 버려 이름이 달라진다).
//  - 앞의 점(과 그 사이 공백)을 지운다(과제 15 검토 B-9 — macOS·Linux 에서 숨김 파일이 되어 ZIP 을 풀면 보이지 않는다).
//  - Windows 예약 이름(CON, PRN, AUX, NUL, COM1~9, LPT1~9 — 첫 점 앞 부분)은 앞에 _ 를 붙인다(붙인 뒤에 길이를 맞춘다).
//  - 대부분의 파일 시스템 한도인 UTF-8 255바이트를 넘으면 이름 줄기를 글자 단위로 잘라 "-편집"·".pdf" 를 지킨다.

import { removeInvisible } from "./invisible-chars.ts";

export const MAX_NAME_BYTES = 255;
const EXTENSION = ".pdf";
const EDITED_SUFFIX = "-편집";
const FALLBACK_STEM = "문서";

// 경로 구분자·Windows 금지 글자: _ 로 바꾼다
const FORBIDDEN = /[/\\:*?"<>|]/g;
// 한글 채움 문자(와 공백)뿐인 줄기: 보이는 글자가 없다
const FILLER_ONLY = /^[\u115f\u1160\u3164\uffa0\s]*$/u;
const emptyStem = (s: string) => FILLER_ONLY.test(s);
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const encoder = new TextEncoder();
const byteLength = (s: string) => encoder.encode(s).length;

function trimEnd(s: string): string {
  return s.replace(/[. ]+$/u, "");
}

/** 앞의 점·공백을 지운다(숨김 파일 이름이 되지 않게) */
function trimLeadingDots(s: string): string {
  return s.replace(/^[.\s]+/u, "");
}

/** budget 바이트 안에 드는 만큼 앞에서부터 글자(코드 포인트) 단위로 남긴다 */
function fitBytes(s: string, budget: number): string {
  if (byteLength(s) <= budget) return s;
  let out = "";
  let used = 0;
  for (const ch of s) {
    const size = byteLength(ch);
    if (used + size > budget) break;
    out += ch;
    used += size;
  }
  return out;
}

/** 원래 이름을 정리해 줄기(확장자 뺀 것)를 얻고, suffix(접미사+확장자)를 붙여 MAX_NAME_BYTES 안에 맞춘다 — 자르는 것은 줄기 쪽 */
function composeName(originalName: string, tail: string, extension: string): string {
  const clean = removeInvisible(originalName).normalize("NFC").replace(FORBIDDEN, "_").trim();
  const hasPdf = clean.toLowerCase().endsWith(EXTENSION);
  let stem = trimLeadingDots(trimEnd(hasPdf ? clean.slice(0, -EXTENSION.length) : clean).trim());
  if (emptyStem(stem)) stem = FALLBACK_STEM;
  const suffix = tail + extension;
  const budget = MAX_NAME_BYTES - byteLength(suffix);
  stem = trimEnd(fitBytes(stem, budget));
  if (emptyStem(stem)) stem = FALLBACK_STEM;
  const firstPart = (stem + tail).split(".")[0] ?? "";
  // 앞에 붙인 _ 1바이트만큼 줄기를 다시 맞춘다(그러지 않으면 256바이트가 된다)
  if (RESERVED.test(firstPart)) stem = `_${trimEnd(fitBytes(stem, budget - 1))}`;
  return stem + suffix;
}

export function downloadName(originalName: string, changed: boolean): string {
  return composeName(originalName, changed ? EDITED_SUFFIX : "", EXTENSION);
}

/** 추출(스펙 4.5): "원래이름-추출.pdf" */
export function extractName(originalName: string): string {
  return composeName(originalName, "-추출", EXTENSION);
}

/** 나누기 묶음(과제 15): "원래이름-나누기.zip" */
export function splitZipName(originalName: string): string {
  return composeName(originalName, "-나누기", ".zip");
}

/** 나누기 묶음 안의 파일(과제 15). index 는 1부터, 번호는 total 의 자릿수만큼 0 으로 채운다: "원래이름-03.pdf" */
export function splitEntryName(originalName: string, index: number, total: number): string {
  const digits = String(Math.max(1, Math.trunc(total))).length;
  return composeName(originalName, `-${String(Math.trunc(index)).padStart(digits, "0")}`, EXTENSION);
}
