import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import type { EditNotice } from "../app/app-store.ts";
import { EDIT_UNDO_BUTTON, splitNoticeName } from "../app/edit-text.ts";
import { useToastTimer } from "./useToastTimer.ts";
import "./button.css";
import "./EditToast.css";
import { WRITING_BLOCK_ATTR } from "./writing-gate.ts";

/** 편집 알림이 스스로 사라지기까지의 시간(계획 "스펙에 대한 질문" 8번) */
export const EDIT_TOAST_MS = 6000;

interface Props {
  notice: EditNotice | null;
  /** 시간이 다 됐다(edit-notice-dismiss 를 seq 와 함께 보낸다) */
  onDismiss: (seq: number) => void;
  onUndo: () => void;
  /** [실행 취소]로 버튼이 사라진 뒤 포커스를 받을 요소(되살아난 쪽의 썸네일) */
  focusAfterUndo: () => HTMLElement | null;
}

/**
 * 포인터가 올라가 있거나 포커스가 안에 있는가(그동안 시간을 세지 않는다). 포커스를 가진 [실행 취소]가 눌려 사라지면 브라우저가
 * blur 를 주지 않을 수 있어, 그릴 때마다 포커스가 정말 안에 있는지 다시 본다(아니면 풀어 시간이 다시 흐르게)
 */
function useHeld() {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  useLayoutEffect(() => {
    if (focus && !(ref.current?.contains(document.activeElement) ?? false)) setFocus(false);
  });
  const handlers = {
    ref,
    onPointerEnter: () => setHover(true),
    onPointerLeave: () => setHover(false),
    onFocus: () => setFocus(true),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
    },
  };
  return { held: hover || focus, handlers };
}

// 편집 결과 알림 줄(스펙 4.2): 문서 영역 아래 가운데에 떠서 쪽 배치를 밀지 않는다. 문구 + (되돌릴 수 있으면) [실행 취소].
// 다음 편집이 오면 새 문구로 바뀌고(seq) EDIT_TOAST_MS 뒤 사라진다 — 포인터가 올라가 있거나 포커스가 안에 있으면 세지 않는다.
// 사라져도 Ctrl/⌘+Z 는 된다. 읽어 주기는 앱의 상태 알림(useEditNoticeAnnouncement)이 하므로 이 요소는 라이브 영역이 아니다.
// 끼워 넣은 파일 이름은 <bdi>(방향이 다른 글자가 문구를 뒤섞지 않게) + 말줄임.
export function EditToast({ notice, onDismiss, onUndo, focusAfterUndo }: Props) {
  const { held, handlers } = useHeld();
  const seq = notice?.seq ?? null;
  const expire = useCallback(() => {
    if (seq !== null) onDismiss(seq);
  }, [seq, onDismiss]);
  useToastTimer(seq, EDIT_TOAST_MS, held, expire);
  if (notice === null) return null;
  const { name, rest } = splitNoticeName(notice.text, notice.fileName);
  const undo = () => {
    onUndo();
    requestAnimationFrame(() => focusAfterUndo()?.focus());
  };
  return (
    <div className="edit-toast" data-edit-toast="" {...handlers}>
      <p className="edit-toast__text">
        {name !== null && <bdi className="edit-toast__name">{name}</bdi>}
        {rest}
      </p>
      {notice.undoable && (
        <button type="button" className="btn edit-toast__undo" onClick={undo} {...{ [WRITING_BLOCK_ATTR]: "" }}>
          {EDIT_UNDO_BUTTON}
        </button>
      )}
    </div>
  );
}
