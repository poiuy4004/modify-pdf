// 텍스트 상자를 쓰는 중의 편집 동작(과제 15 수정 1회차 I1 — writing-gate.ts 의 문을 창에 달고 동작·상태를 감싼다).
// 과제 16: 메모 창이 열린 동안도 쓰는 중이다(note-gate.ts — 같은 문·같은 감싸기, 이유 문구만 메모).
// 4단계 A 과제 13: 기존 글의 줄을 고치는 중(줄 초안)도 쓰는 중이다 — 끝내기는 줄 입력 칸의 끝내기(line-finish.ts), 이유 문구는 줄.
//  - 실행 취소·다시 실행: 쓰는 중이면 하지 않는다(도구 모음·알림 단추는 막힘 + 이유, 키는 입력란 안이면 브라우저 글 되돌리기, 밖이면 까닭 낭독).
//  - 내려받기(⌘S 는 입력란 안에서도 돈다)·다른 파일 열기(고른 파일이 오는 때)·창에 놓은·붙여넣은 파일 열기: 쓰는 중이면 끝낸 뒤 한다.
//    줄은 끝내기로 닫혔을 때만 — 거절·실패·Esc 로 끝나면 버리고 줄 문구로 알린다(과제 13 수정 1 I1, lineAwareDropped).
// 5단계 D 과제 14 고침 2·3회차: 열린 문단 편집도 쓰는 중이다(held — 보기 누르기는 지나가고 바꾸는 단추만 까닭과 함께 막는다. 실행 취소 이유·
// 버림 문구는 줄과 같다). 끝내기는 문단 칸에서만 하므로 미뤄 두지 않는다.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { LINE_TEXT } from "../app/line-text.ts";
import { NOTE_HISTORY_REASON, gateActions, lineAwareDropped, writingSession } from "./note-gate.ts";
import { closeNote } from "./note-tool.ts";
import { useNoteSession } from "./note-session.ts";
import type { EditActions, EditStatus } from "./edit-actions.ts";
import { contentOfStore, finishLineDraft } from "./line-finish.ts";
import type { ObjectHost } from "./object-host.ts";
import { finishText } from "./text-editing.ts";
import { useTextSession } from "./text-session.ts";
import { useLineSession } from "./useLineStores.ts";
import { PARAGRAPH_HELD_TEXT, WRITING_HISTORY_REASON, afterWriting, installWritingGate, registerOpenGate, writingEditStatus } from "./writing-gate.ts";

const noop = () => () => {};

/**
 * 줄 초안 끝내기(입력 칸 밖에서 — 머리 단추·내려받기): 입력 칸의 끝내기와 같은 함수. 닫을 때 포커스는 문서 영역으로(칸 안에 있었다면 —
 * 칸 밖에서 부르는 길이라 대개 이미 밖이다). 미리보기를 기다리는 동안은 입력 칸이 그 쪽 그림을 지켜보고 닫는다
 */
function finishLine(host: ObjectHost): void {
  const lines = host.lines;
  if (lines === undefined) return;
  const close = () => {
    const inEditor = document.activeElement instanceof Element && document.activeElement.closest(".line-editor") !== null;
    lines.session.end("done");
    if (inEditor) document.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  };
  void finishLineDraft({ flow: lines.flow, session: lines.session, contentOf: contentOfStore(host.store), close });
}

/** 끝내기: 메모 창은 닫으면 바로 commit 된다. 텍스트 상자는 끝내기(글꼴·높이) 뒤. 줄은 판정 → 이력 → 미리보기 뒤 */
function finishWriting(host: ObjectHost): void {
  if (host.notes?.get() != null) closeNote(host);
  else if (host.text?.session.get() != null) finishText(host);
  else finishLine(host);
}

/** 막힌 이유: 텍스트 상자 → 메모 → 줄(문의 차례와 같다) */
function writingReason(host: ObjectHost): string {
  if (host.text?.session.get() != null) return WRITING_HISTORY_REASON;
  return host.notes?.get() != null ? NOTE_HISTORY_REASON : LINE_TEXT.writingBlocked;
}

export function useWritingGate(host: ObjectHost, actions: EditActions, status: EditStatus | null): { actions: EditActions; status: EditStatus | null } {
  const store = host.text?.session;
  const notes = host.notes;
  const lineSession = host.lines?.session;
  const para = host.paragraphs?.session;
  const session = useTextSession(store);
  const note = useNoteSession(notes);
  const line = useLineSession(lineSession).draft;
  const draft = useSyncExternalStore(para?.subscribe ?? noop, () => para?.getState() ?? null) ?? line;
  const gate = useMemo(() => writingSession(store, notes, lineSession, para), [store, notes, lineSession, para]);
  const dropped = useMemo(() => lineAwareDropped(gate), [gate]);
  const gated = store !== undefined || notes !== undefined || lineSession !== undefined || para !== undefined;
  // 문단 편집 중 막은 단추(held)는 상태 알림으로 까닭을 읽는다
  useEffect(() => (gated ? installWritingGate(window, gate, () => host.status(PARAGRAPH_HELD_TEXT)) : undefined), [gate, gated, host]);
  // 창에 놓은·붙여넣은 파일 열기도 같은 문으로(App useFileInput — 편집 화면 밖에서 듣는다)
  useEffect(
    () => (gated ? registerOpenGate((run) => afterWriting(gate, () => finishWriting(host), run, () => host.report(dropped("open")))) : undefined),
    [gate, gated, host, dropped],
  );
  const wrapped = useMemo<EditActions>(() => {
    if (!gated) return actions;
    return gateActions(actions, gate, () => finishWriting(host), () => host.status(writingReason(host)), host.report, dropped);
  }, [actions, gate, gated, host, dropped]);
  const writing = session !== null || note !== null || draft !== null;
  const reason = session !== null ? undefined : note !== null ? NOTE_HISTORY_REASON : draft !== null ? LINE_TEXT.writingBlocked : undefined;
  return { actions: wrapped, status: writingEditStatus(status, writing, reason) };
}
