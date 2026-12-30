// 줄 입력 칸 아래 판정 자리(4단계 A 과제 13, 스펙 5.6 — 같은 자리에 표시 하나). 무엇을 보일지는 line-verdict-view.ts 가 정한다.
//  진행률 바(찍힌 글자 집합 — 지연 없이 즉시, 쪽 n/N) / 판정 중 스피너(200ms 지연·300ms 유지, 앞 판정은 흐리게 그대로) / 갈래 문구 /
//  거절 까닭(오류 색 + 아이콘 — 색만으로 가르지 않는다) / 실패 문구 + [다시 시도](+ 미리보기 실패면 [원래대로]).
//  영역은 role="status"·aria-live="polite"(거절 문구를 한 번 낭독 — 흐름의 finish 는 line-status 를 내지 않는다), 기다리는 동안 aria-busy.
//  한 줄 높이를 미리 잡아(CSS min-height) 판정이 바뀌어도 칸이 흔들리지 않는다.
import { LINE_TEXT } from "../app/line-text.ts";
import type { PageBlock } from "../core/line-info.ts";
import type { LineDraft } from "./line-session.ts";
import { verdictView } from "./line-verdict-view.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";

interface Props {
  readonly draft: LineDraft;
  readonly pageBlock?: PageBlock;
  /** [다시 시도] */
  readonly onRetry: () => void;
  /** [원래대로](미리보기가 실패한 편집을 없앤다) — 없으면 단추가 없다 */
  readonly onRevert?: () => void;
}

export function LineVerdictNote({ draft, pageBlock, onRetry, onRevert }: Props) {
  const view = verdictView(draft, pageBlock);
  const busy = view.kind === "progress" || ((view.kind === "lines" || view.kind === "refused") && view.busy);
  const spin = useDelayGate(view.kind !== "progress" && busy);
  return (
    <div className="line-editor__verdict" role="status" aria-live="polite" aria-busy={busy || undefined}>
      {view.kind === "progress" && <ProgressBar label={LINE_TEXT.glyphSet} value={view.next} max={view.total} detail={`${view.next}/${view.total}쪽`} />}
      {spin && (
        <span className="line-editor__judging">
          <Spinner />
          <span className="visually-hidden">{LINE_TEXT.judging}</span>
        </span>
      )}
      {view.kind === "lines" && view.lines.length > 0 && (
        <ul className="line-editor__lines" data-dim={view.dim ? "" : undefined}>
          {view.lines.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      {view.kind === "refused" && (
        <p className="line-editor__refused" data-dim={view.dim ? "" : undefined}>
          <span className="line-editor__icon" aria-hidden="true">!</span>
          {view.text}
        </p>
      )}
      {view.kind === "failed" && (
        <p className="line-editor__refused">
          <span className="line-editor__icon" aria-hidden="true">!</span>
          {LINE_TEXT.failedApply}{" "}
          <button type="button" className="btn line-editor__btn" onClick={onRetry}>{LINE_TEXT.retry}</button>
          {onRevert !== undefined && <button type="button" className="btn line-editor__btn" onClick={onRevert}>{LINE_TEXT.revert}</button>}
        </p>
      )}
    </div>
  );
}
