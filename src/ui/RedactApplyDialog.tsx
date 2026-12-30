// [가리기 적용] 확인 창(5단계 B1 과제 12 — 스펙 5.2·6.2·6.4, GC7 둘째 줄, 개정 1 M16). 늦게 불러오는 가리기 덩어리(redact-ui.ts)에 든다.
// 보일 값은 redact-apply-view.ts 가 만들고, 이 파일은 그리기와 포커스만 맡는다.
//  - 모달: 포커스 가둠·Esc·덮개 누름 막기는 1단계 대화상자 부품(useDialogFocus). Esc 는 계산 중이면 [취소], 결과·오류에서는 [닫기] — 둘 다 흐름의 cancel
//    (계산 중이면 답을 바로 버린다 — redact-flow.ts).
//  - 열릴 때(계산 중) 첫 단추 [취소]에 포커스. 단계가 바뀌면 포커스를 잃지 않게 옮긴다: 결과는 제목(셈을 읽기 전에 Enter 한 번으로 적용되지 않게 —
//    ReplaceSummary 선례), 오류·다시 계산은 첫 단추.
//  - 닫히면 [가리기 적용]으로 돌린다. 그 단추가 없거나(적용 전 영역이 0 이 되어 사라짐) 막혔으면 문서 영역으로(useApplyReturnFocus).
//    이 고침은 사용자가 닫은 때([취소]·[닫기]·Esc·[적용])만 — 끼워 넣기 질문 창이 이 창을 밀어낸 때는 그 창의 포커스와 다투지 않는다(수정 1차).
//  - 창은 위쪽에 붙고 아래로만 자란다(dialog-backdrop--top — 5단계 B3 과제 15 고침 1 I3: 결과·남을 곳 절이 와도 위 가장자리가 움직이지 않는다).
//  - 같은 자리(셈 칸)에 계산 중(진행률 바)·오류·빈 결과·정상 네 상태. 셈 칸은 결과와 같은 높이를 미리 잡아 바뀔 때 흔들리지 않는다(CSS).
//  - aria-busy 는 계산 중 셈 칸에만(창 전체에 걸면 그 안의 알림이 눌린다). 상태 알림(role=status)은 busy 밖에 빈 채로 먼저 붙고, 글은 붙은 뒤 채운다 —
//    처음부터 글을 담은 알림 영역은 읽히지 않는다(수정 1차). 이후 글만 바뀐다(다시 계산·10초 문구·결과 요약·오류).
import { useEffect, useRef, useState, type RefObject } from "react";
import type { RedactFlow } from "../app/redact-flow.ts";
import type { ApplyState } from "../app/redact-state.ts";
import { REDACT_APPLY_TEXT } from "../app/redact-text.ts";
import { REDACT_SLOW_MS } from "../core/redact-limits.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { applyView, returnFocusTarget, type ApplyView, type FixedText } from "./redact-apply-view.ts";
import { REDACT_APPLY_WHY_ID } from "./redact-apply-ids.ts";
import { REDACT_APPLY_BUTTON_ID } from "./RedactApplyButton.tsx";
import { RedactRemnants } from "./RedactRemnants.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDialogFocus } from "./useDialogFocus.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";
import "./LiveStatus.css";
import "./RedactApplyDialog.css";

export interface RedactApplyDialogProps {
  readonly apply: ApplyState;
  /** 적용을 막는 까닭(보기 전용·끼워 넣는 중 — tool-meta.ts toolBlockReason). 없으면 null */
  readonly commitWhy: string | null;
  readonly flow: Pick<RedactFlow, "start" | "apply" | "cancel" | "mark" | "toggle">;
}

const ID = "redact-apply";

/** 계산 중이면 10초 문구가 뜰 때 한 번 다시 그린다(지금 시각) */
function useNow(apply: ApplyState): number {
  const [now, setNow] = useState(() => Date.now());
  const startedAt = apply.kind === "planning" ? apply.startedAt : null;
  useEffect(() => {
    if (startedAt === null) return;
    const wait = startedAt + REDACT_SLOW_MS - Date.now();
    if (wait <= 0) return setNow(Date.now());
    const t = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(t);
  }, [startedAt]);
  return now;
}

