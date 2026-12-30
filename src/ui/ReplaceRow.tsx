// 찾기 창의 바꾸기 줄(4단계 B 과제 11 — 스펙 5.5, 계획 D18·D29·D30): [바꿀 말][바꾸기][모두 바꾸기], 그 아래 까닭·한 곳 결과, 요약 자리.
//  단추는 disabled 가 아니라 aria-disabled(포커스가 자리에 남는다 — toolbarButtonProps). 바쁜 동안 둘 다 즉시 막힌다(서로도).
//  [바꾸기]는 단추 안 스피너(지연·유지, .btn__spinner 가 라벨 옆에 겹쳐 떠 단추 크기 그대로).
//  알림 영역(role=status)은 처음부터 붙여 두고 내용만 바꾼다: 요약 자리 상태(announceOf)·[모두 바꾸기]가 막힌 까닭(D29 — 단추 설명 aria-describedby
//  로도)·흐름이 알리지 않는 한 곳 결과(화면 밖·오류). 흐름이 이미 알린 한 곳 결과는 보이기만 한다.
//  포커스: 요약 자리가 닫히면 [모두 바꾸기]로, 적용되면 찾을 말 칸으로(사라지는 단추에 포커스를 두지 않는다). 문서가 바뀌어 요약이 닫혔을 때
//  (5단계 A 과제 9) 포커스가 요약 자리에 있다 사라졌으면(body 로 빠짐) [모두 바꾸기]로 되돌린다.
import { useEffect, useId, useRef, type RefObject } from "react";
import type { FindAction, FindState } from "../app/app-store.ts";
import type { PageFrame, ReplaceWiring } from "./replace-jobs.ts";
import { liveOf } from "./replace-state.ts";
import { ReplaceSummary } from "./ReplaceSummary.tsx";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useReplace } from "./useReplace.ts";
import "./ReplaceRow.css";

interface Props {
  readonly find: FindState;
  /** 찾을 말 칸에 친 말(디바운스 전 — 수정 1 Minor 3) */
  readonly typed: string;
  readonly wiring: ReplaceWiring;
  readonly frame: PageFrame;
  readonly onFind: (a: FindAction) => void;
  /** 바꿀 말 칸(찾기 창이 바꾸기 단축키의 포커스 요청에 쓴다) */
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onFocusFind: () => void;
}

export const REPLACE_ROW_ID = "find-replace-row";

export function ReplaceRow({ find, typed, wiring, frame, onFind, inputRef, onFocusFind }: Props) {
  const ui = useReplace(find, typed, wiring, frame, onFind);
  const reasonId = useId();
  const oneReasonId = useId();
  const allRef = useRef<HTMLButtonElement>(null);
  const { all, one } = ui.controls;
  const focusAll = () => allRef.current?.focus();
  const busyOne = ui.state.one;
  const changed = ui.state.all.kind === "idle" && ui.state.all.note === "changed";
  useEffect(() => {
    if (changed && (document.activeElement === null || document.activeElement === document.body)) allRef.current?.focus();
  }, [changed]);
  return (
    <div id={REPLACE_ROW_ID} className="replace-row">
      {/* data-paragraph-block: [바꾸기]·[모두 바꾸기]는 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR) */}
      <div className="find-bar__row" data-paragraph-block="">
        <span className="find-bar__field">
          <input ref={inputRef} className="find-bar__input" type="text" aria-label="바꿀 말" placeholder="바꿀 말" autoComplete="off" spellCheck={false}
            value={find.replacement} onChange={(e) => onFind({ type: "find-replacement", replacement: e.target.value })} />
        </span>
        <button type="button" className={busyOne ? "btn replace-row__btn btn--busy" : "btn replace-row__btn"} aria-busy={busyOne || undefined}
          aria-describedby={one.reason === null ? undefined : oneReasonId}
          {...toolbarButtonProps({ disabled: one.disabled, onPress: ui.pressOne })}>
          {ui.oneSpin && <span className="btn__spinner"><Spinner /></span>}
          바꾸기
        </button>
        <button ref={allRef} type="button" className="btn replace-row__btn" aria-describedby={all.reason === null ? undefined : reasonId}
          {...toolbarButtonProps({ disabled: all.disabled, onPress: ui.pressAll })}>
          모두 바꾸기
        </button>
      </div>
      <p id={reasonId} className="find-bar__note" role="status" aria-live="polite">{all.reason ?? ""}</p>
      <p className="find-bar__note" role="status" aria-live="polite">{ui.oneNote?.speak === true ? ui.oneNote.shown : ""}</p>
      {ui.oneNote?.speak === false && <p className="find-bar__note">{ui.oneNote.shown}</p>}
      {/* [바꾸기]가 막힌 까닭(칸의 말을 아직 찾지 않음 — 잠깐이라 낭독하지 않고 단추 설명으로만) */}
      <span id={oneReasonId} className="visually-hidden">{one.reason ?? ""}</span>
      <p className="visually-hidden" role="status" aria-live="polite">{liveOf(ui.state.all)}</p>
      <ReplaceSummary all={ui.state.all} onCancel={() => (ui.cancel(), focusAll())} onClose={() => (ui.close(), focusAll())}
        onApply={() => (ui.apply() ? onFocusFind() : focusAll())} onAgain={() => (ui.pressAll(), focusAll())} fallback={ui.fallback} />
    </div>
  );
}

