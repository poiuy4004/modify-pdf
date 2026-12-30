import { startTransition, useCallback, useEffect, useState } from "react";

/** 처음에 붙일 항목 수: 키 큰 패널(약 1,000px)도 채우고 남는다(A4 썸네일 항목 ≈ 220px) */
export const STAGED_FIRST = 24;
/** 이어서 한 번에 붙일 항목 수: 한 번에 수십 ms 를 넘지 않게(3,000개를 한꺼번에 붙이면 약 120ms 막혔다) */
export const STAGED_CHUNK = 400;

/** 브라우저가 쉴 때 한 번 부른다. requestIdleCallback 이 없으면(Safari) 다음 작업으로 */
function whenIdle(cb: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(cb, { timeout: 500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
}

/**
 * 긴 목록을 나눠 붙인다: 처음에는 앞의 STAGED_FIRST 개(그리고 from 근처까지)만, 나머지는 쉴 때마다 STAGED_CHUNK 개씩
 * 전환(startTransition)으로 붙인다. 3,000쪽 문서를 열 때 목록 전체를 한 번에 만들면 첫 쪽이 늦게 뜬다.
 * 돌려주는 값: shown = 지금 붙일 항목 수. 붙이지 않은 자리는 부르는 쪽이 높이만 잡아 둔다(스크롤 막대가 처음부터 맞게).
 * reach(pos) = 그 자리까지 바로(전환 없이) 붙인다 — 키로 아직 없는 항목에 가려 할 때 키를 버리지 않게(과제 11 검토 1).
 * 부르는 쪽은 flushSync 안에서 불러 그 자리 항목이 DOM 에 생긴 뒤 포커스한다.
 */
export function useStagedMount(total: number, from: number): { shown: number; reach: (pos: number) => void } {
  const [mounted, setMounted] = useState(() => Math.min(total, Math.max(STAGED_FIRST, from + STAGED_FIRST)));
  const shown = Math.min(mounted, total);
  useEffect(() => {
    if (shown >= total) return;
    return whenIdle(() => startTransition(() => setMounted((n) => Math.min(total, n + STAGED_CHUNK))));
  }, [shown, total]);
  const reach = useCallback((pos: number) => setMounted((n) => Math.max(n, Math.min(total, pos + 1))), [total]);
  return { shown, reach };
}
