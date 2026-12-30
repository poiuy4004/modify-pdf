// 문단 끝내기(5단계 D — 스펙 8.2, 계획 D17·D22): 판정 → 받아지면 넣고 닫는다. 겹침이면 넣지 않고 알림을 띄운다([적용] 이 accept 로 다시 부른다).
// 기다리는 동안 settling(단추·입력란을 즉시 막는다 — GC7). 엔진이 던지면 미리 판정을 다시 묻는다(판정 자리가 오류 + [다시 시도] 를 보인다).
// 두 번 누름은 ref 로 막는다(그리기 전의 둘째 Enter 도). 문단 조각에만 든다.
import { useRef, useState } from "react";
import type { ParagraphDraft, ParagraphFlow } from "../app/paragraph-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";

export interface ParagraphFinishing {
  readonly settling: boolean;
  /** 겹침 알림이 떠 있다 */
  readonly confirm: boolean;
  /** 끝내기가 돌려준 판정(거절이면 판정 자리에 보인다). 글을 고치면 지운다(reset) */
  readonly finished: ParagraphJudgement | null;
  readonly finish: (acceptOverlap: boolean) => Promise<void>;
  readonly reset: () => void;
}

export function useParagraphFinish(flow: Pick<ParagraphFlow, "finish">, page: PageId, draft: ParagraphDraft, onDone: () => void, onError: () => void): ParagraphFinishing {
  const [settling, setSettling] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finished, setFinished] = useState<ParagraphJudgement | null>(null);
  const busy = useRef(false);
  const finish = async (acceptOverlap: boolean): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setSettling(true);
    try {
      const j = await flow.finish(page, draft, acceptOverlap);
      setFinished(j);
      if (j.ok && !j.unchanged && j.verdict.overlap && !acceptOverlap) setConfirm(true);
      else if (j.ok) onDone();
      else setConfirm(false);
    } catch {
      setFinished(null);
      onError();
    } finally {
      busy.current = false;
      setSettling(false);
    }
  };
  return { settling, confirm, finished, finish, reset: () => { setFinished(null); setConfirm(false); } };
}
