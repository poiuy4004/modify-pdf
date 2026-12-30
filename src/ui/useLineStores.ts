// 줄 고치기 창고 읽기(4단계 A 과제 12): 화면 세션(line-session.ts)과 쪽의 지금 판 줄 정보(app/line-info-store.ts). 줄 층·[글 고치기]·
// 두 번 누르기가 함께 쓴다.
import { useCallback, useSyncExternalStore } from "react";
import type { AppStore } from "../app/app-store.ts";
import { lineVersion, type LineInfoEntry, type LineInfoStore } from "../app/line-info-store.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineSessionSnapshot, LineSessionStore } from "./line-session.ts";

const noop = () => () => {};
const NONE: LineSessionSnapshot = Object.freeze({ layer: null, focused: null, draft: null });
const none = () => NONE;

/** 세션의 지금 값(세션이 없으면 늘 빈 값) */
export function useLineSession(session: LineSessionStore | undefined): LineSessionSnapshot {
  return useSyncExternalStore(session?.subscribe ?? noop, session?.snapshot ?? none);
}

/** 지금 상태의 그 쪽 판 줄 정보(아직 읽지 않았으면 undefined). 문서 상태(판)와 창고 어느 쪽이 바뀌어도 다시 읽는다 */
export function useLineInfo(store: Pick<AppStore, "getState" | "subscribe">, infos: LineInfoStore, page: PageId): LineInfoEntry | undefined {
  const subscribe = useCallback(
    (cb: () => void) => {
      const a = store.subscribe(cb), b = infos.subscribe(cb);
      return () => {
        a();
        b();
      };
    },
    [store, infos],
  );
  const get = useCallback(() => {
    const present = store.getState().doc?.history.present;
    return present === undefined ? undefined : infos.get(page, lineVersion(present, page));
  }, [store, infos, page]);
  return useSyncExternalStore(subscribe, get);
}
