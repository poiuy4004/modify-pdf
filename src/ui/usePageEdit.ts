import { useMemo } from "react";
import type { AppStore } from "../app/app-store.ts";
import type { InsertFlow } from "../app/insert-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import { pageActionBlock, panelTargets, type PageEdit } from "../app/page-edit.ts";
import { focusedThumbId } from "./thumb-focus.ts";
import type { ThumbSelectActions } from "./useThumbKeys.ts";

/** 편집 화면이 쓰는 쪽 편집 동작: 작업 줄(edit), 썸네일 선택·삭제(ThumbSelectActions), 회전 단축키 */
export interface PageEditUi extends ThumbSelectActions {
  readonly edit: PageEdit;
  /**
   * Ctrl/⌘+[ ] (스펙 4.1): 포커스가 썸네일 목록 안이면 패널 대상(선택, 없으면 포커스 쪽), 아니면 작업 줄과 같은 대상
   * (선택, 없으면 지금 보는 쪽). 막혔으면 이유를 상태 알림으로 읽는다(버튼과 달리 이름표가 없다)
   */
  rotateByShortcut(by: 90 | -90): void;
  /**
   * 다른 PDF 끼워 넣기(과제 12): 작업 줄 버튼은 넣을 자리(edit.insertPoint — 선택의 마지막 쪽 또는 지금 쪽 뒤)에, 패널에 놓은 파일은
   * 놓은 틈(afterId, null 은 맨 앞)에 넣는다
   */
  insertFiles(files: readonly File[], at?: { afterId: PageId | null; folders?: number }): void;
  cancelInsert(): void;
}

/**
 * 스토어로 쪽 편집 동작을 만든다. 키로 한 동작이 막히면(보기 전용·모든 쪽 삭제·끼워 넣는 중) 아무것도 바꾸지 않고 그 이유를
 * announce 로 한 번 읽는다 — 눈에 보이는 이유는 작업 줄 버튼의 이름표에 있다.
 */
export function usePageEdit(store: AppStore, edit: PageEdit, announce: (text: string) => void, insert: Pick<InsertFlow, "start" | "cancel">): PageEditUi {
  return useMemo<PageEditUi>(() => {
    /** targets 에 kind 를 할 수 있으면 참, 아니면 이유를 읽고 거짓 */
    const allowed = (kind: "delete" | "rotate-left" | "rotate-right" | "move", targets: readonly string[]) => {
      const reason = pageActionBlock(store.getState(), kind, targets);
      if (reason !== null) announce(reason);
      return reason === null;
    };
    return {
      edit,
      select: (mode, id, fallbackAnchor) => store.dispatch({ type: "select", mode, id, ...(fallbackAnchor === undefined ? {} : { fallbackAnchor }) }),
      selectAll: () => store.dispatch({ type: "select-all" }),
      clearSelection: () => store.dispatch({ type: "select-clear" }),
      removeFromPanel(focused) {
        const targets = panelTargets(store.getState(), focused);
        if (targets.length > 0 && allowed("delete", targets)) edit.remove(targets);
      },
      moveBlocked: () => pageActionBlock(store.getState(), "move", []),
      dropPages: (ids, before) => edit.move(ids, before),
      moveFromPanel(move, focused) {
        const targets = panelTargets(store.getState(), focused);
        if (targets.length === 0 || !allowed("move", targets)) return false;
        const before = store.getState().doc?.history.present;
        edit.moveByKey(move, targets);
        return store.getState().doc?.history.present !== before;
      },
      rotateByShortcut(by) {
        const focused = focusedThumbId();
        const targets = focused === undefined ? undefined : panelTargets(store.getState(), focused);
        const kind = by === 90 ? "rotate-right" : "rotate-left";
        if (allowed(kind, targets ?? [])) edit.rotate(by, targets);
      },
      insertFiles(files, at) {
        insert.start(files, { afterId: at === undefined ? edit.insertPoint().afterId : at.afterId }, { folders: at?.folders ?? 0 });
      },
      cancelInsert: () => insert.cancel(),
    };
  }, [store, edit, announce, insert]);
}
