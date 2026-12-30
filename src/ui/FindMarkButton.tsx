// 찾기 창의 [찾은 곳 가리기 표시](5단계 B3 과제 16 — 계획 D21, GC7 표). 찾기 창(FindBar) 안 한 자리.
//  - 누르면 곧바로 막힌다(aria-disabled — 포커스는 단추에 남는다). 가리기 화면 덩어리를 받는 동안은 단추 안 스피너(200ms 지연·300ms 유지 — useDelayGate),
//    계산 중에는 진행률 바(ProgressBar — 사용자가 시작했고 걸음 수를 안다) + [취소]. 둘을 함께 띄우지 않는다. 10초가 넘으면 "문서가 커서 시간이 걸립니다".
//  - 끝 줄·실패 문구(+ [다시 시도])는 이 자리에 보이고 앱의 공용 상태 알림(role=status, aria-live=polite — onAnnounce)으로도 한 번 읽는다. 질의 글은 없다(GC29).
//  - 포커스: 끝나거나 멈춰 [취소]가 사라질 때 포커스가 이 자리에 있었거나 빠졌으면(body) 단추로 되돌린다. 찾을 말 칸에서 치는 중이면 건드리지 않는다.
import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { AppStore } from "../app/app-store.ts";
import type { FindMarkFlow } from "../app/redact-find-flow.ts";
import { findMarkBusy } from "../app/redact-find-state.ts";
import { FIND_MARK_TEXT } from "../app/redact-find-text.ts";
import { REDACT_SLOW_MS } from "../core/redact-limits.ts";
import { findMarkSlice, findMarkView, type FindMarkSlice } from "./find-mark-view.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { loadRedactUi } from "./redact-chunk.ts";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { useLongWait } from "./useLongWait.ts";
import "./FindMarkButton.css";

/** 찾기 창이 받는 것: 흐름과 앱 상태(읽기만) */
export interface FindMarkWiring {
  readonly flow: FindMarkFlow;
  readonly store: Pick<AppStore, "getState" | "subscribe">;
}

/** busy 가 끝날 때 포커스가 이 자리 안이었거나 빠졌으면 단추로 */
function useFocusBack(busy: boolean, box: RefObject<HTMLDivElement | null>, button: RefObject<HTMLButtonElement | null>): void {
  const was = useRef(busy);
  useEffect(() => {
    const ended = was.current && !busy;
    was.current = busy;
    if (!ended) return;
    const active = document.activeElement;
    if (active === null || active === document.body || box.current?.contains(active)) button.current?.focus();
  }, [busy, box, button]);
}

/** 단추가 쓰는 조각만 구독한다(최종 고침 M-6 — 찾기 창이 열린 동안 모든 상태 변화마다 다시 그리지 않게) */
function useFindMarkSlice(store: FindMarkWiring["store"]): FindMarkSlice {
  const prev = useRef<FindMarkSlice | null>(null);
  const get = useCallback(() => (prev.current = findMarkSlice(store.getState(), prev.current)), [store]);
  return useSyncExternalStore(store.subscribe, get);
}

/** 끝·실패를 run 마다 한 번 읽는다 */
function useAnnounceOnce(text: string, key: string, onAnnounce: (text: string) => void): void {
  const said = useRef("");
  useEffect(() => {
    if (text === "" || said.current === key) return;
    said.current = key;
    onAnnounce(text);
  }, [text, key, onAnnounce]);
}

export function FindMarkButton({ wiring, onAnnounce }: { wiring: FindMarkWiring; onAnnounce: (text: string) => void }) {
  const { fm, block, why } = useFindMarkSlice(wiring.store);
  const busy = findMarkBusy(fm);
  const v = findMarkView(fm, block, why, useLongWait(busy, REDACT_SLOW_MS));
  const spinner = useDelayGate(v.button.spinner) && v.button.spinner; // 진행률 바가 뜨면 스피너는 곧바로 걷는다(한 작업에 표시 하나)
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useFocusBack(busy, box, button);
  useAnnounceOnce(v.announce, `${fm.run}:${fm.kind}`, onAnnounce);
  const start = () => wiring.flow.start(loadRedactUi);
  const retry = () => {
    button.current?.focus(); // [다시 시도]는 곧 사라진다
    start();
  };
  return (
    <div ref={box} className="find-mark" aria-busy={busy || undefined}>
      <div className="find-bar__row">
        <button ref={button} type="button" className={`btn find-mark__btn${busy ? " btn--busy" : ""}`} title={v.button.title}
          aria-label={v.button.title === v.button.label ? undefined : v.button.title} {...toolbarButtonProps({ disabled: v.button.off, onPress: start })}>
          {spinner && <span className="btn__spinner"><Spinner /></span>}
          {v.button.label}
        </button>
        {v.cancel && <button type="button" className="btn" onClick={() => wiring.flow.cancel()}>{FIND_MARK_TEXT.cancel}</button>}
      </div>
      {v.progress !== null && <ProgressBar label={v.progress.label} value={v.progress.value} max={v.progress.max} detail={v.progress.detail} />}
      {v.slow !== null && <p className="find-bar__note">{v.slow}</p>}
      {v.lines.map((line) => <p key={line} className="find-bar__note">{line}</p>)}
      {v.failed !== null && (
        <p className="find-bar__note">
          {v.failed}
          <button type="button" className="btn find-bar__retry" {...toolbarButtonProps({ disabled: v.button.off, onPress: retry })}>{FIND_MARK_TEXT.retry}</button>
        </p>
      )}
    </div>
  );
}
