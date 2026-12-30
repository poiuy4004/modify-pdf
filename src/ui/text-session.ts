// 쓰는 중인 텍스트 상자 하나(3단계 과제 15): 입력 칸(TextEditor)·텍스트 도구·고치기 시작(두 번 누르기·Enter)이 함께 읽고 쓰는 작은 창고.
// 상태(이력)에 들어가지 않는다 — 끝내기(text-flow finish)가 commit 한다. 한 번에 상자 하나만 쓴다.
//  - editing: 입력 중, waiting: 끝내기를 눌렀고 글꼴·높이를 기다리는 중(입력 칸은 그대로 — "글꼴을 받는 중"), failed: 글꼴을 받지 못함(글은 그대로, [다시 시도])
import { useSyncExternalStore } from "react";
import type { TextDraft } from "../app/text-flow.ts";

export type TextEditStatus = { readonly kind: "editing" } | { readonly kind: "waiting" } | { readonly kind: "failed"; readonly text: string };

export interface TextSession {
  readonly draft: TextDraft;
  readonly status: TextEditStatus;
}

export interface TextSessionStore {
  get(): TextSession | null;
  start(draft: TextDraft): void;
  setText(text: string): void;
  setStatus(status: TextEditStatus): void;
  end(): void;
  subscribe(l: () => void): () => void;
}

const EDITING: TextEditStatus = Object.freeze({ kind: "editing" });

export function createTextSessionStore(): TextSessionStore {
  let current: TextSession | null = null;
  const listeners = new Set<() => void>();
  const put = (next: TextSession | null) => {
    if (next === current) return;
    current = next;
    for (const l of [...listeners]) l();
  };
  return {
    get: () => current,
    start: (draft) => put({ draft, status: EDITING }),
    setText: (text) => void (current !== null && current.draft.text !== text && put({ ...current, draft: { ...current.draft, text } })),
    setStatus: (status) => void (current !== null && put({ ...current, status })),
    end: () => put(null),
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const noop = () => () => {};
const none = () => null;

/** 쓰는 중인 상자(창고가 없으면 늘 null) */
export function useTextSession(store: TextSessionStore | undefined): TextSession | null {
  return useSyncExternalStore(store?.subscribe ?? noop, store?.get ?? none);
}
