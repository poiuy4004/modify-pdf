// 텍스트 상자 입력 칸이 닫힌 뒤의 포커스(3단계 과제 15 브라우저 확인): Esc·[다시 시도] 뒤처럼 포커스를 가진 입력 칸이 사라지면
// 포커스가 body 로 떨어져 키보드 사용자가 자리를 잃는다(다음 Tab 이 문서 처음부터, Delete·화살표가 개체에 닿지 않음).
// 그때만 그 쪽의 고른 개체 하나로(없으면 문서 영역으로) 되돌린다. 바깥을 눌러 끝내 다른 곳에 포커스가 간 경우는 건드리지 않는다.
import { useLayoutEffect, useRef } from "react";
import type { ObjectId } from "../core/objects.ts";

export interface WritingFocus {
  /** 앞 그리기에서 이 쪽에 입력 칸이 있었다 */
  readonly was: boolean;
  /** 지금 이 쪽에 입력 칸이 있다 */
  readonly now: boolean;
  /** 포커스가 body(또는 없음)로 떨어졌다 */
  readonly lost: boolean;
  readonly selected: readonly ObjectId[];
}

/** 옮길 곳: 개체 번호, null = 문서 영역, undefined = 옮기지 않는다 */
export function focusAfterWriting(s: WritingFocus): ObjectId | null | undefined {
  if (!s.was || s.now || !s.lost) return undefined;
  return s.selected.length === 1 ? s.selected[0]! : null;
}

/** 입력 칸이 닫히면 focusAfterWriting 이 정한 곳으로 onFocus(ObjectLayer 의 조용한 포커스 — 고름을 바꾸지 않고, 스크롤하지 않는다) */
export function useFocusAfterWriting(writing: boolean, selected: readonly ObjectId[], onFocus: (id: ObjectId | null) => void): void {
  const was = useRef(false);
  useLayoutEffect(() => {
    const active = document.activeElement;
    const to = focusAfterWriting({ was: was.current, now: writing, lost: active === null || active === document.body, selected });
    was.current = writing;
    if (to !== undefined) onFocus(to);
  }, [writing, selected, onFocus]);
}
