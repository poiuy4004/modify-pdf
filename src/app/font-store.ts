// 글꼴 창고(3단계 과제 15, 계획 설계 결정 17·24): 보유 글꼴을 열쇠마다 한 번 받아(font-io.ts fetchFont) 세션 메모리에 든다.
// 엔진 짐(engine-payload.ts FontSource.bytes)은 ready 인 글꼴만 준다. 화면은 state·subscribe 로 진행률 바·오류를 그린다.
//  - ensure: 이미 받았으면 true, 받는 중이면 같은 약속, 아니면 받기 시작. 취소·실패면 false(실패는 failed 와 이유).
//  - cancel: 받는 중이면 끊고 idle 로(약속은 곧바로 false). 늦게 온 결과는 시도 번호로 버린다.
//  - 진행(received)은 뒤로 가지 않는다(진행률 바 규칙).
import type { FontKey } from "../core/objects.ts";
import type { FontSource } from "./engine-payload.ts";
import { FontFetchError, type fetchFont } from "./font-io.ts";
import { FONT_FILES } from "./font-manifest.ts";

export type FontState =
  | { readonly status: "idle" }
  | { readonly status: "loading"; readonly received: number; readonly total: number }
  | { readonly status: "ready" }
  | { readonly status: "failed"; readonly reason: string };

export interface FontStore extends FontSource {
  state(key: FontKey): FontState;
  /** 받으면 true, 취소·실패 false. 이미 받는 중이면 같은 약속 */
  ensure(key: FontKey): Promise<boolean>;
  cancel(key: FontKey): void;
  subscribe(l: () => void): () => void;
}

interface Attempt {
  readonly n: number;
  readonly abort: AbortController;
  readonly promise: Promise<boolean>;
  settle(ok: boolean): void;
}

const IDLE: FontState = Object.freeze({ status: "idle" });
const READY: FontState = Object.freeze({ status: "ready" });

/** 창고의 속 상태(createFontStore 와 startAttempt 가 함께 본다 — 검토 M6 으로 함수를 나눴다) */
interface Shelf {
  readonly fetcher: typeof fetchFont;
  readonly states: Map<FontKey, FontState>;
  readonly bytes: Map<FontKey, Uint8Array>;
  readonly attempts: Map<FontKey, Attempt>;
  readonly listeners: Set<() => void>;
  seq: number;
}

function setState(sh: Shelf, key: FontKey, s: FontState): void {
  sh.states.set(key, s);
  for (const l of [...sh.listeners]) l();
}

/** 받기 한 번을 시작한다. 늦게 온 결과·진행은 시도 번호(n)로 버린다 */
function startAttempt(sh: Shelf, key: FontKey): Attempt {
  const file = FONT_FILES[key];
  const n = ++sh.seq;
  const current = () => sh.attempts.get(key)?.n === n;
  let settle!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => (settle = r));
  const attempt: Attempt = { n, abort: new AbortController(), promise, settle };
  sh.attempts.set(key, attempt);
  setState(sh, key, { status: "loading", received: 0, total: file.bytes });
  const progress = (received: number, total: number) => {
    const s = sh.states.get(key);
    if (!current() || s?.status !== "loading" || received <= s.received) return;
    setState(sh, key, { status: "loading", received: Math.min(received, total), total });
  };
  sh.fetcher(file, progress, attempt.abort.signal).then(
    (got) => {
      if (!current()) return;
      sh.attempts.delete(key);
      sh.bytes.set(key, got);
      setState(sh, key, READY);
      settle(true);
    },
    (e: unknown) => {
      if (!current()) return;
      sh.attempts.delete(key);
      const reason = e instanceof FontFetchError ? e.reason : "network";
      setState(sh, key, reason === "cancelled" ? IDLE : { status: "failed", reason });
      settle(false);
    },
  );
  return attempt;
}

export function createFontStore(fetcher: typeof fetchFont): FontStore {
  const sh: Shelf = { fetcher, states: new Map(), bytes: new Map(), attempts: new Map(), listeners: new Set(), seq: 0 };
  return {
    bytes: (key) => sh.bytes.get(key) ?? null,
    state: (key) => sh.states.get(key) ?? IDLE,
    ensure(key) {
      if (sh.bytes.has(key)) return Promise.resolve(true);
      return (sh.attempts.get(key) ?? startAttempt(sh, key)).promise;
    },
    cancel(key) {
      const a = sh.attempts.get(key);
      if (a === undefined) return;
      sh.attempts.delete(key);
      a.abort.abort();
      setState(sh, key, IDLE);
      a.settle(false);
    },
    subscribe(l) {
      sh.listeners.add(l);
      return () => void sh.listeners.delete(l);
    },
  };
}
