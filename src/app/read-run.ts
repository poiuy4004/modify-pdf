// 파일 하나를 읽는 한 번의 실행: 진행량을 알리고(드물게), 끝나면 바로 opening 으로 넘기며, 실패는 오류 상태로 바꾼다.
import type { AppStore } from "./app-store.ts";
import type { ReadOptions } from "./read-file.ts";

// 진행량 알림이 너무 잦으면 화면만 바빠진다. 이 간격(ms)보다 촘촘하게는 보내지 않는다.
export const PROGRESS_INTERVAL_MS = 50;

export interface ReadRunArgs {
  store: AppStore;
  file: File;
  notice: string | null;
  signal: AbortSignal;
  isCurrent: () => boolean; // 취소되거나 새 파일이 오면 거짓 — 늦게 온 결과를 버린다
  readAll: (file: File, options: ReadOptions) => Promise<Uint8Array>;
  consume: (bytes: Uint8Array, file: File) => void;
  now: () => number;
}

export async function runRead(args: ReadRunArgs): Promise<void> {
  const { store, file, signal, isCurrent } = args;
  store.dispatch({ type: "read-started", name: file.name, total: file.size, notice: args.notice });
  let lastSent = Number.NEGATIVE_INFINITY;
  try {
    const bytes = await args.readAll(file, {
      signal,
      onProgress(loaded) {
        const now = args.now();
        if (!isCurrent() || now - lastSent < PROGRESS_INTERVAL_MS) return;
        lastSent = now;
        store.dispatch({ type: "read-progress", loaded });
      },
    });
    if (!isCurrent()) return;
    store.dispatch({ type: "read-finished" }); // 100% 에서 바로 다음 단계로
    args.consume(bytes, file);
  } catch {
    if (!isCurrent()) return; // 취소는 오류가 아니다
    store.dispatch({ type: "failed", reason: "read-failed", name: file.name });
  }
}
