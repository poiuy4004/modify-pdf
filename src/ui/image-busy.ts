// 그림을 넣는 중의 키와 실행 취소 단추(과제 14 검토 I2 판정). 넣는 동안 자리 표시가 이미 보이므로 사용자에게 그림은 "들어간 것"이다 —
// 그때의 Esc·실행 취소·다시 실행(⌘/Ctrl+Z, ⇧⌘/Ctrl+Z, Ctrl/⌘+Y)과 [실행 취소]·[다시 실행] 단추는 넣기 취소로 읽는다(images.cancel —
// Esc·[취소]와 같은 길, "그림 넣기를 취소했습니다"를 한 번 읽는다). 이력(past·future)은 건드리지 않는다. 끄는 중 ⌘Z = 끌기 취소
// (gesture-keys.ts, 과제 12)와 같은 키 판정을 쓴다.
//  - 키는 가로채기 단계에서 받아 먹는다(이미 멈추는 중이어도 — 전역 실행 취소로 새지 않게). 글 입력 칸 안(text-entry.ts)의 키는
//    브라우저 글 되돌리기로 두고, 대화상자가 열려 있으면 그 창의 일이며, IME 조합 중·다른 곳이 처리한 키는 넘긴다.
//  - 단추는 막지 않고 넣기 취소로 동작하며 이름에 그 뜻을 붙인다(IMAGE_HISTORY_CANCEL_TEXT). 막으면(aria-disabled) 키와 단추의 뜻이
//    갈리고 사용자는 넣기를 멈출 길을 단추에서 찾지 못한다.
import type { ImageInsert } from "../app/image-insert.ts";
import type { KeyLike } from "../app/shortcuts.ts";
import type { EditActions } from "./edit-actions.ts";
import { cancelsGesture } from "./gesture-keys.ts";
import { isTextEntry } from "./text-entry.ts";

/** 넣는 중 [실행 취소]·[다시 실행] 단추 이름에 붙이는 뜻 */
export const IMAGE_HISTORY_CANCEL_TEXT = "그림 넣기를 취소합니다";

export interface BusyKeyEvent extends KeyLike {
  readonly defaultPrevented: boolean;
  readonly isComposing: boolean;
  readonly keyCode: number;
  readonly target: EventTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
}

/** 넣는 중 키 하나. 넣기 취소로 맡았으면(키를 먹었으면) 참 */
export function onImageBusyKey(e: BusyKeyEvent, images: Pick<ImageInsert, "cancel">, busy: boolean, dialog: boolean): boolean {
  if (!busy || e.defaultPrevented || e.isComposing || e.keyCode === 229 || dialog || isTextEntry(e.target) || !cancelsGesture(e)) return false;
  images.cancel(); // 이미 멈추는 중이면 거짓 — 알림은 한 번만
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/** 넣는 중이면 실행 취소·다시 실행을 넣기 취소로 바꾼 동작 묶음. 아니면 그대로 */
export function busyHistoryActions(actions: EditActions, busy: boolean, cancel: () => void): EditActions {
  return busy ? { ...actions, undo: cancel, redo: cancel } : actions;
}