/**
 * 닫힌 뒤 포커스 고치기: useDialogFocus 가 연 요소([가리기 적용])로 돌린 뒤(먼저 선언한 효과의 정리가 먼저 돈다), 그 단추가 없거나 막혔으면 문서 영역으로.
 * 정리는 같은 커밋의 DOM 바꿈(단추 사라짐·막힘·배경 inert 풂) 뒤에 돈다
 */
function useApplyReturnFocus(closing: RefObject<boolean>): void {
  useEffect(() => () => {
    if (!closing.current) return;
    const button = document.getElementById(REDACT_APPLY_BUTTON_ID);
    const state = button === null ? null : { disabled: button.getAttribute("aria-disabled") === "true" || button.matches(":disabled") };
    if (returnFocusTarget(state) === "button") button?.focus();
    else document.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  }, [closing]);
}

/** 상태 알림 글: 처음 그릴 때는 비우고 붙은 뒤에 채운다(새 알림 영역의 첫 글은 읽히지 않으므로) */
function useSaid(status: string): string {
  const [said, setSaid] = useState("");
  useEffect(() => setSaid(status), [status]);
  return said;
}

/** 단계가 바뀌면(처음 연 때 말고) 포커스 자리로 옮긴다 */
function usePhaseFocus(kind: ApplyView["kind"], restarted: boolean, focusRef: RefObject<HTMLElement | null>): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    focusRef.current?.focus();
  }, [kind, restarted, focusRef]);
}

export function RedactApplyDialog({ apply, commitWhy, flow }: RedactApplyDialogProps) {
  const now = useNow(apply);
  const v = applyView(apply, now, commitWhy);
  const dialogRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<HTMLElement>(null);
  // 사용자가 닫는 길(취소·닫기·Esc·적용)에만 표시 — 닫힌 뒤 포커스 고침이 이것을 본다. 적용이 다시 계산으로 이어지면 창이 남아 쓰이지 않는다
  const closing = useRef(false);
  const actions: Pick<RedactFlow, "start" | "apply" | "cancel"> = {
    start: flow.start,
    cancel: () => void ((closing.current = true), flow.cancel()),
    apply: () => void ((closing.current = true), flow.apply()),
  };
  useDialogFocus(dialogRef, focusRef, actions.cancel);
  useApplyReturnFocus(closing);
  const restarted = v.kind === "planning" && v.restarted !== null;
  usePhaseFocus(v.kind, restarted, focusRef);
  // 닫으려 했는데 창이 남았다(적용 → 문서가 바뀌어 다시 계산) — 닫는 표시를 거둔다
  useEffect(() => void (closing.current = false), [v.kind, restarted]);
  const said = useSaid(v.kind === "none" ? "" : v.status);
  if (v.kind === "none") return null;
  return (
    <div className="dialog-backdrop dialog-backdrop--top">
      <div ref={dialogRef} className="dialog redact-apply" role="dialog" aria-modal="true" aria-labelledby={`${ID}-title`} aria-describedby={v.kind === "error" ? undefined : `${ID}-note`}>
        <h2 id={`${ID}-title`} className="panel__title" tabIndex={-1} ref={v.kind === "review" ? (focusRef as RefObject<HTMLHeadingElement | null>) : undefined}>
          {REDACT_APPLY_TEXT.title}
        </h2>
        <p className="visually-hidden" role="status" aria-live="polite">{said}</p>
        <div className="redact-apply__body">
          <CountsArea v={v} />
          {v.kind === "review" && v.blocked.length > 0 && <BlockedList lines={v.blocked} hint={v.blockedHint} />}
          {apply.kind === "review" && <RedactRemnants apply={apply} blocked={commitWhy !== null} flow={flow} />}
          <FixedArea fixed={v.kind === "error" ? null : v.fixed} />
        </div>
        <Actions v={v} flow={actions} focusRef={focusRef} />
      </div>
    </div>
  );
}

