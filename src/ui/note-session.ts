// 열린 메모 창 하나(3단계 과제 16): 메모 도구·고른 메모 열기(누르기·Enter)·메모 창(NotePopover)이 함께 읽고 쓰는 작은 창고.
// 상태(이력)에 들어가지 않는다 — 닫을 때(note-tool.ts closeNote) 새 메모는 add 한 번, 고친 메모는 change 한 번으로 commit 한다
// (넣기와 글 쓰기가 이력 한 칸). 한 번에 창 하나만 연다.
import { useSyncExternalStore } from "react";
import type { Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ObjectId } from "../core/objects.ts";

export interface NoteDraft {
  readonly page: PageId;
  /** 고치는 메모의 번호. 새 메모(아직 넣지 않음)면 null */
  readonly id: ObjectId | null;
  /** 새 메모의 자리(아이콘의 보이는 왼위). 고치는 메모면 열 때의 자리(창은 개체의 지금 자리를 따른다) */
  readonly at: Point;
  readonly text: string;
}

export interface NoteSessionStore {
  get(): NoteDraft | null;
  open(draft: NoteDraft): void;
  setText(text: string): void;
  end(): void;
  subscribe(l: () => void): () => void;
}

export function createNoteSessionStore(): NoteSessionStore {
  let current: NoteDraft | null = null;
  const listeners = new Set<() => void>();
  const put = (next: NoteDraft | null) => {
    if (next === current) return;
    current = next;
    for (const l of [...listeners]) l();
  };
  return {
    get: () => current,
    open: (draft) => put(draft),
    setText: (text) => void (current !== null && current.text !== text && put({ ...current, text })),
    end: () => put(null),
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const noop = () => () => {};
const none = () => null;

/** 열린 메모 창(창고가 없으면 늘 null) */
export function useNoteSession(store: NoteSessionStore | undefined): NoteDraft | null {
  return useSyncExternalStore(store?.subscribe ?? noop, store?.get ?? none);
}
