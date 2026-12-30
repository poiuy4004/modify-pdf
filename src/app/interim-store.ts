// 조작 중의 중간 상태(3단계 계획 설계 결정 21): 끌거나 쓰는 동안 그 쪽에서 조작 중인 개체를 뺀 상태. 캔버스는 이 상태의 미리보기
// (중간 판)를 그리고, 조작 중인 개체는 가벼운 미리보기 층이 그린다 — 두 그림이 겹쳐 보이지 않는다. 조작을 끝내면(commit) 부르는 쪽이
// 그 쪽을 null 로 지운다. 이력에는 들어가지 않는다(확정 상태는 늘 history.present).
// contents() 는 쪽 → 중간 판(내용 판)이고 화면의 미리보기 override(과제 9 resolveDrawSource·usePreviewKeep)로 넘긴다. 바뀌지 않으면
// 같은 지도 객체를 돌려준다(화면이 다시 그리지 않게). 미리보기 흐름(preview-flow.ts)은 get 으로 그 판의 상태를 찾는다.
import { contentKey } from "../core/content-key.ts";
import type { DocState, PageId } from "../core/doc-state.ts";

export interface InterimStore {
  set(page: PageId, state: DocState | null): void;
  get(page: PageId): DocState | null;
  contents(): ReadonlyMap<PageId, string>;
  subscribe(listener: () => void): () => void;
}

export function createInterimStore(): InterimStore {
  const states = new Map<PageId, DocState>();
  const listeners = new Set<() => void>();
  let contents: ReadonlyMap<PageId, string> = new Map();
  const changed = () => {
    contents = new Map([...states].map(([page, s]) => [page, contentKey(s, page)] as const));
    for (const cb of [...listeners]) cb();
  };
  return {
    set(page, state) {
      if (state === null) {
        if (!states.delete(page)) return;
      } else {
        if (states.get(page) === state) return;
        states.set(page, state);
      }
      changed();
    },
    get: (page) => states.get(page) ?? null,
    contents: () => contents,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
