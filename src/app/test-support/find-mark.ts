// 과제 16 시험 도우미: 찾기 창이 열려 질의 하나로 다 찾은(일치 2곳) 문서 상태. 질의는 지어낸 값이다.
import type { Match } from "../../core/find.ts";
import type { AppStore } from "../app-store.ts";
import { makeOpenDoc } from "./open-doc.ts";
import { openedStore } from "./object-fixtures.ts";

export const P = "a:0";
export const Q = "a:1";
export const QUERY = "KIM-7731";

const hit = (page: number): Match => ({ page, start: { item: 0, offset: 0 }, end: { item: 0, offset: 8 } });

/** 찾기 창을 열고 query 로 찾은 상태(matches 곳, 다 찾음) */
export function findReady(query = QUERY, matches = 2): AppStore {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "find-open" });
  store.dispatch({ type: "find-query", query });
  return completeFind(store, matches);
}

/** 돌고 있는 찾기 판(편집 뒤 다시 찾기 포함)을 matches 곳으로 끝낸다 */
export function completeFind(store: AppStore, matches = 2): AppStore {
  const run = store.getState().find.run;
  for (let page = 0; page < 3; page++) {
    store.dispatch({ type: "find-page", run, page, matches: page < matches ? [hit(page)] : [], hasText: true });
  }
  store.dispatch({ type: "find-done", run, truncated: false });
  return store;
}
