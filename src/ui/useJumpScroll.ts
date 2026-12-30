import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import type { PageJump } from "../app/app-store.ts";
import { scrollTopForPage, type Layout } from "../core/page-layout.ts";
import { useUserInput } from "./user-input.ts";

/**
 * 쪽 이동 요청(goToPage)을 받으면 그 쪽 위쪽이 여백만큼 아래에 오게 바로 스크롤한다. 부드러운 스크롤은 쓰지 않는다:
 * 긴 문서에서 지나가는 중간 쪽을 다 그리게 되고, 움직임을 줄이는 설정과도 상관없이 같은 결과여야 한다.
 * 스크롤한 뒤 pin 으로 그 쪽을 현재 쪽으로 고정한다(문서 끝 쪽은 그만큼 스크롤되지 않는다).
 * 이동한 뒤 사용자가 아무것도 하지 않은 동안 배치가 바뀌면(보기 전용 문서에서 앞 쪽의 실제 크기가 도착) 그 쪽 위쪽에
 * 다시 맞춘다 — 그대로 두면 앞 쪽 비율로 스크롤을 보정해(useKeepScroll) 몇 px 어긋난다. 사용자 입력(user-input.ts 의 USER_INPUTS)이 오면 끝.
 * 요청은 객체가 바뀔 때마다 한 번 처리한다. 만들어질 때 이미 있던 요청은 앞 문서 것이라 처리하지 않는다.
 * 쪽 편집이 반영되면(editSeq 가 바뀜) 다시 맞추기도 끝난다 — 그 배치 변화의 스크롤은 편집 규칙(useRelayoutScroll)이 맡고,
 * 옛 자리 번호로 다시 맞추면 편집 뒤 보던 자리를 되돌려 버린다(과제 9 규칙 9).
 */
export function useJumpScroll(
  ref: RefObject<HTMLElement | null>,
  layout: Layout,
  jump: PageJump | null,
  pin: (page: number) => void,
  editSeq: number,
): void {
  const handled = useRef(jump);
  const layoutRef = useRef(layout);
  /** 맞추고 있는 이동(사용자 입력·편집 반영 전까지) */
  const live = useRef<number | null>(null);
  const seenEdit = useRef(editSeq);

  useUserInput(useCallback(() => void (live.current = null), []));

  useLayoutEffect(() => {
    layoutRef.current = layout;
    if (seenEdit.current !== editSeq) {
      seenEdit.current = editSeq;
      live.current = null;
    }
    const el = ref.current;
    const page = live.current;
    if (el === null || page === null) return;
    const top = scrollTopForPage(layout, page);
    if (Math.abs(top - el.scrollTop) < 1) return;
    el.scrollTop = top;
    pin(page);
  }, [ref, layout, pin, editSeq]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (jump === null || jump === handled.current || el === null) return;
    handled.current = jump;
    live.current = jump.page;
    el.scrollTop = scrollTopForPage(layoutRef.current, jump.page);
    pin(jump.page);
  }, [ref, jump, pin]);
}
