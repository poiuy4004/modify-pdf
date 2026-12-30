import { useEffect, useRef } from "react";
import { shortcutDecision, type DecisionContext, type Platform, type ShortcutAction } from "../app/shortcuts.ts";
import { dialogOpen } from "./dialog-open.ts";
import { isTextEntry, ownsTextUndo } from "./text-entry.ts";

/**
 * 창 전체의 단축키(app/shortcuts.ts 표). 맞으면 브라우저 기본 동작(자체 확대 등)을 막고 onAction 을 부른다.
 * scope(only·except)로 이 듣는 쪽이 맡을 동작을 고른다 — 편집 화면(Editor)은 파일 열기를 뺀 나머지, App 은 파일 열기만.
 * 가로채지 않는 때: enabled 가 거짓(문서 없음), 열린 대화상자(Ctrl/⌘+S 는 기본 동작만 막는다), 다른 곳이 이미 막은 이벤트, 입력란에 포커스(단 찾기
 * Ctrl/⌘+F·G 처럼 입력란에서도 쓰는 줄 — shortcuts.ts 의 inTextEntry — 은 가로챈다). 실행 취소·다시 실행은 글 실행 취소를 가진 자리
 * (ownsTextUndo)에서만 맡긴다 — 체크박스·단추 등에 포커스가 있으면 앱의 실행 취소다.
 */
export function useShortcuts(
  enabled: boolean,
  platform: Platform,
  onAction: (action: ShortcutAction) => void,
  scope: Pick<DecisionContext, "only" | "except"> = {},
): void {
  const { only, except } = scope;
  const onActionRef = useRef(onAction);
  useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // 열린 대화상자(모달)가 있으면 그쪽 일이다. 단 Ctrl/⌘+S 는 브라우저의 "페이지 저장"만 막는다(swallowInDialog)
      // 실행 취소·다시 실행은 글 실행 취소를 가진 자리(글 입력란)에서만 브라우저에 맡긴다 — 체크박스 등에서는 앱이 맡는다
      const ctx = { dialogOpen: dialogOpen(), inTextEntry: isTextEntry(e.target), inTextUndo: ownsTextUndo(e.target), only, except };
      const decision = shortcutDecision(e, platform, ctx);
      if (decision === null) return;
      e.preventDefault();
      if (decision.run !== null) onActionRef.current(decision.run);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, platform, only, except]);
}