/** 셈 칸: 계산 중(진행률 바)·오류·빈 결과·정상이 같은 자리 */
function CountsArea({ v }: { readonly v: Exclude<ApplyView, { kind: "none" }> }) {
  return (
    <section className="redact-apply__counts" aria-labelledby={`${ID}-counts`} aria-busy={v.kind === "planning" || undefined}>
      <h3 id={`${ID}-counts`} className="redact-apply__subtitle">{REDACT_APPLY_TEXT.countsTitle}</h3>
      {v.kind === "planning" && (
        <>
          {v.restarted !== null && <p className="redact-apply__line">{v.restarted}</p>}
          <ProgressBar label={v.progress.label} value={v.progress.value} max={v.progress.max} detail={v.progress.detail} />
          {v.slow !== null && <p className="redact-apply__line">{v.slow}</p>}
        </>
      )}
      {v.kind === "error" && <p className="redact-apply__line redact-apply__error">{v.message}</p>}
      {v.kind === "review" && (
        <>
          {v.counts.length > 0 && <ul className="redact-apply__list">{v.counts.map((t) => <li key={t}>{t}</li>)}</ul>}
          {v.notes.map((t) => <p key={t} className="redact-apply__line redact-apply__note">{t}</p>)}
        </>
      )}
    </section>
  );
}

function BlockedList({ lines, hint }: { readonly lines: readonly string[]; readonly hint: string }) {
  return (
    <section className="redact-apply__blocked" aria-labelledby={`${ID}-blocked`}>
      <h3 id={`${ID}-blocked`} className="redact-apply__subtitle">{REDACT_APPLY_TEXT.blockedTitle}</h3>
      <ul className="redact-apply__list">{lines.map((t, i) => <li key={i}>{t}</li>)}</ul>
      <p className="redact-apply__line redact-apply__note">{hint}</p>
    </section>
  );
}

/** 고정 문구: 적용 뒤 내려받은 파일에서만 지워짐(창의 설명 — aria-describedby)과 약속 밖 목록. 오류에는 없다 */
function FixedArea({ fixed }: { readonly fixed: FixedText | null }) {
  if (fixed === null) return null;
  return (
    <>
      <p id={`${ID}-note`} className="redact-apply__line">{fixed.note}</p>
      <section className="redact-apply__promise" aria-labelledby={`${ID}-promise`}>
        <h3 id={`${ID}-promise`} className="redact-apply__subtitle">{fixed.outOfPromiseTitle}</h3>
        <ul className="redact-apply__list redact-apply__muted">{fixed.outOfPromise.map((t) => <li key={t}>{t}</li>)}</ul>
      </section>
    </>
  );
}

interface ActionsProps {
  readonly v: Exclude<ApplyView, { kind: "none" }>;
  readonly flow: Pick<RedactFlow, "start" | "apply" | "cancel">;
  readonly focusRef: RefObject<HTMLElement | null>;
}

/** 단추 줄. 첫 단추가 포커스 자리다(결과에서는 제목이 받는다). 막힌 [적용]은 aria-disabled(포커스가 남는다) + 까닭 문구(aria-describedby) */
function Actions({ v, flow, focusRef }: ActionsProps) {
  const firstRef = v.kind === "review" ? undefined : (focusRef as RefObject<HTMLButtonElement | null>);
  if (v.kind === "planning") return <div className="panel__actions"><button ref={firstRef} type="button" className="btn" onClick={flow.cancel}>{v.cancel}</button></div>;
  if (v.kind === "error") {
    return (
      <div className="panel__actions">
        <button ref={firstRef} type="button" className="btn btn--primary" onClick={flow.start}>{v.retry}</button>
        <button type="button" className="btn" onClick={flow.cancel}>{v.close}</button>
      </div>
    );
  }
  const why = v.blockedWhy; // [적용]이 없어도 둔다 — 남을 곳 절의 표시 단추가 가리킨다(최종 고침 M-4)
  return (
    <>
      {why !== null && <p id={REDACT_APPLY_WHY_ID} className="redact-apply__line redact-apply__note">{why}</p>}
      <div className="panel__actions">
        {v.apply !== null && (
          <button type="button" className="btn btn--primary" data-paragraph-block="" aria-describedby={v.apply.why === null ? undefined : REDACT_APPLY_WHY_ID}
            {...toolbarButtonProps({ disabled: v.apply.why !== null, onPress: flow.apply })}>{v.apply.label}</button>
        )}
        <button type="button" className="btn" onClick={flow.cancel}>{v.close}</button>
      </div>
    </>
  );
}
