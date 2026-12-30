import { useEffect, useRef } from "react";

// 화면이 바뀌면 이전 포커스 요소가 사라지므로, 새 화면의 제목(tabIndex=-1)으로 포커스를 옮겨 읽어 주게 한다.
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}
