// 글자 알림 문구(과제 15 가 정함): 텍스트 상자(TextEditor)와 글자 서명(SignatureText — 과제 17 수정 1회차)이 함께 쓴다.
import { MAX_SIGNATURE_CHARS } from "../core/limits.ts";

/** 글자 서명 60자 상한으로 자름 — 서명 창과 쪽 위에서 글자 서명을 고칠 때(과제 17 수정 2회차) */
export const SIGNATURE_CLIPPED_TEXT = `서명은 ${MAX_SIGNATURE_CHARS}자까지 — 넘는 부분은 넣지 않았습니다`;
export const missingNoteText = (n: number): string => `보유 글꼴에 없는 글자 ${n}자는 네모로 찍힙니다`;
/** 대체 글꼴로 찍을 글자(덧붙임 A9 — 과제 15 가 정한 문구, 저장 알림 text-fallback 과 같은 어조) */
export const fallbackNoteText = (n: number): string => `고른 글꼴에 없는 글자 ${n}자는 본고딕 보통으로 찍힙니다`;
