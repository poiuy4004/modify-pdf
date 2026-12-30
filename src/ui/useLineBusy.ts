// 줄 하나가 엔진을 기다리는 서식 바꾸기·되돌리기 중인가(4단계 B 과제 10 — 흐름의 busy·subscribeBusy, 과제 8). 속성 패널의 서식 묶음과 줄 편집
// 정보 상자의 [원래대로]가 함께 쓴다: 바쁜 줄의 컨트롤은 누르는 즉시(지연 없이) aria-disabled 로 막는다. 스피너의 지연·유지는 useDelayGate.
import { useCallback, useSyncExternalStore } from "react";
import type { LineFlow } from "../app/line-flow.ts";
import type { PageId } from "../core/doc-state.ts";

export function useLineBusy(flow: Pick<LineFlow, "busy" | "subscribeBusy">, page: PageId, line: number): boolean {
  const get = useCallback(() => flow.busy(page, line), [flow, page, line]);
  return useSyncExternalStore(flow.subscribeBusy, get);
}
