// 문단 입력 칸의 판정 자리(5단계 D — GC7·GC8): 같은 자리에 네 상태 — 판정 중(지연 스피너 200ms·유지 300ms, 앞 판정은 흐리게 그대로)·오류 + [다시 시도]·
// 빈 결과(판정 전·그대로 — 한 줄 높이만 잡는다)·정상(거절 까닭 또는 다시 나눈 줄 수). 거절은 색과 아이콘으로 함께 가른다.
// 끝낼 때 겹침이면 알림 + [적용]·[취소](스펙 8.2 — 알림이 뜨면 [적용] 에 포커스). font = 글꼴 고르기 자리(늘 붙어 있어야 한다 — 떼면 고른 글꼴을 놓는다).
// 문단 조각에만 든다.
import { useEffect, useRef, type JSX, type ReactNode } from "react";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { Spinner } from "./Spinner.tsx";

/** 판정 자리의 글. lines = 문단의 줄 번호들(거절의 line 은 원본 줄 번호 — D37) */
export function verdictText(j: ParagraphJudgement | null, failed: boolean, lines: readonly number[]): string {
  if (failed) return PARAGRAPH_TEXT.failed;
  if (j === null) return "";
  if (!j.ok) return paragraphRefusalText(j.reason, j.line, lines);
  return j.unchanged ? "" : `${j.verdict.lines}줄로 다시 흘립니다.`;
}

interface Props {
  readonly shown: ParagraphJudgement | null; readonly lines: readonly number[]; readonly pending: boolean; readonly spin: boolean; readonly failed: boolean;
  readonly confirm: boolean; readonly settling: boolean; readonly onRetry: () => void; readonly onAccept: () => void; readonly onDismiss: () => void;
  readonly font?: ReactNode;
}

export function ParagraphVerdictNote(p: Props): JSX.Element {
  const text = verdictText(p.shown, p.failed, p.lines);
  const refused = p.failed || (p.shown !== null && !p.shown.ok);
  return (
    <>
      <div className="paragraph-editor__verdict" role="status" aria-live="polite" aria-busy={p.pending || p.settling || undefined}>
        <span className="paragraph-editor__spin" aria-hidden="true">{p.spin && <Spinner />}</span>
        {p.spin && <span className="visually-hidden">{PARAGRAPH_TEXT.judging}</span>}
        <p className="paragraph-editor__verdict-text" data-refused={refused || undefined} data-stale={(p.pending && !p.failed) || undefined}>
          {refused && text !== "" && <span className="line-editor__icon" aria-hidden="true">!</span>}
          {text}
          {p.failed && <button type="button" className="btn paragraph-editor__btn" onClick={p.onRetry}>{PARAGRAPH_TEXT.retry}</button>}
        </p>
      </div>
      {p.font}
      {p.confirm && <OverlapNotice settling={p.settling} onAccept={p.onAccept} onDismiss={p.onDismiss} />}
    </>
  );
}

function OverlapNotice({ settling, onAccept, onDismiss }: { readonly settling: boolean; readonly onAccept: () => void; readonly onDismiss: () => void }): JSX.Element {
  const apply = useRef<HTMLButtonElement>(null);
  useEffect(() => apply.current?.focus({ preventScroll: true }), []);
  return (
    <div className="paragraph-editor__overlap" role="alertdialog" aria-label={PARAGRAPH_TEXT.overlap}>
      <span>{PARAGRAPH_TEXT.overlap}</span>
      <button ref={apply} type="button" className="btn paragraph-editor__btn" aria-disabled={settling || undefined} onClick={() => void (!settling && onAccept())}>{PARAGRAPH_TEXT.overlapApply}</button>
      <button type="button" className="btn paragraph-editor__btn" onClick={onDismiss}>{PARAGRAPH_TEXT.overlapCancel}</button>
    </div>
  );
}
