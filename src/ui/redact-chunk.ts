// 가리기 화면 덩어리 늦게 불러오기(5단계 B1 과제 11a — 계획 D23, 스펙 5.5·9.2).
//  - 가리기 화면(영역 층·「이 쪽의 가리기」 목록·확인 창)은 첫 화면 번들에 넣지 않고, 처음 「가리기」를 누를 때 동적 import 로 받는다.
//    vite 는 동적 import 마다 따로 덩어리(청크)를 만들고, 그 덩어리가 가져오는 CSS 도 따로 떼어 덩어리를 받을 때 <link> 로 함께 받는다
//    (context7 /vitejs/vite "CSS Code Splitting"·"Load Error Handling", 설치본 vite 8.4.1 dist/node/chunks/node.js 의 preload 도우미 확인).
//  - loadRedactUi() 는 약속 하나를 기억한다: 불러오는 중에 다시 불러도, 불러온 뒤에 다시 불러도 import 는 한 번.
//  - 실패하면 기억을 버린다 — 다음 부름(단추를 다시 누름)에서 다시 시도한다. vite 8.4 의 preload 도우미는 실패한 CSS <link> 를 다시 받고,
//    모듈 자체의 다시 받기는 브라우저 몫이다(HTML 표준 2026 개정 — 그 전 브라우저는 같은 주소의 실패를 기억할 수 있다).
//  - 덩어리 입구는 redact-ui.ts 다(11b·과제 12 가 영역 층·목록·확인 창을 거기 내보낸다).

import type { ToolId } from "../app/app-store.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 도구 단추가 보는 불러오기 단계 */
export type RedactLoad = "idle" | "loading" | "ready" | "failed";

export interface ChunkLoader<T> {
  /** 덩어리를 받는다(기억한 약속이 있으면 그것). 실패한 약속은 기억하지 않는다 */
  load(): Promise<T>;
  /** 이미 받은 모듈(없으면 null) — 받은 뒤의 화면이 동기로 쓴다 */
  loaded(): T | null;
  /** 받기를 마치면(loaded() 가 값을 준 뒤) 한 번 알린다 — useSyncExternalStore 의 구독(5단계 D 과제 15 — 다른 쪽의 문단 자리가 다시 그려지게). 돌려준 함수로 끊는다 */
  subscribe(f: () => void): () => void;
}

/** import 함수 하나를 약속 하나로 기억하는 불러오기(시험이 가짜 import 로 만든다) */
export function createChunkLoader<T>(importer: () => Promise<T>): ChunkLoader<T> {
  let pending: Promise<T> | null = null;
  let value: T | null = null;
  const subs = new Set<() => void>();
  return {
    load() {
      if (pending !== null) return pending;
      const p = (async () => importer())().then(
        (m) => {
          value = m;
          for (const f of [...subs]) f();
          return m;
        },
        (e: unknown) => {
          // 같은 약속을 들고 있는 동안의 부름은 같은 실패를 받고, 그 뒤의 부름은 새로 받는다
          if (pending === p) pending = null;
          throw e;
        },
      );
      pending = p;
      return p;
    },
    loaded: () => value,
    subscribe(f) {
      subs.add(f);
      return () => void subs.delete(f);
    },
  };
}

export type RedactUiModule = typeof import("./redact-ui.ts");

const redactUi = createChunkLoader<RedactUiModule>(() => import("./redact-ui.ts"));

/** 가리기 화면 덩어리를 받는다(약속 하나를 기억, 실패하면 다음 부름에서 다시 시도) */
export const loadRedactUi = (): Promise<RedactUiModule> => redactUi.load();

/** 이미 받은 가리기 화면 덩어리(없으면 null) */
export const redactUiLoaded = (): RedactUiModule | null => redactUi.loaded();

/** 덩어리를 받기 전·받지 못한 동안의 가리기 누르기: 아무것도 하지 않는다(도구는 덩어리를 받은 뒤에만 켜지므로 보통 오지 않는다) */
const IDLE_SESSION: ToolSession = { move() {}, finish() {}, cancel() {} };

/**
 * 개체 층(첫 화면 번들)의 넣기 도구 목록에 두는 가리기 대리 처리기(과제 11b). 누르는 순간 받은 덩어리의 처리기(redact-gesture.ts redactTool)에 넘긴다 —
 * 개체 층이 덩어리를 정적으로 가져오지 않게
 */
export const redactToolProxy: ToolHandler = {
  tools: new Set<ToolId>(["redact"]),
  begin: (ctx, tool, at, shift) => redactUi.loaded()?.redactTool.begin(ctx, tool, at, shift) ?? IDLE_SESSION,
};
