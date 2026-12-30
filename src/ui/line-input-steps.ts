// 줄 입력 칸 글 받기(useLineDraftInput — 4단계 A 과제 13)의 판단을 순수 함수로(과제 13 수정 1 — 훅의 판단을 시험한다).
import { cleanLineText } from "../core/text-input.ts";
import type { LineDraft } from "./line-session.ts";

/** 거른 글을 초안에 넣을 patch: 글이 바뀌었을 때만, 끝내는 중이 아닐 때만. 거절·실패에서 글을 고치면 쓰는 중으로 돌아간다 */
export function commitPatch(d: LineDraft | null, text: string): { readonly text: string; readonly status: "editing" } | null {
  return d === null || d.status === "settling" || d.text === text ? null : { text, status: "editing" };
}

/**
 * 읽기 전용(끝내는 중)이면 "blocked"(받는 쪽이 기본 동작을 막는다 — 칸의 보이는 값이 바뀌지 않게, 과제 13 수정 2 N2).
 * 줄바꿈·탭이 든 붙여넣기(<input> 은 들어오는 줄바꿈을 지워 낱말이 붙는다 — 직접 받는다): 고른 자리 [start, end) 를 붙인 글로 바꾼
 * 값(거르기 전 — 받는 쪽이 cleanLineText 를 거친다)과 캐럿(붙인 글 끝의 거른 뒤 자리). 줄바꿈·탭이 없으면 null(브라우저 기본)
 */
export function pasteInsert(
  value: string, start: number, end: number, pasted: string, readOnly: boolean,
): { readonly next: string; readonly caret: number } | "blocked" | null {
  if (readOnly) return "blocked";
  if (!/[\r\n\t]/.test(pasted)) return null;
  const before = value.slice(0, start), next = before + pasted + value.slice(end);
  return { next, caret: Math.min(cleanLineText(before + pasted).text.length, cleanLineText(next).text.length) };
}

/**
 * 거른 글(cleanLineText)이 원래 줄 글을 거른 것과 같으면 원래 글을 돌려준다 — 탭 같은 걸러지는 글자가 든 줄을 같은 글로 되쓰면(쓰고 지우기)
 * 초안이 원래 글과 같아져 "그대로"(판정 없음·끝내면 그냥 닫힘)가 된다(과제 16 — 과제 15 가 넘긴 탭 줄). 실제로 고친 글은 거른 그대로다
 */
export function restoreOriginal(original: string, cleaned: string): string {
  return cleanLineText(original).text === cleaned ? original : cleaned;
}
