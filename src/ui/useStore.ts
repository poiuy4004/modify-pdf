import { useSyncExternalStore } from "react";
import type { AppState, AppStore } from "../app/app-store.ts";

// 상태 저장소를 읽는다. store 가 같으면 subscribe 도 같아 재구독하지 않는다.
export function useStore(store: AppStore): AppState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
