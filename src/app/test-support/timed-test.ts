// 시험 전용(4단계 C 과제 10 수정 2): 끝나지 않을 수 있는 약속(워커 답·받기·사용자 고르기)을 기다리는 시험에 시험별 시간 상한을 건다 —
// 고장이 npm test 를 멈춰 세우지 않고 실패로 나오게. node:test 의 test(name, { timeout }, fn) 를 그대로 감싼다.
import { test as base } from "node:test";

/** 한 시험의 상한(이 시험들은 가짜만 써서 수 밀리초에 끝난다 — 넉넉히) */
export const TEST_TIMEOUT_MS = 10_000;

export function test(name: string, fn: () => unknown): void {
  void base(name, { timeout: TEST_TIMEOUT_MS }, fn as () => Promise<void>);
}
