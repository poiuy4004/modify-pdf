// 개체 복사·잘라내기·붙여넣기(3단계 과제 12, 계획 설계 결정 25): 시스템 클립보드에는 앱 클립보드의 세션 토큰만 적는다(개체 값·그림은 앱 안에).
//  - copy·cut: 문서 영역 안이고 개체를 골랐으며 글자 선택이 비었을 때만 가로챈다(글자층 글자 복사 — viewer/text-selection.ts — 는 그대로)
//  - paste: 문서 영역 안에서 토큰이 이 세션의 것이면 지금 쪽에 붙여넣는다. 파일이 실려 있으면 건드리지 않는다 — 파일은 usePasteFiles 가
//    받아 App 이 가른다(모두 그림이면 그림 넣기 — 과제 14, 아니면 파일 열기). 파일이 토큰보다 먼저다(계획 설계 결정 25 ①). 그 밖(다른 앱의
//    글 등)은 기존 길.
import { useEffect, useRef } from "react";
import type { ObjectHost } from "./object-host.ts";
import { currentPageId, inDocPane } from "./object-scope.ts";
import { isTextEntry } from "./text-entry.ts";
import { NOT_SELECTED_TEXT, focusedObject } from "./object-focus-rules.ts";

/** 시스템 클립보드에 적는 형식(앱 클립보드 토큰) */
export const OBJECT_CLIPBOARD_TYPE = "application/x-modifypdf-objects";

/** 문서 영역 안의 글 입력이 아닌 곳인가(복사·붙여넣기 이벤트의 대상은 포커스한 요소) */
const inScope = (e: ClipboardEvent): boolean => inDocPane(e.target) && !isTextEntry(e.target);

type CopyHost = Pick<ObjectHost, "store" | "objects" | "clipboardToken" | "status">;

/**
 * 복사·잘라내기 하나(시험이 부른다). 고른 개체가 없고 포커스만 개체 요소에 있으면(지운 뒤 이웃 — 최종 검토 B.M4) 클립보드는 그대로 두고
 * 고르는 법을 읽는다
 */
export function onObjectCopy(e: ClipboardEvent, host: CopyHost, cut: boolean): void {
  if (e.defaultPrevented || !inScope(e) || e.clipboardData === null) return;
  const sel = host.store.getState().objectSel;
  const text = window.getSelection();
  if (text !== null && !text.isCollapsed && text.toString() !== "") return;
  if (sel.ids.length === 0) return void (focusedObject(e.target) !== null && host.status(NOT_SELECTED_TEXT));
  host.objects.copy(sel.ids, cut);
  e.clipboardData.setData(OBJECT_CLIPBOARD_TYPE, host.clipboardToken);
  e.preventDefault();
}

/** 붙여넣기 하나(시험이 부른다) */
export function onObjectPaste(e: ClipboardEvent, host: Pick<ObjectHost, "store" | "objects" | "clipboardToken">): void {
  const data = e.clipboardData;
  if (e.defaultPrevented || !inScope(e) || data === null || data.files.length > 0) return;
  if (data.getData(OBJECT_CLIPBOARD_TYPE) !== host.clipboardToken || !host.objects.canPaste()) return;
  const page = currentPageId(host.store.getState());
  if (page === null) return;
  e.preventDefault();
  host.objects.paste(page);
}

/** host 가 없으면(문서 없음) 듣지 않는다 */
export function useObjectClipboard(host: CopyHost | null): void {
  const latest = useRef(host);
  useEffect(() => {
    latest.current = host;
  });
  const enabled = host !== null;
  useEffect(() => {
    if (!enabled) return;
    const withHost = (f: (e: ClipboardEvent, h: NonNullable<typeof host>) => void) => (e: ClipboardEvent) => {
      if (latest.current !== null) f(e, latest.current);
    };
    const copy = withHost((e, h) => onObjectCopy(e, h, false));
    const cut = withHost((e, h) => onObjectCopy(e, h, true));
    const paste = withHost(onObjectPaste);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", paste);
    };
  }, [enabled]);
}
