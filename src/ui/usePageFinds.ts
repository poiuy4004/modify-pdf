import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { PageJump } from "../app/app-store.ts";
import type { Match } from "../core/find.ts";
import { scrollTopForPage, type Layout } from "../core/page-layout.ts";
import { isScrollIntent } from "../core/scroll-intent.ts";
import { isTextEntry } from "./text-entry.ts";
import type { PageFind } from "./useFindHighlights.ts";
import { useUserInput } from "./user-input.ts";

/** 문서 영역이 받는 찾기 상태(막대가 닫혀 있으면 null) */
export interface FindView {
  matches: readonly Match[];
  current: Match | null;
  reveal: number;
  /** 드러내기 요청이 아직 유효하다(사용자가 스스로 움직이면 거짓 — find-reduce 의 revealPending) */
  pending: boolean;
  /** 사용자가 문서를 스스로 움직였다(기다리던 드러내기와 첫 결과 옮기기를 버린다) */
  onUserScroll: () => void;
}

const sameList = (a: readonly Match[] | undefined, b: readonly Match[]) => a !== undefined && a.length === b.length && a.every((m, i) => m === b[i]);

/** 쪽별 일치 묶음. 결과가 더해져도 내용이 그대로인 쪽은 앞 배열을 그대로 써서 그 쪽 강조를 다시 걸지 않는다 */
function useByPage(matches: readonly Match[] | null): Map<number, readonly Match[]> {
  const prev = useRef(new Map<number, readonly Match[]>());
  return useMemo(() => {
    const map = new Map<number, Match[]>();
    for (const m of matches ?? []) {
      const list = map.get(m.page);
      if (list === undefined) map.set(m.page, [m]);
      else list.push(m);
    }
    const out = new Map<number, readonly Match[]>();
    for (const [page, list] of map) {
      const old = prev.current.get(page);
      out.set(page, sameList(old, list) && old !== undefined ? old : list);
    }
    prev.current = out;
    return out;
  }, [matches]);
}

/**
 * 쪽마다 넘길 찾기 정보. 일치도 현재 일치도 없는 쪽은 null(쪽 컴포넌트가 다시 그려지지 않게). 쪽별 일치 배열은
 * matches 가 바뀔 때만 다시 묶는다.
 */
export function usePageFinds(find: FindView | null): (page: number) => PageFind | null {
  const byPage = useByPage(find?.matches ?? null);
  const current = find?.current ?? null;
  const reveal = find?.reveal ?? 0;
  const pending = find?.pending ?? false;
  return useMemo(() => {
    const cache = new Map<number, PageFind>();
    return (page: number) => {
      const list = byPage.get(page);
      if (list === undefined) return null;
      let pf = cache.get(page);
      if (pf === undefined) {
        const here = current !== null && current.page === page ? current : null;
        pf = { matches: list, current: here, reveal: here === null ? 0 : reveal, pending: here !== null && pending };
        cache.set(page, pf);
      }
      return pf;
    };
  }, [byPage, current, reveal, pending]);
}

/**
 * 찾은 곳으로 옮기기의 첫 단계: 현재 일치가 있는 쪽이 화면에 전혀 걸치지 않으면 그 쪽으로 바로 스크롤하고 현재 쪽으로
 * 고정한다(pin — 쪽 이동과 같은 규칙). 쪽이 그려지고 글자층이 생기면 useFindHighlights 가 강조 사각형을 가운데로 맞춘다.
 */
export function useFindJump(ref: RefObject<HTMLElement | null>, layout: Layout, find: FindView | null, pin: (page: number) => void): void {
  const page = find?.current?.page ?? null;
  const reveal = find?.reveal ?? 0;
  const pending = find?.pending ?? false;
  const handled = useRef(reveal);
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || page === null || reveal === handled.current) return;
    handled.current = reveal;
    if (!pending) return; // 사용자가 움직여 버린 요청
    const box = layoutRef.current.boxes[page];
    if (box === undefined) return;
    const onScreen = box.top < el.scrollTop + el.clientHeight && box.top + box.height > el.scrollTop;
    if (onScreen) return;
    el.scrollTop = scrollTopForPage(layoutRef.current, page);
    pin(page);
  }, [ref, page, reveal, pending, pin]);
}

/**
 * 사용자가 문서를 스스로 움직이면(core/scroll-intent — 문서 영역의 휠·스크롤 막대·터치, 스크롤 키) 그리고 썸네일·쪽 번호로
 * 이동하면(jump) 찾기에 알린다. 입력 종류는 쪽 이동 재맞춤과 같은 한 벌(user-input.ts). 막대가 닫혀 있으면 듣지 않는다.
 */
export function useFindScrollIntent(ref: RefObject<HTMLElement | null>, jump: PageJump | null, find: FindView | null): void {
  const onUserScroll = find?.onUserScroll ?? null;
  const onInput = useCallback(
    (e: Event) => {
      const pane = ref.current;
      const t = e.target;
      if (pane === null || onUserScroll === null || !(t instanceof Node)) return;
      const inPane = pane.contains(t) || t === document.body;
      const key = e instanceof KeyboardEvent ? e.key : undefined;
      if (isScrollIntent({ type: e.type, key, inPane, inTextEntry: isTextEntry(t) })) onUserScroll();
    },
    [ref, onUserScroll],
  );
  useUserInput(onInput, onUserScroll !== null);
  const seen = useRef(jump);
  useEffect(() => {
    if (jump === seen.current) return;
    seen.current = jump;
    onUserScroll?.();
  }, [jump, onUserScroll]);
}
