// 글자 표시 막대(MarkBar — 3단계 과제 16)가 언제 어디에 뜨는가. 선택 도구에서 한 쪽 글자층 안의 글을 골랐을 때(과제 12 규칙: 선택 도구의
// 글자 위 누르기는 브라우저 글 선택) 선택 끝 가까이에 뜬다.
//  - 뜨지 않는 때: 선택 도구가 아님, 편집이 막힘(보기 전용·끼워 넣는 중 — 글 복사는 그대로, 검토 Minor 7), 누르는 중(끌어 고르는 동안), 선택이 접힘·없음, 선택이 두 쪽 이상이거나 글자층 밖(입력란 안의 선택·
//    찾기 강조(CSS Highlight — 선택이 아니다)·링크 주석 층), 이 선택에서 Esc 로 닫음.
//  - 선택 끝: 앞으로 고르면 마지막 줄 사각형, 거꾸로 고르면 첫 줄 사각형(Selection.direction 은 새 API 라 anchor·focus 로 가린다).
//  - 다시 재는 때: selectionchange, 누르기 끝, 키 뗌(Shift+화살표로 고르기), 문서 영역 스크롤·창 크기, 도구 바뀜.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ObjectHost } from "./object-host.ts";
import { currentRange, singleMarkPage } from "./mark-collect.ts";
import type { Rect } from "./float-place.ts";

export interface MarkBarAt {
  /** 선택 끝 줄의 화면 사각형 */
  readonly anchor: Rect;
  /** 문서 영역의 화면 사각형(막대를 가둘 칸) */
  readonly bounds: Rect;
}

interface RangeKey { readonly sc: Node; readonly so: number; readonly ec: Node; readonly eo: number }

/** 막대 요소(MarkBar.tsx 의 className) */
export const MARK_BAR = ".mark-bar";

const keyOf = (r: Range): RangeKey => ({ sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset });
const sameKey = (a: RangeKey | null, b: RangeKey): boolean => a !== null && a.sc === b.sc && a.so === b.so && a.ec === b.ec && a.eo === b.eo;

/** 거꾸로(끝에서 앞으로) 골랐는가 */
function backward(sel: Selection, r: Range): boolean {
  return sel.anchorNode === r.endContainer && sel.anchorOffset === r.endOffset && !r.collapsed;
}

/** 막대를 띄울 수 있는 때인가(선택이 있는지와 별개): 선택 도구 · 편집이 막히지 않음 · 누르는 중이 아님 */
export function markBarAllowed(host: Pick<ObjectHost, "store" | "objects">, down: boolean): boolean {
  return !down && host.store.getState().tool === "select" && host.objects.blockReason() === null;
}

function measure(host: ObjectHost, down: boolean, dismissed: RangeKey | null): MarkBarAt | null {
  if (!markBarAllowed(host, down)) return null;
  const range = currentRange();
  const sel = window.getSelection();
  if (range === null || sel === null || sameKey(dismissed, keyOf(range))) return null;
  const page = singleMarkPage(range);
  const pane = page?.host.closest<HTMLElement>("[data-doc-pane]") ?? null;
  if (page === null || pane === null) return null;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const end = backward(sel, range) ? rects[0] : rects.at(-1);
  if (end === undefined) return null;
  const b = pane.getBoundingClientRect();
  return { anchor: { left: end.left, top: end.top, right: end.right, bottom: end.bottom }, bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } };
}

const same = (a: MarkBarAt | null, b: MarkBarAt | null): boolean =>
  a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** 막대 자리(없으면 null)와 이 선택에서 막대를 닫는 함수 */
export function useMarkBar(host: ObjectHost | null): { at: MarkBarAt | null; dismiss: () => void } {
  const [at, setAt] = useState<MarkBarAt | null>(null);
  const down = useRef(false);
  const dismissed = useRef<RangeKey | null>(null);
  const frame = useRef<number | null>(null);
  const update = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const next = host === null ? null : measure(host, down.current, dismissed.current);
      setAt((old) => (same(old, next) ? old : next));
    });
  }, [host]);
  useEffect(() => {
    if (host === null) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(MARK_BAR) !== null) return; // 막대 단추 누르기는 선택을 지키고 막대도 둔다
      down.current = true;
      dismissed.current = null;
      update();
    };
    const onUp = () => {
      down.current = false;
      update();
    };
    const list: readonly (readonly [EventTarget, string, boolean])[] = [
      [document, "selectionchange", false], [window, "keyup", true], [window, "resize", false], [document, "scroll", true],
    ];
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    for (const [t, type, capture] of list) t.addEventListener(type, update, capture);
    const unsub = host.store.subscribe(update);
    return () => {
      unsub();
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      for (const [t, type, capture] of list) t.removeEventListener(type, update, capture);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [host, update]);
  const dismiss = useCallback(() => {
    const r = currentRange();
    dismissed.current = r === null ? null : keyOf(r);
    setAt(null);
  }, []);
  return { at, dismiss };
}
