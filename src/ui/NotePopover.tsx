// 메모 창(3단계 과제 16, 스펙 4.6): 메모 아이콘 옆에 뜨는 모달이 아닌 창(role="dialog", aria-label="메모") — 글 칸(aria-label="메모 내용")과 [닫기].
// 열리면(자리를 잰 뒤) 글 칸에 포커스. 닫기([닫기]·Esc·바깥 누르기 — 한글 조합 중에는 닫지 않는다)는 commit 한다(note-tool.ts closeNote: 새 메모는 글이
// 있을 때만 add 한 번, 고친 메모는 바뀐 글만 change 한 번). 닫힌 뒤 포커스는 개체 층이 고른 메모(없으면 문서 영역)로 되돌린다(text-focus.ts).
// 쪽 요소는 overflow: hidden 이라 창을 문서 영역에 옮겨 그린다(createPortal — fixed 자리, useNotePlace).
// 글은 입력마다 걷는다(제어·방향 제어 문자, 10,000자 — note-tool.ts). 창 안의 수정 키 없는 키는 창 밖(개체 키·도구 키)으로 넘기지 않는다. 열린 동안 실행 취소는 막힌다(note-gate.ts). 칸 안 스크롤이 문서 영역으로 새지 않게 overscroll-behavior: contain.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MAX_NOTE_CHARS } from "../core/limits.ts";
import { cleanNoteText } from "../core/text-input.ts";
import { createPortal } from "react-dom";
import type { Matrix, Point } from "../core/coords.ts";
import type { ObjectHost } from "./object-host.ts";
import type { NoteDraft } from "./note-session.ts";
import { closeNote } from "./note-tool.ts";
import { useNoteGone, useNoteOutside, useNotePlace } from "./useNotePopover.ts";
import "./NotePopover.css";

interface Props {
  readonly host: ObjectHost;
  readonly draft: NoteDraft;
  /** 아이콘의 지금 자리(고치는 메모면 개체의 지금 at — 끌면 따라간다) */
  readonly at: Point;
  readonly matrix: Matrix;
  /** 개체 층 요소(자리 재기의 기준) */
  readonly layer: HTMLElement | null;
}

/** 메모 글이 상한에서 잘렸을 때(창 안 한 줄 — 낭독 한 번) */
export const CLIPPED_NOTE_TEXT = `메모는 ${MAX_NOTE_CHARS.toLocaleString("ko-KR")}자까지 — 넘는 부분은 넣지 않았습니다`;

export function NotePopover({ host, draft, at, matrix, layer }: Props) {
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const [clipped, setClipped] = useState(false);
  const place = useNotePlace(popRef, layer, matrix, at);
  useNoteOutside(host, popRef, composing);
  useNoteGone(host, draft.page, draft.id);
  // 자리를 잰 뒤(보이게 된 뒤) 한 번 글 칸에 포커스 — visibility: hidden 인 요소는 포커스를 받지 않는다(브라우저 확인에서 발견)
  const placed = place !== null;
  const focused = useRef(false);
  useEffect(() => {
    if (!placed || focused.current) return;
    focused.current = true;
    inputRef.current?.focus({ preventScroll: true });
  }, [placed]);
  const pane = layer?.closest<HTMLElement>("[data-doc-pane]") ?? null;
  if (pane === null) return null;
  // 창 안의 수정 키 없는 키는 창의 일이다 — 개체 키(Delete·화살표)·도구 키·도구 끄기 Esc 로 넘기지 않는다(창이 모달이 아니라 dialogOpen 이
  // 거르지 않는다). ⌘/Ctrl 단축키는 넘긴다: ⌘S·⌘O 는 메모를 저장한 뒤 돌고(note-gate.ts), ⌘Z 는 입력란 안이면 글 되돌리기, 밖이면 막힘
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
    if (e.key !== "Escape" || e.nativeEvent.isComposing || composing.current) return;
    e.preventDefault();
    closeNote(host);
  };
  return createPortal(
    <div ref={popRef} className="note-popover" role="dialog" aria-label="메모" onKeyDown={onKey} data-object-layer-skip=""
      style={place === null ? { visibility: "hidden" } : { left: place.left, top: place.top }}>
      <textarea ref={inputRef} className="note-popover__input" aria-label="메모 내용" value={draft.text} rows={5}
        onChange={(e) => {
          const r = cleanNoteText(e.currentTarget.value);
          if (r.clipped) setClipped(true);
          host.notes?.setText(r.text);
        }}
        onCompositionStart={() => void (composing.current = true)} onCompositionEnd={() => void (composing.current = false)} />
      {clipped && <p className="note-popover__note" role="status">{CLIPPED_NOTE_TEXT}</p>}
      <div className="note-popover__row">
        <button type="button" className="btn" onClick={() => closeNote(host)}>닫기</button>
      </div>
    </div>,
    pane,
  );
}
