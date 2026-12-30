// 과제 16 시험 도우미: [찾은 곳 가리기 표시] 흐름을 가짜 엔진(부를 때마다 약속 하나 — 시험이 풀거나 거절)으로 만든다.
import type { DocState } from "../../core/doc-state.ts";
import type { RedactFindProgress, RedactFindResult } from "../../engine/protocol-remnant.ts";
import { createFindMarkFlow } from "../redact-find-flow.ts";
import { findReady, P, Q } from "./find-mark.ts";

export interface Call { state: DocState; query: string; onProgress: (p: RedactFindProgress) => void; signal: AbortSignal; resolve(r: RedactFindResult): void; reject(e: unknown): void }

export function setup(load: () => Promise<unknown> = () => Promise.resolve()) {
  const store = findReady();
  const calls: Call[] = [];
  const engine = {
    redactFind: (state: DocState, query: string, _a: unknown, onProgress: Call["onProgress"], signal: AbortSignal) =>
      new Promise<RedactFindResult>((resolve, reject) => void calls.push({ state, query, onProgress, signal, resolve, reject })),
  };
  const flow = createFindMarkFlow({ store, engine, payload: () => ({ images: {}, fonts: {} }) as never });
  return { store, calls, flow, start: () => flow.start(load) };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));
export const mark = (s: ReturnType<typeof setup>) => s.store.getState().findMark;
export const RESULT: RedactFindResult = { pages: [{ page: P, rects: [[10, 10, 60, 20]] }, { page: Q, rects: [[30, 30, 90, 40]] }], matches: 2, capped: 0, unplaced: 0, unreadPages: 0 };
