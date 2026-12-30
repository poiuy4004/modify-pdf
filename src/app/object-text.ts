// 개체 편집의 화면 문구(3단계 과제 10): 상태 알림(넣기·지우기·바꾸기·순서·붙여넣기·복제·복사·잘라내기), 롤백 알림, 막힌 이유.
// 하나를 건드리면 그 개체의 이름(objectLabel), 여럿이면 개수로 말한다.
import type { ObjectVerb } from "../core/object-record.ts";
import { NO_DOC_REASON } from "./edit-text.ts";

export const OBJECT_VIEW_ONLY_REASON = "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다";
export const OBJECT_INSERTING_REASON = "PDF 를 끼워 넣는 동안에는 내용을 넣거나 고칠 수 없습니다";
/** 2단계 문구 그대로 */
export const OBJECT_NO_DOC_REASON = NO_DOC_REASON;

type StatusWriter = { one: (name: string) => string; many: (n: number) => string };

// 바꾸기·순서의 여럿 문구는 계획에 없어 같은 어조로 정했다(과제 10 보고서)
const STATUS: Readonly<Record<ObjectVerb, StatusWriter>> = {
  add: { one: (name) => `넣었습니다: ${name}`, many: (n) => `개체 ${n}개를 넣었습니다` },
  remove: { one: (name) => `지웠습니다: ${name}`, many: (n) => `개체 ${n}개를 지웠습니다` },
  change: { one: (name) => `바꿨습니다: ${name}`, many: (n) => `개체 ${n}개를 바꿨습니다` },
  order: { one: (name) => `순서를 바꿨습니다: ${name}`, many: (n) => `개체 ${n}개의 순서를 바꿨습니다` },
  paste: { one: () => "개체 1개를 붙여넣었습니다", many: (n) => `개체 ${n}개를 붙여넣었습니다` },
};

/** 개체 편집 commit 의 상태 알림. labels: 건드린 개체의 이름(objectLabel) */
export function objectStatusText(verb: ObjectVerb, labels: readonly string[]): string {
  const w = STATUS[verb];
  return labels.length === 1 ? w.one(labels[0]!) : w.many(labels.length);
}

export function duplicateStatusText(n: number): string {
  return `개체 ${n}개를 복제했습니다`;
}

export function copyStatusText(n: number): string {
  return `개체 ${n}개를 복사했습니다`;
}

/** 잘라내기(이력은 지우기 한 칸): 한 문장 — 「잘라 냈습니다: 이름」, 여럿이면 개수(과제 12 검토 Minor 3) */
export function cutStatusText(labels: readonly string[]): string {
  return labels.length === 1 ? `잘라 냈습니다: ${labels[0]!}` : `개체 ${labels.length}개를 잘라 냈습니다`;
}

/**
 * 미리보기 롤백의 까닭 가운데 짐 오류(창고에 그림·글꼴이 없음 — MissingAssetError)의 문구. 저장 실패 문구("…결과 파일을 만들지
 * 못했습니다")는 미리보기 맥락에 맞지 않아 따로 둔다(과제 10 수정 1회차, 검토 Minor 2). 엔진 오류는 failureReason 그대로
 */
export const PREVIEW_MISSING_ASSET_REASON = "넣은 그림이나 글꼴을 찾지 못했습니다";

/** 미리보기를 만들지 못해 마지막 조작을 되돌렸다(설계 결정 20). reason: 2단계 failureReason 의 문구 또는 PREVIEW_MISSING_ASSET_REASON */
export function rollbackText(reason: string): string {
  return `미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. ${reason}`;
}

/**
 * 넣기가 거절됐다(objects.add 가 null — 막힌 까닭이 없는데 넣지 못함: 쪽 크기를 모르거나 값 검사 isPageObject 를 통과하지 못함).
 * 조용히 지나가지 않고 화면에 알린다(덧붙임 A9 — 과제 13 이 정한 문구)
 */
export function insertFailedText(label: string): string {
  return `넣지 못했습니다: ${label}. 이 쪽에 넣을 수 없는 값입니다`;
}
