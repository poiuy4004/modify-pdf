import { useRef, type RefObject } from "react";
import type { SplitKind, SplitState } from "../app/app-store.ts";
import type { Splitter } from "../app/split-run.ts";
import { SPLIT_TOO_LARGE_TEXT } from "../app/split-text.ts";
import { splitBlocked, splitPreview, splitRanges, type SplitMode } from "../core/split-plan.ts";
import { SPLIT_BUTTON_ID } from "./edit-actions.ts";
import { SplitModes } from "./SplitModes.tsx";
import { SplitNotices } from "./SplitNotices.tsx";
import { SplitProgress } from "./SplitProgress.tsx";
import { useDialogFocus } from "./useDialogFocus.ts";
import { useSplitFocus } from "./useSplitFocus.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";
import "./LiveStatus.css";
import "./SplitDialog.css";

interface Props {
  /** 지금 문서의 쪽 수 */
  pageCount: number;
  /** 선택한 쪽의 자리(0부터, 문서 순서) — 「선택한 쪽 앞에서」의 시작 자리 */
  starts: readonly number[];
  split: SplitState;
  splitter: Splitter;
}

/** 입력 글자 → 쪽 수. 숫자만 있는 글자가 아니면 NaN(막는 이유 「1 이상의 정수」가 보인다) */
const parseN = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN);

function modeOf(kind: SplitKind, nText: string, starts: readonly number[]): SplitMode {
  if (kind === "every") return { kind, n: parseN(nText) };
  if (kind === "before") return { kind, starts };
  return { kind };
}

// 나누기 대화상자(과제 15, 스펙 4.5): 방식 고르기 → 미리보기 한 줄(바로 다시 계산) → [나누기] → 진행률 바 → (안내 확인) → 저장.
// 포커스는 1단계 대화상자 규칙(useDialogFocus): 열리면 제목, 안에서 Tab 이 돌고, Esc·[닫기]는 닫기(만드는 중이면 취소),
// 닫히면 [나누기] 버튼으로. 막힌 실행 버튼은 aria-disabled(포커스가 남는다). 미리보기·이유는 aria-live="polite".
// 고른 방식·입력은 나누기 상태(split.choice)에 둔다 — 바꿔 열기 경고에 가려졌다 다시 그려져도 만드는 방식이 보인다(과제 15 검토 B-1).
// 실패 뒤 실행 단추는 [다시 시도]. 4GB 초과는 같은 방식으로 다시 해도 같으므로 실행 단추를 빼고 [닫기]만 두며 문구가 조각 수를
// 줄이라고 한다(스펙 5.5, 과제 15 검토 B-6·최종 검토 Minor 9). 방식·N 을 바꾸면 오류가 걷혀 [나누기]가 다시 보인다(split-reduce.ts).
export function SplitDialog({ pageCount, starts, split, splitter }: Props) {
  const { kind, nText } = split.choice;
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useDialogFocus(dialogRef, headingRef, splitter.close, SPLIT_BUTTON_ID);
  const { runRef, closeRef, onFocus } = useSplitFocus(dialogRef, headingRef);
  const mode = modeOf(kind, nText, starts);
  const blocked = splitBlocked(pageCount, mode);
  const running = split.progress !== null;
  const disabled = blocked !== null || running;
  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        className="dialog split-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-title"
        aria-busy={running || undefined}
        onFocus={onFocus}
      >
        <h2 id="split-title" className="panel__title" ref={headingRef} tabIndex={-1}>
          나누기
        </h2>
        {split.notices !== null ? (
          <SplitNotices lines={split.notices} onSave={() => splitter.answer(true)} onCancel={() => splitter.answer(false)} />
        ) : (
          <>
            <SplitModes kind={kind} onKind={(k: SplitKind) => splitter.choose({ kind: k, nText })} nText={nText}
              onNText={(text) => splitter.choose({ kind: "every", nText: text })} hasSelection={starts.length > 0} disabled={running} />
            <p className={blocked === null ? "split-dialog__preview" : "split-dialog__preview split-dialog__preview--blocked"} aria-live="polite">
              {blocked ?? splitPreview(splitRanges(pageCount, mode))}
            </p>
            {split.progress !== null && <SplitProgress done={split.progress.done} total={split.progress.total} onCancel={splitter.cancel} />}
            {split.error !== null && (
              <p className="split-dialog__error" role="alert">
                {split.error}
              </p>
            )}
            <SplitActions error={split.error} disabled={disabled} onRun={() => splitter.start(mode)} onClose={splitter.close} runRef={runRef} closeRef={closeRef} />
          </>
        )}
      </div>
    </div>
  );
}

interface ActionsProps {
  error: string | null;
  disabled: boolean;
  onRun: () => void;
  onClose: () => void;
  runRef: RefObject<HTMLButtonElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
}

/** 실행·닫기 단추. 4GB 초과면 실행 단추를 빼고 [닫기]만 둔다. 막힌 실행 단추는 aria-disabled(포커스가 남는다) */
function SplitActions({ error, disabled, onRun, onClose, runRef, closeRef }: ActionsProps) {
  return (
    <div className="panel__actions">
      {error !== SPLIT_TOO_LARGE_TEXT && (
        <button ref={runRef} type="button" className="btn btn--primary" aria-disabled={disabled || undefined} onClick={() => disabled || onRun()}>
          {error === null ? "나누기" : "다시 시도"}
        </button>
      )}
      <button ref={closeRef} type="button" className="btn" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}
