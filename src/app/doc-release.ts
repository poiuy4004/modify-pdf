// 문서를 닫거나 다른 파일로 바꾸기 전에 먼저 끼워 넣기를 멈춘다(과제 12, addenda). 넣는 중인 원본(PDF.js 문서·엔진 원본·쥔 파일)은
// 아직 sources 에 없어 열기 흐름의 release 가 모른다 — 넣기를 먼저 멈춰야 그 정리가 엔진 close 보다 앞서고, 늦게 끝난 넣기가 닫힌
// 문서를 건드리지 않는다. 순서는 doc-release.test.ts 가 고정한다. wire-app 이 파일 받기(file-intake)의 release·여는 중 취소에 쓴다.
import type { InsertFlow } from "./insert-flow.ts";
import type { OpenFlow } from "./open-flow.ts";

/**
 * 바꿔 열기를 시작하는 순간(새 파일을 받음 — 변경 경고 창보다 먼저) 넣기를 멈추고 진행 중인 열기를 버린다(과제 12 검토 Minor 4,
 * Ruling). 경고 창에서 [취소]해도 넣기는 멈춘 채다 — 이미 넣은 파일은 남는다. 멈춘 까닭은 넣기 안내로 알린다(과제 15 검토 A-1)
 */
export function abandonWithInsert(insert: Pick<InsertFlow, "cancel">, flow: Pick<OpenFlow, "abandon">): void {
  insert.cancel("replaced");
  flow.abandon();
}

/** 넣기를 멈춘 뒤 열린 문서를 놓는다 */
export function releaseWithInsert(insert: Pick<InsertFlow, "cancel">, flow: Pick<OpenFlow, "release">): void {
  insert.cancel();
  flow.release();
}

/** 넣기를 멈춘 뒤 여는 중인 열기를 취소한다(첫 화면으로) */
export function cancelOpenWithInsert(insert: Pick<InsertFlow, "cancel">, flow: Pick<OpenFlow, "cancel">): void {
  insert.cancel();
  flow.cancel();
}
