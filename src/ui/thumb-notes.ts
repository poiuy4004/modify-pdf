// 썸네일의 메모 아이콘(3단계 과제 16 — 수정 1회차에 단순화): 화면 미리보기는 메모를 빼고 그리므로(screenPreviewState — 덧붙임 A7) 썸네일
// 그림에도 메모가 없다. 문서 영역(useNoteLayer)처럼 그림이 보이는 동안 **지금 상태**의 메모 아이콘을 그림 위에 얹는다. 메모는 미리보기
// 열쇠(content key)에 들지 않으므로(content-key.ts) 어느 판의 그림이든 메모와 무관하다 — 그린 판마다 아이콘을 기억해 둘 일이 없다.
// 메모만 바꾸면 썸네일 판이 그대로라 썸네일이 다시 그려지지 않으므로, 아이콘은 상태를 따로 구독한다(notesSource).
import { objectSerial } from "../core/content-key.ts";
import { objectsOn, type DocState, type PageId } from "../core/doc-state.ts";
import type { NoteIcon } from "./NoteIcons.tsx";

const NONE: readonly NoteIcon[] = Object.freeze([]);

/** 그 쪽 메모의 판(메모 개체 일련번호를 그리는 순서로 이은 것 — 메모가 바뀌면 바뀐다). 메모가 없으면 "" */
export function pageNotesKey(state: DocState | undefined, page: PageId): string {
  if (state === undefined) return "";
  let out = "";
  for (const id of objectsOn(state, page)) {
    const o = Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
    if (o?.kind === "note") out += `${id}=${objectSerial(o)};`;
  }
  return out;
}

/** 지금 상태의 그 쪽 메모 아이콘(그리는 순서) */
export function pageNoteIcons(state: DocState | undefined, page: PageId): readonly NoteIcon[] {
  if (state === undefined) return NONE;
  const out: NoteIcon[] = [];
  for (const id of objectsOn(state, page)) {
    const o = Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
    if (o?.kind === "note") out.push({ key: id, at: o.at, color: o.color });
  }
  return out.length === 0 ? NONE : out;
}

/** 썸네일이 구독하는 메모 원천(지금 상태) */
export interface NotesSource {
  subscribe(l: () => void): () => void;
  /** 그 쪽 메모의 판(pageNotesKey — 문자열이라 바뀌지 않으면 같은 값) */
  key(page: PageId): string;
  icons(page: PageId): readonly NoteIcon[];
}

export function notesSource(store: { subscribe(l: () => void): () => void; getState(): { doc: { history: { present: DocState } } | null } }): NotesSource {
  const present = () => store.getState().doc?.history.present;
  return { subscribe: (l) => store.subscribe(l), key: (page) => pageNotesKey(present(), page), icons: (page) => pageNoteIcons(present(), page) };
}
