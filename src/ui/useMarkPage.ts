// 개체 층 한 쪽의 글자 표시 몫(3단계 과제 16): 글자 표시 도구로 글자를 골라 칠하기(mark-select.ts)를 쪽 요소에 걸고, 여러 쪽 선택을 모을 수
// 있게 쪽 요소와 지금 값을 등록한다(mark-collect.ts).
import { useLayoutEffect, type RefObject } from "react";
import type { GestureCtx } from "./object-gesture.ts";
import { collectMarks, currentRange, registerMarkPage } from "./mark-collect.ts";
import { useMarkSelect, type MarkSelectEnv } from "./mark-select.ts";

/** 글 골라 칠하기의 브라우저 환경(모듈 상수 — useMarkSelect 가 다시 걸지 않게) */
const markSelectEnv = (): MarkSelectEnv => ({
  win: window,
  range: currentRange,
  clear: () => window.getSelection()?.removeAllRanges(),
  collect: collectMarks,
  // 놓기(pointerup) 뒤 브라우저가 선택을 굳힌(mouseup) 다음에 읽는다
  later: (f) => void setTimeout(f, 0),
});

export function useMarkPage(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>): void {
  useMarkSelect(hostRef, ctxRef, markSelectEnv);
  useLayoutEffect(() => {
    const el = hostRef.current;
    return el === null ? undefined : registerMarkPage(el, () => ctxRef.current);
  }, [hostRef, ctxRef]);
}
