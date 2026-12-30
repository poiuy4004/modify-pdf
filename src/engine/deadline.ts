// 진단 전체가 나눠 쓰는 하나의 시간 마감. 스캔(쪽 읽기·스트림 풀기·인라인 그림 끝 찾기·/XObject 이름 맵)과
// 서명 세기가 같은 시계를 본다. 구조 상한·바이트 예산이 결정적 방어이고, 이것은 그 사이로 새는 비용의 최종 안전망이다.

/**
 * 진단 전체의 마감(ms). 목표는 diagnose 가 2초 안에 끝나는 것이다. 마감 뒤에도 확인과 확인 사이의 한 덩어리
 * (가장 큰 것: 스트림 하나 풀기 — 겹 수·원본·가운데 겹 상한 아래에서 이 PC 실측 최악 약 100ms)는 끝까지 돌므로
 * 여유를 둔다. 이 PC 보다 몇 배 느린 기기에서도 그 덩어리가 여유(500ms) 안에 들도록 1.5초로 잡았다.
 * 실문서 최대는 samples 58개에서 약 180~230ms.
 */
export const DIAGNOSE_TIME_LIMIT_MS = 1500;

export interface DeadlineOptions {
  /** 시계(ms). 기본은 performance.now(워커에서도 쓸 수 있다) — 테스트는 가짜 시계를 넣는다 */
  now?: () => number;
  /** 마감까지의 시간. 기본 DIAGNOSE_TIME_LIMIT_MS */
  timeLimitMs?: number;
}

export interface Deadline {
  readonly now: () => number;
  /** 마감 시각(now 기준) */
  readonly at: number;
  /** 한 번 지나면 계속 true(시계가 되돌아가도) */
  expired: boolean;
}

export function createDeadline(options: DeadlineOptions = {}): Deadline {
  const now = options.now ?? (() => performance.now());
  return { now, at: now() + (options.timeLimitMs ?? DIAGNOSE_TIME_LIMIT_MS), expired: false };
}

/** 시계를 보고 마감이 지났는지 */
export function deadlinePassed(deadline: Deadline): boolean {
  if (!deadline.expired && deadline.now() > deadline.at) deadline.expired = true;
  return deadline.expired;
}
