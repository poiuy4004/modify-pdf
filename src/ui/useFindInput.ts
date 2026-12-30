import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { FindAction } from "../app/app-store.ts";
import { pickSelectionQuery } from "../core/find-messages.ts";
import { isTextEntry } from "./text-entry.ts";

/** 입력을 멈추고 이만큼 지나면 찾는다 */
export const FIND_DEBOUNCE_MS = 250;

interface FindInput {
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  setText: (text: string) => void;
  /** 기다리는 입력을 바로 검색어로(Enter) */
  flush: () => boolean;
  /** 막대를 닫고 열기 전 포커스 자리로(없거나 사라졌으면 문서 영역으로) */
  close: () => void;
}

/** 열 때 검색어로 채울 선택 글: 선택이 문서 글자층 안이고 포커스가 입력란에 없을 때만(core/find-messages 의 pickSelectionQuery) */
function selectionQuery(): string | null {
  const sel = window.getSelection();
  const pane = document.querySelector("[data-doc-pane]");
  const inText = (n: Node | null | undefined) => {
    const el = n instanceof Element ? n : n?.parentElement;
    return pane !== null && el != null && pane.contains(el) && el.closest(".textLayer") !== null;
  };
  return pickSelectionQuery({
    text: sel === null || sel.rangeCount === 0 || sel.isCollapsed ? "" : sel.toString(),
    anchorInText: inText(sel?.anchorNode),
    focusInText: inText(sel?.focusNode),
    activeInEntry: isTextEntry(document.activeElement),
  });
}

// 찾기 입력란의 글자·디바운스·포커스. 상태의 검색어(query)는 입력을 멈춘 뒤에야 바뀐다 — 한글 입력기 조합 중에도
// 디바운스로 중간 글자로 찾는다(입력이 끊기지 않는 것이 우선. 조합 중 Enter 는 FindBar 가 거른다).
// 포커스 요청(focus 번호 — 열 때·Ctrl/⌘+F)마다: 열기 전 포커스 자리를 기억하고, 문서에서 한 줄짜리 글을 선택해 두었으면
// 그 글을 검색어로 채운 뒤(브라우저 관례), 입력란에 포커스를 주고 글자 전체를 선택한다. 선택이 문서 글자층 안이고 포커스가
// 입력란에 없을 때만 채운다(core/find-messages 의 pickSelectionQuery) — 쪽 번호 입력란의 "12" 가 검색어가 되지 않게.
// 4단계 B 과제 11: 바꾸기 단축키(find-replace-open)의 포커스 요청은 바꿀 말 칸으로(focusTarget — 없으면 찾을 말 칸). 같은 효과 안에서 고르므로
// 열기 전 포커스 자리 기억·선택 글 채우기는 그대로 한다.
export function useFindInput(query: string, focus: number, onFind: (a: FindAction) => void, focusTarget?: () => HTMLInputElement | null): FindInput {
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef(focusTarget);
  useLayoutEffect(() => {
    targetRef.current = focusTarget;
  });
  const openerRef = useRef<HTMLElement | null>(null);
  const [text, setText] = useState(query);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el === null) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== el && !el.form?.contains(active)) openerRef.current = active;
    const picked = selectionQuery();
    if (picked !== null) {
      el.value = picked;
      setText(picked);
      onFind({ type: "find-query", query: picked });
    }
    const target = targetRef.current?.() ?? el;
    target.focus();
    target.select();
  }, [focus, onFind]);

  useEffect(() => {
    if (text === query) return;
    const timer = setTimeout(() => onFind({ type: "find-query", query: text }), FIND_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, query, onFind]);

  const flush = useCallback(() => {
    if (text === query) return false;
    onFind({ type: "find-query", query: text });
    return true;
  }, [text, query, onFind]);

  const close = useCallback(() => {
    const back = openerRef.current;
    onFind({ type: "find-close" });
    if (back !== null && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
    else document.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  }, [onFind]);

  return { inputRef, text, setText, flush, close };
}
