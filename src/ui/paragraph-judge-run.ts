// 문단 미리 판정의 한 걸음(5단계 D — 계획 D22, 개정 2 F12). useParagraphJudge 의 효과 몸통을 React 없이 시험할 수 있게 떼어 낸 것이다.
// 멈춤(paused — 한글 조합 중)에는 묻지 않고 기다림 표시도 내린다: 조합하는 동안 판정 자리가 흐려지거나 스피너가 돌지 않는다.
// 멈춤이 풀리면 효과가 다시 돌아(이 함수가 다시 불려) 지연 뒤 한 번 묻는다. 정리 함수는 앞 요청을 끊는다 — 늦은 답은 버린다. 문단 조각에만 든다.
import type { ParagraphJudgement } from "../core/paragraph-info.ts";

export interface JudgeSink {
  readonly pending: (v: boolean) => void;
  readonly failed: (v: boolean) => void;
  /** null = 앞 판정을 걷는다(끊김 — 바뀐 초안의 판정이 아니다) */
  readonly judged: (j: ParagraphJudgement | null) => void;
}
export interface JudgeRun {
  readonly paused: boolean;
  readonly delayMs: number;
  readonly judge: (signal: AbortSignal) => Promise<ParagraphJudgement>;
  readonly sink: JudgeSink;
  /** 끊김(취소)으로 던져진 것인가 — 실패로 치지 않는다 */
  readonly interrupted: (e: unknown) => boolean;
}

/** 돌려주는 것은 정리 함수(앞 요청을 끊는다). 멈춤이면 undefined */
export function runParagraphJudge(run: JudgeRun): (() => void) | undefined {
  if (run.paused) {
    run.sink.pending(false);
    return undefined;
  }
  const ctl = new AbortController();
  run.sink.pending(true);
  run.sink.failed(false);
  const timer = setTimeout(() => {
    run.judge(ctl.signal).then(
      (j) => { if (!ctl.signal.aborted) { run.sink.judged(j); run.sink.pending(false); } },
      // 끊김(문서가 바뀜 등 — 우리가 끊지 않은 것)은 실패로 치지 않되 기다림 표시는 내린다(스피너가 남지 않게). 앞 판정은 걷는다 — 바뀐 초안의
      // 판정처럼 보이지 않게(검토 m4). 다음 글 바꿈이나 끝내기가 다시 묻는다
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        if (run.interrupted(e)) run.sink.judged(null);
        else run.sink.failed(true);
        run.sink.pending(false);
      },
    );
  }, run.delayMs);
  return () => { clearTimeout(timer); ctl.abort(); };
}
