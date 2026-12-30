import { useSyncExternalStore } from "react";

// 화면의 devicePixelRatio. 창을 다른 배율의 화면으로 옮기거나 브라우저 확대를 바꾸면 바뀐다.
// 지금 값과 같은 해상도 조건에서 벗어날 때 change 가 오므로, 그때마다 새 값으로 다시 건다.
function subscribe(callback: () => void): () => void {
  let media: MediaQueryList | null = null;
  const listen = () => {
    media?.removeEventListener("change", onChange);
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    media.addEventListener("change", onChange);
  };
  const onChange = () => {
    listen();
    callback();
  };
  listen();
  return () => media?.removeEventListener("change", onChange);
}

const getSnapshot = () => window.devicePixelRatio || 1;

export function useDevicePixelRatio(): number {
  return useSyncExternalStore(subscribe, getSnapshot);
}
