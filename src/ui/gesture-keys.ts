// 포인터 조작(끌기·도형 그리기) 중의 키(3단계 과제 12 수정 1회차 — 검토 I1). 개체 층(useObjectPointer)과 넣기 도구(tool-pointer)가 함께 쓴다.
//  - 조작 중 Esc 와 실행 취소·다시 실행(⌘/Ctrl+Z, ⇧⌘/Ctrl+Z, Ctrl/⌘+Y)은 그 조작만 취소한다 — 가로채기 단계에서 받아 전역 단축키로
//    넘기지 않는다. 넘기면 끌기 취소에 더해 그 앞의 편집(보이지 않는 것)까지 되돌아간다.
//    수정 키는 플랫폼을 가리지 않고 받는다(조작 중에는 어느 쪽이든 실행 취소로 읽는 편이 안전하다).
//  - 취소를 읽는 문구(Esc·실행 취소로 사용자가 취소했을 때만 — 창 흐려짐·포인터 취소·상태 바뀜은 사용자가 고른 일이 아니라 읽지 않는다).
import { matchShortcut, type KeyLike } from "../app/shortcuts.ts";
import type { DragKind } from "../core/object-drag.ts";

/** 넣기 도구·글 골라 칠하기가 받지 않는 누르기 대상(단추·입력란·창 — 도구 틀과 mark-select 가 함께 쓴다, 과제 16 검토 Minor 6) */
export const GESTURE_SKIP = "button, a, input, textarea, select, [data-object-layer-skip]";

/** 조작 중 이 키를 누르면 조작만 취소한다 */
export function cancelsGesture(e: KeyLike): boolean {
  if (e.key === "Escape") return !e.ctrlKey && !e.metaKey && !e.altKey;
  const action = matchShortcut(e, "mac") ?? matchShortcut(e, "other");
  return action === "undo" || action === "redo";
}

const DRAG_CANCEL_TEXT: Readonly<Record<DragKind["kind"], string | null>> = {
  move: "옮기기를 취소했습니다",
  resize: "크기 바꾸기를 취소했습니다",
  rotate: "돌리기를 취소했습니다",
  "line-end": "선 끝 옮기기를 취소했습니다",
  marquee: null, // 영역 고르기는 바뀐 것이 없다(사각형이 걷힌다)
};

/** 끌기 취소의 낭독 문구(끌기 종류마다). 읽지 않으면 null */
export function dragCancelText(kind: DragKind["kind"]): string | null {
  return DRAG_CANCEL_TEXT[kind];
}

/** 넣기 도구(도형·선·그리기)로 그리는 중 취소 */
export const DRAW_CANCEL_TEXT = "그리기를 취소했습니다";
