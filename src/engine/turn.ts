// 요청 하나가 도는 동안 그만두기를 확인하는 자리(4단계 B 최종 검토 I1 — session.ts 의 cancel). 세션이 만들고, 오래 도는 요청(찾아 바꾸기)이 계산 사이에 부른다.

/** check: 이벤트 루프에 한 번 양보한 뒤(그사이 온 그만두기 알림을 받는다) 그 요청을 그만두었으면 EngineError("cancelled") 를 던진다 */
export interface Turn {
  check(): Promise<void>;
}

/** 그만둘 수 없는 자리(시험·직접 부름) */
export const NO_TURN: Turn = { check: async () => undefined };
