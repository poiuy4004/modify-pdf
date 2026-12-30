// 편집 표시 보기(4단계 A 과제 14 — 스펙 5.3 "표시 보기는 끌 수 있다(기본 켬)"): 화면 설정 하나. 세션 메모리에만 두어 문서를 바꿔도 남고,
// 브라우저 저장소에는 남기지 않는다(저장된 데이터가 없다). 속성 패널의 체크박스가 바꾸고 줄 층이 구독한다(useLineMarksOn).
import { useSyncExternalStore } from "react";

export interface LineMarksPref {
  get(): boolean;
  set(on: boolean): void;
  subscribe(listener: () => void): () => void;
}

/** 새 설정(기본 켬). 같은 값으로 set 하면 알리지 않는다 */
export function createLineMarksPref(): LineMarksPref {
  let on = true;
  const listeners = new Set<() => void>();
  return {
    get: () => on,
    set(next) {
      if (next === on) return;
      on = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** 편집 표시 보기(기본 켬 — 세션 메모리, 문서를 바꿔도 남는다) */
export const lineMarksPref: LineMarksPref = createLineMarksPref();

/** 편집 표시 보기의 지금 값(바뀌면 다시 그린다) */
export function useLineMarksOn(): boolean {
  return useSyncExternalStore(lineMarksPref.subscribe, lineMarksPref.get);
}
