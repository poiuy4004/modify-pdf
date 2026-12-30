// 메모 도구와 메모 창 열고 닫기(3단계 과제 16, 스펙 4.6). 도구 틀(tool-pointer.ts)에 얹는 처리기와, 메모 창(NotePopover)·Enter·고른 메모
// 누르기가 함께 쓰는 열기·닫기.
//  - 쪽을 누르면(놓을 때) 그 점이 아이콘의 보이는 왼위가 되도록, 아이콘이 쪽 안에 들게 자른 자리(noteAtFromClick)에 새 메모 창을 연다.
//    아직 넣지 않는다 — 닫을 때 넣는다(넣기와 글 쓰기가 이력 한 칸: add 한 번).
//  - 닫기(noteCommit): 새 메모가 비었으면(공백뿐 포함) 넣지 않는다. 고친 메모는 글이 바뀌었을 때만 change 한 번 — 비우면 빈 메모로 남는다
//    (메모 지우기는 Delete). 짝 없는 서로게이트는 U+FFFD(엔진 wellFormed 와 같은 규칙 — 저장과 화면이 같은 글). 제어·방향 제어 문자는
//    걷고(줄바꿈은 남긴다) 10,000자에서 자른다(text-input.ts cleanNoteText — 텍스트 상자와 같은 규칙, 검토 Minor 4).
//  - 넣거나 바꾸지 못하면 까닭을 알린다(덧붙임 A9). 창은 닫힌다.
//  - 메모 도구는 STICKY 가 아니다: 넣으면 선택 도구로 돌아가고 새 메모를 고른다(과제 10 규칙). 비어 넣지 않았으면 도구는 그대로.
import type { ObjectSelection, ToolId } from "../app/app-store.ts";
import { pageSpaceSize, type Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { noteAtFromClick } from "../core/mark-geometry.ts";
import { cleanNoteText } from "../core/text-input.ts";
import { objectLabel, type NoteObject } from "../core/objects.ts";
import type { ObjectHost } from "./object-host.ts";
import type { GestureCtx } from "./object-gesture.ts";
import type { NoteDraft } from "./note-session.ts";
import { addOrReport } from "./insert-object.ts";
import { changeFailedText } from "./shape-style.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 짝 없는 서로게이트 → U+FFFD(엔진 draw-annots.ts 의 wellFormed 와 같은 식 — 시험이 맞춰 본다) */
export const noteText = (s: string): string => s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");

export type NoteCommit = { readonly kind: "none" } | { readonly kind: "add" | "change"; readonly obj: NoteObject };

/** 닫을 때 할 일. current: 고치던 메모의 지금 개체(사라졌으면 undefined). color: 새 메모의 색(도구 기본값) */
export function noteCommit(draft: NoteDraft, current: NoteObject | undefined, color: string): NoteCommit {
  const text = noteText(cleanNoteText(draft.text).text);
  if (draft.id === null) return text.trim() === "" ? { kind: "none" } : { kind: "add", obj: { kind: "note", at: draft.at, text, color } };
  if (current === undefined || current.text === text) return { kind: "none" };
  return { kind: "change", obj: { ...current, text } };
}

type Host = Pick<ObjectHost, "store" | "objects" | "report" | "notes">;

/** 그 쪽의 그 자리에 새 메모 창을 연다(열린 창이 있으면 먼저 닫는다). 편집이 막혔으면 까닭을 알리고 false */
export function openNewNote(host: Host, page: PageId, at: Point): boolean {
  if (host.notes === undefined) return false;
  const why = host.objects.blockReason();
  if (why !== null) {
    host.report(why);
    return false;
  }
  closeNote(host);
  host.notes.open({ page, id: null, at, text: "" });
  return true;
}

/** 고른 메모 하나를 연다(Enter·누르기). 메모가 아니면 false */
export function openNote(host: Host, page: PageId, id: string): boolean {
  const obj = host.store.getState().doc?.history.present.objects[id];
  if (host.notes === undefined || obj?.kind !== "note") return false;
  const cur = host.notes.get();
  if (cur?.id === id) return true;
  closeNote(host);
  host.notes.open({ page, id, at: obj.at, text: obj.text });
  return true;
}

/** Enter 로 고치기(useObjectKeys 의 onEdit): 고른 것이 메모 하나면 연다 */
export function editNote(host: Host): (sel: Pick<ObjectSelection, "page" | "ids">) => boolean {
  return (sel) => sel.ids.length === 1 && sel.page !== null && openNote(host, sel.page, sel.ids[0]!);
}

// commit 하는 동안 같은 창을 다시 닫지 않는다(commit 이 부르는 듣는 쪽이 closeNote 를 다시 불러도 두 번 넣지 않게)
const closing = new WeakSet<NoteDraft>();

/**
 * 열린 창을 닫고 commit 한다. commit 을 먼저 하고 창을 닫는다(end): end 는 듣는 쪽을 동기로 부르고, 문(note-gate.ts)이 미뤄 둔
 * 내려받기·파일 열기가 그때 돈다 — end 가 먼저면 방금 쓴 메모가 빠진 상태로 돈다(검토 I2). 넣지 못해도 창은 닫는다
 */
export function closeNote(host: Host): "none" | "added" | "changed" | "failed" {
  const draft = host.notes?.get() ?? null;
  if (draft === null || closing.has(draft)) return "none";
  closing.add(draft);
  try {
    return commitNote(host, draft);
  } finally {
    if (host.notes!.get() === draft) host.notes!.end();
  }
}

function commitNote(host: Host, draft: NoteDraft): "none" | "added" | "changed" | "failed" {
  const found = draft.id === null ? undefined : host.store.getState().doc?.history.present.objects[draft.id];
  const commit = noteCommit(draft, found?.kind === "note" ? found : undefined, getToolDefaults().note.color);
  switch (commit.kind) {
    case "none":
      return "none";
    case "add":
      return addOrReport(host, draft.page, commit.obj) === null ? "failed" : "added";
    case "change": {
      if (host.objects.change({ [draft.id!]: commit.obj })) return "changed";
      host.report(host.objects.blockReason() ?? changeFailedText(objectLabel(commit.obj)));
      return "failed";
    }
  }
}

function begin(ctx: GestureCtx, _tool: ToolId, at: Point): ToolSession {
  return {
    move() {},
    finish() {
      openNewNote(ctx.host, ctx.page, noteAtFromClick(at, pageSpaceSize(ctx.geometry), ctx.geometry.rotation));
    },
    cancel() {},
  };
}

export const noteTool: ToolHandler = { tools: new Set<ToolId>(["note"]), begin };
