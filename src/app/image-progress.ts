// 그림 넣기의 진행 상태(과제 14 — 로딩 표시의 근거). 이 상태는 화면만 읽는다(이력에 들어가지 않는다):
//  - busy: 넣는 중(넣기 단추는 즉시 aria-disabled, 다른 넣기 길은 막힌 까닭을 알린다)
//  - items: 놓일 자리마다 스켈레톤(ImagePlaceholder) — 머리에서 크기를 안 그림만. ready 는 변환이 끝나 넣기를 기다리는 것
//  - spinner: 지금 읽는 그림의 크기를 머리로 알 수 없음(AVIF·HEIC) → 이미지 도구 단추 안 스피너(스펙 4.5)
//  - index·total: 전체 n/N
// 바뀌지 않으면 같은 객체를 돌려준다(useSyncExternalStore).
import type { PageId } from "../core/doc-state.ts";
import type { Frame } from "../core/objects.ts";

export interface PendingImage {
  readonly page: PageId;
  readonly frame: Frame;
  readonly ready: boolean;
}

export interface ImageProgressState {
  readonly busy: boolean;
  readonly index: number;
  readonly total: number;
  readonly items: readonly PendingImage[];
  readonly spinner: boolean;
}

export const IDLE_PROGRESS: ImageProgressState = Object.freeze({ busy: false, index: 0, total: 0, items: Object.freeze([]), spinner: false });

export interface ImageProgress {
  get(): ImageProgressState;
  set(next: ImageProgressState): void;
  subscribe(listener: () => void): () => void;
}

export function createImageProgress(): ImageProgress {
  let state = IDLE_PROGRESS;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      if (next === state) return;
      state = next;
      for (const cb of [...listeners]) cb();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
