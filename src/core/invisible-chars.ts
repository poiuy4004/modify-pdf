// 파일 이름 등에서 지울 "보이지 않는 글자". 내려받을 이름(download-name.ts)과 문장에 넣을 이름(display-name.ts)이 함께 쓴다.
//  - 제어 문자(C0·DEL·C1)
//  - 방향 제어 문자(U+202A–202E, U+2066–2069, U+200E·200F, U+061C) — "보고서" + U+202E + "fdp.exe" 처럼 이름 표시를 속인다
//  - 폭 없는 문자(U+200B·200D·2060·FEFF), 줄·문단 구분자(U+2028·2029), 소프트 하이픈(U+00AD), 몽골 모음 구분자(U+180E)
// U+200C(ZWNJ)는 지우지 않는다 — 페르시아어·인도계 문자의 철자에 쓰인다.

const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200d-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

export function removeInvisible(s: string): string {
  return s.replace(INVISIBLE, "");
}
