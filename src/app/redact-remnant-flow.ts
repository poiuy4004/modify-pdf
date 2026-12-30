// 확인 창 「남을 곳」 절의 행동 둘(5단계 B3 과제 15 — 계획 D13·D21, GC7 표). redact-flow.ts 가 흐름에 붙인다.
//  - mark: [그곳도 가리기 표시]·[같은 그림도 가리기 표시]. 영역 더하기는 동기라 표시가 없다. 더해서 문서가 바뀌면 흐름이 다시 계산한다
//    (기존 진행률 바 + "문서가 바뀌어 다시 계산합니다" — GC7 표). 더한 것이 없으면(막힘·상한) 확인 창은 그대로다.
//  - toggle: 이번 선택(chosen)만 뒤집는다. 상태 안의 동기 값이라 표시가 없다(GC7 표). 잠긴 토글은 리듀서가 받지 않는다.
import type { ScrubFlag } from "../core/remnant-report.ts";
import type { AppStore } from "./app-store.ts";
import type { RemnantMarkWhich } from "./redact-remnant-reduce.ts";

export function markRemnants(store: AppStore, which: RemnantMarkWhich, restart: () => void): void {
  const before = store.getState().doc?.history.present;
  store.dispatch({ type: "redact-remnant-mark", which });
  if (store.getState().doc?.history.present !== before) restart();
}

export function toggleScrub(store: AppStore, scrub: ScrubFlag): void {
  store.dispatch({ type: "redact-scrub-toggle", scrub });
}
