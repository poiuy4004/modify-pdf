// 스피너를 언제 보일지 정하는 순수 상태 기계(스펙 4.4).
// busy 가 200ms 이어져야 보이고, 한 번 보이면 최소 300ms 는 유지한다. 시계는 바깥에서 now 로 넣는다.

export const SPINNER_DELAY_MS = 200;
export const SPINNER_MIN_MS = 300;

export interface GateState {
  readonly busy: boolean;
  readonly visible: boolean;
  readonly busySince: number | null;
  readonly shownAt: number | null;
}

export const initialGate: GateState = { busy: false, visible: false, busySince: null, shownAt: null };

export type GateEvent = { type: "start" | "stop" | "tick"; now: number };

export function gateStep(s: GateState, event: GateEvent): GateState {
  const { now } = event;
  switch (event.type) {
    case "start":
      // 이미 바쁜 상태에서 다시 불리면(StrictMode 의 이중 실행 등) 시작 시각을 유지한다
      return s.busy ? s : { ...s, busy: true, busySince: now };
    case "stop":
      return settle({ ...s, busy: false, busySince: null }, now);
    case "tick":
      if (s.busy && !s.visible && s.busySince !== null && now - s.busySince >= SPINNER_DELAY_MS) {
        return { ...s, visible: true, shownAt: now };
      }
      return s.busy ? s : settle(s, now);
  }
}

// 쉬는 상태에서 최소 유지 시간이 지났으면 감춘다
function settle(s: GateState, now: number): GateState {
  if (s.visible && s.shownAt !== null && now - s.shownAt >= SPINNER_MIN_MS) {
    return { ...s, visible: false, shownAt: null };
  }
  return s;
}

// 다음 tick 이 필요한 시각(밀리초). 필요 없으면 null. 이미 지난 시각이면 now 를 돌려준다.
export function nextWake(s: GateState, now: number): number | null {
  if (s.busy && !s.visible && s.busySince !== null) return Math.max(now, s.busySince + SPINNER_DELAY_MS);
  if (!s.busy && s.visible && s.shownAt !== null) return Math.max(now, s.shownAt + SPINNER_MIN_MS);
  return null;
}
