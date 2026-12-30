// 창고의 flushDraft 에 거는 자리 하나(5단계 C 과제 15 고침 2 — N2). 입력 중이거나 글꼴을 기다리는 칸이 hold, 끝나면 release.
// 칸이 사라질 때는 자동으로 뗀다. commit 은 렌더가 바뀌어도 같은 함수여야 한다(useCallback).
// 글꼴을 기다리거나 못 받아 아직 넣지 못한 값은 unsent(true) 로 센다 — FormBar 가 알리고 [다시 시도]를 둔다(고침 3 I2). release 는 그 셈도 뗀다.
import { useEffect, useMemo, useRef } from "react";
import type { DraftCommit, FormStore } from "../app/form-store.ts";

export interface DraftSlot {
  readonly hold: () => void; readonly release: () => void;
  /** 아직 넣지 못한 값이 있는가(참이면 셈에 더하고, 거짓이면 뗀다) */
  readonly unsent: (on: boolean) => void;
}

export function useDraftSlot(store: FormStore, commit: DraftCommit): DraftSlot {
  const off = useRef<(() => void) | null>(null);
  const count = useRef<(() => void) | null>(null);
  const slot = useMemo<DraftSlot>(() => {
    const unsent = (on: boolean) => {
      if (on) count.current ??= store.holdUnsent();
      else (count.current?.(), (count.current = null));
    };
    return {
      hold: () => void (off.current ??= store.addDraft(commit)),
      release: () => { off.current?.(); off.current = null; unsent(false); },
      unsent,
    };
  }, [store, commit]);
  useEffect(() => slot.release, [slot]);
  return slot;
}

/**
 * 칸이 사라질 때 보낸 commit 의 결과가 아직 약속이면, 풀릴 때까지 창고의 flushDraft 에 따로 걸어 둔다 — 쪽 이동 직후의 내려받기도
 * 그 값을 기다린다(고침 3 M3). 칸 자신의 자리는 그보다 먼저·나중에 떼여도 상관없다
 */
export function holdUntilSettled(store: FormStore, result: boolean | Promise<boolean>): void {
  if (typeof result === "boolean") return;
  const off = store.addDraft(() => result);
  void result.then(off, off);
}
