import { useLayoutEffect, useRef } from "react";

/**
 * fresh 일 때의 값. 아니면 마지막으로 fresh 였던 값(처음부터 아니면 value).
 * 편집으로 목록 순서가 바뀐 직후 한 번, 옛 순서로 잰 자리 번호를 새 목록에 대어 엉뚱한 쪽을 그리기 요청하지 않게 쓴다
 * (문서 영역 DocumentPane·썸네일 ThumbnailPanel)
 */
export function useFreshOr<T>(fresh: boolean, value: T): T {
  const last = useRef(value);
  useLayoutEffect(() => {
    if (fresh) last.current = value;
  });
  return fresh ? value : last.current;
}
