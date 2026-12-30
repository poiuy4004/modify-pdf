// 문단 초안의 미리 판정(5단계 D — GC7: 판정 자리의 스피너, 앞 판정은 그대로 둔다). 초안이 바뀌면 앞 요청을 끊고 다시 묻는다(늦은 답은 버린다).
// paused(한글 조합 중 — D22)에는 묻지 않고 기다림 표시도 내린다: 낱자 상태의 글로 "없는 글자"가 번쩍이지 않게. 조합이 끝나면 한 번 묻는다.
// 효과의 몸통은 paragraph-judge-run.ts(React 없이 시험한다 — 개정 2 F12). 문단 조각에만 든다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ParagraphDraft, ParagraphFlow } from "../app/paragraph-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import { LINE_JUDGE_DELAY_MS } from "../core/limits.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { isInterruption } from "../engine/errors.ts";
import { runParagraphJudge, type JudgeSink } from "./paragraph-judge-run.ts";

export interface ParagraphJudging { readonly judgement: ParagraphJudgement | null; readonly pending: boolean; readonly failed: boolean; readonly retry: () => void }

/** paused(조합 중)에는 묻지 않고 pending 도 거짓이다 — 조합이 끝나면 한 번 묻는다(I10·F12) */
export function useParagraphJudge(flow: ParagraphFlow, page: PageId, draft: ParagraphDraft, paused: boolean): ParagraphJudging {
  const [judgement, setJudgement] = useState<ParagraphJudgement | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const key = `${draft.lines.join(",")}|${draft.text}|${draft.font?.key ?? ""}|${nonce}`;
  const latest = useRef(draft);
  latest.current = draft;
  const sink = useMemo((): JudgeSink => ({ pending: setPending, failed: setFailed, judged: setJudgement }), []);
  useEffect(
    () => runParagraphJudge({ paused, delayMs: LINE_JUDGE_DELAY_MS, judge: (signal) => flow.judge(page, latest.current, signal), sink, interrupted: isInterruption }),
    [flow, page, key, paused, sink],
  );
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { judgement, pending, failed, retry };
}
