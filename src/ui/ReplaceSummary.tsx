// [모두 바꾸기] 요약 자리(4단계 B 과제 11 — 스펙 5.5·5.6, 계획 D29). 찾기 창 바로 아래, role="region". 같은 자리에 표시 하나:
//  기다림(D29 — "찾기가 끝나면 확인합니다" + [취소]. 찾기 진행은 찾기 창의 기존 스피너가 보인다 — 새 표시를 겹치지 않는다)
//  / 요약 중(진행률 바 — 지연 없이 즉시, 쪽 n/N 실제 수치·단계 이름, 단조 증가 + [취소], aria-busy)
//  / 요약(summaryText 줄 + [바꾸기 적용](바뀌는 곳 0 이면 aria-disabled) + [닫기] — 제목(tabIndex -1)으로 포커스)
//  / 빈 결과·막힘·멈춤 + [닫기] / stale + [다시 확인] / 오류 + [다시 시도]. 낭독은 ReplaceRow 의 미리 붙인 상태 알림이 맡는다(announceOf).
//  칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"(4단계 C 과제 12 — D23, 기본 꺼짐): 글꼴 흐름이 있으면 요약 자리가 열린 동안 늘 붙어 있다 — 막힘에서도(수정 1
//  m3: 칸을 눌러 막힘이 되어도 포커스를 가진 칸이 사라지지 않게. 막힘에서는 값만 바뀌어 다음 [모두 바꾸기]에 쓰인다). 바꾸면 다시 요약(진행률 바·[취소]
//  그대로 — 상태기가 정한다). 칸에 포커스가 있으면 다시 나온 요약이 제목으로 포커스를 빼앗지 않는다(전역 규칙 7절 — 포커스를 잃지 않게).
//  단계 문구(stepText): 글자 확인(있을 때) → 쪽 확인 → 글꼴 확인(일어날 때만) — 단계 n/N 과 걸음 n/N, 막대는 단조·100% 면 곧바로 요약.
import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { REPLACE_TEXT, summaryText } from "../app/replace-text.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { announceOf, stepText, type AllState } from "./replace-state.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";

interface Props {
  readonly all: AllState;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly onApply: () => void;
  /** 같은 말로 다시 요약(stale·오류·멈춤 뒤) */
  readonly onAgain: () => void;
  /** 대체 글꼴 칸(글꼴 흐름이 없으면 null — 칸이 없다) */
  readonly fallback: { readonly on: boolean; readonly toggle: (on: boolean) => void } | null;
}

const PERMILLE = 1000;

function Buttons({ all, onCancel, onClose, onApply, onAgain }: Props) {
  if (all.kind === "waiting" || all.kind === "summarizing") return <button type="button" className="btn" onClick={onCancel}>취소</button>;
  const again = all.kind === "stale" ? "다시 확인" : all.kind === "error" ? "다시 시도" : null;
  return (
    <>
      {all.kind === "summary" && (
        <button type="button" className="btn btn--primary" data-paragraph-block="" {...toolbarButtonProps({ disabled: all.plan.summary.accepted === 0 || all.plan.changes.length === 0, onPress: onApply })}>
          바꾸기 적용
        </button>
      )}
      {again !== null && <button type="button" className="btn" onClick={onAgain}>{again}</button>}
      <button type="button" className="btn" onClick={onClose}>닫기</button>
    </>
  );
}

/** 대체 글꼴 칸: 기본 꺼짐. 바꾸면 곧바로 다시 요약한다(상태기) */
function FallbackBox({ fallback, boxRef }: { readonly fallback: NonNullable<Props["fallback"]>; readonly boxRef: RefObject<HTMLInputElement | null> }) {
  return (
    <label className="replace-summary__option">
      <input ref={boxRef} type="checkbox" checked={fallback.on} onChange={(e) => fallback.toggle(e.currentTarget.checked)} />
      {REPLACE_TEXT.fallbackBox}
    </label>
  );
}

export function ReplaceSummary(props: Props) {
  const { all, onCancel, onClose, fallback } = props;
  const headRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLInputElement>(null);
  // 요약이 나오면 제목으로 포커스를 옮겨 낭독되게(버튼은 그 다음 Tab). 칸을 바꿔 다시 요약했으면 포커스는 칸에 둔다
  useEffect(() => {
    if (all.kind === "summary" && document.activeElement !== boxRef.current) headRef.current?.focus();
  }, [all.kind]);
  if (all.kind === "idle") return null;
  const busy = all.kind === "waiting" || all.kind === "summarizing";
  // Esc: 요약 자리만 닫는다(도는 중이면 취소) — 찾기 창까지 닫지 않는다
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (busy) onCancel();
    else onClose();
  };
  const lines = all.kind === "summary" ? summaryText(all.plan.summary) : [announceOf(all)];
  return (
    <div className="replace-summary" role="region" aria-label={REPLACE_TEXT.summaryRegion} aria-busy={busy || undefined} onKeyDown={onKey}>
      <h2 ref={headRef} className="replace-summary__title" tabIndex={-1}>{REPLACE_TEXT.summaryRegion}</h2>
      {fallback !== null && <FallbackBox fallback={fallback} boxRef={boxRef} />}
      {all.kind === "summarizing" ? (
        <ProgressBar label={REPLACE_TEXT.progressLabel} value={Math.floor(all.progress.ratio * PERMILLE)} max={PERMILLE} detail={stepText(all.progress) || undefined} />
      ) : (
        <ul className="replace-summary__lines">{lines.map((t, i) => <li key={i}>{t}</li>)}</ul>
      )}
      <div className="replace-summary__buttons"><Buttons {...props} /></div>
    </div>
  );
}
