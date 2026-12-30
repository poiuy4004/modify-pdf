// 아직 넣지 않은 개체의 모습(3단계 과제 12): 쪽마다 하나. 덧그리기 층이 그 쪽 맨 위에 그린다 — 키보드 그리기 중인 획(useKeyboardPlace),
// 그리고 과제 13·15·16 의 도구가 끄는 동안의 모습. 상태(이력)에 들어가지 않는다.
import type { PageId } from "../core/doc-state.ts";
import type { PageObject } from "../core/objects.ts";

export interface DraftStore {
  set(page: PageId, obj: PageObject | null): void;
  get(page: PageId): PageObject | null;
  subscribe(listener: () => void): () => void;
}

export function createDraftStore(): DraftStore {
  const drafts = new Map<PageId, PageObject>();
  const listeners = new Set<() => void>();
  return {
    set(page, obj) {
      if ((drafts.get(page) ?? null) === obj) return;
      if (obj === null) drafts.delete(page);
      else drafts.set(page, obj);
      for (const l of [...listeners]) l();
    },
    get: (page) => drafts.get(page) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
