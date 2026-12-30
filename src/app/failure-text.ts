// 파일을 열 수 없는 이유의 문구. 오류 화면과, 문서가 열린 채 새 파일을 거절했을 때의 안내가 함께 쓴다.
// empty·not-pdf·read-failed 문구는 스펙이 정했다. damaged·undecryptable 은 과제 8 의 안내 문구와 어조를 맞췄다.
// damaged 는 PDF.js 도 열지 못한 파일이다(엔진만 못 연 파일은 보기 전용으로 연다).
import type { OpenFailure } from "./app-store.ts";

const MESSAGES: Record<OpenFailure, string> = {
  empty: "빈 파일입니다.",
  "not-pdf": "PDF 파일이 아닙니다.",
  "read-failed": "파일을 읽지 못했습니다.",
  damaged: "파일이 손상되어 열 수 없습니다.",
  undecryptable: "암호는 맞지만 내용을 풀 수 없는 파일입니다.",
  folder: "폴더는 열 수 없습니다. PDF 파일을 놓아 주세요.",
};

export function failureText(reason: OpenFailure): string {
  return MESSAGES[reason];
}

/** 문서가 열린 채 새 파일을 거절했을 때: 지금 문서는 그대로라는 것까지 알린다 */
export function rejectionText(rejected: { reason: OpenFailure; name: string }): string {
  // 파일 이름 뒤에 조사를 바로 붙이지 않는다(받침을 알 수 없어 "을(를)" 이 된다 — 최종 검토 F8)
  const who = rejected.name ? `${rejected.name} 파일을 열지 못했습니다. ` : "";
  return `${who}${failureText(rejected.reason)} 지금 문서는 그대로입니다.`;
}
