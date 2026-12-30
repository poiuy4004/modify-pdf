// 기존 그림 편집 판정 중 표시(5단계 A 과제 6 — 개정 1 D18′). 끌기(useImageDrawPointer)·화살표·지우기(image-draw-keys)가 함께 쓴다:
// 판정 하나가 도는 동안 다른 끌기·키는 받지 않고, 그림 층(ImageDrawLayer)은 그 그림의 결과 자리(delta) 윤곽과 가운데 지연 스피너를 그린다.
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";

/** 판정 중인 그림: 쪽·그리기, 판정 중인 이번 변환(지우기는 null — 지금 자리에 윤곽) */
export interface ImageBusy {
  readonly page: PageId;
  readonly draw: number;
  readonly delta: Matrix | null;
  /** 표시를 막대(ImageDrawBar — 단추 안 스피너·진행률 바)가 한다: 그림 층은 가운데 스피너를 그리지 않는다(한 작업에 표시 하나 — 과제 7) */
  readonly quiet?: true;
}

export interface ImageBusyStore {
  get(): ImageBusy | null;
  /** 판정 하나를 돌린다. 이미 돌고 있으면 job 을 부르지 않고 null. 끝나면(던져도) 비운다 */
  run<T>(busy: ImageBusy, job: () => Promise<T>): Promise<T> | null;
  subscribe(listener: () => void): () => void;
}

export function createImageBusy(): ImageBusyStore {
  let now: ImageBusy | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ImageBusy | null): void => {
    now = next;
    for (const l of [...listeners]) l();
  };
  return {
    get: () => now,
    run(busy, job) {
      if (now !== null) return null;
      set(busy);
      return job().finally(() => set(null));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
