// 보유 글꼴 받기의 진행(3단계 과제 15, 스펙 4.5 로딩): 속성 패널 글꼴 줄 아래 한 자리.
//  - 받는 중: 진행률 바(ProgressBar — 받은 바이트/전체, 실제 수치·되돌아가지 않음은 font-store 가 지킨다) + [취소], 상태 알림 "글꼴을 받는 중".
//    10초가 넘으면 "네트워크가 느리면 오래 걸릴 수 있습니다" 안내를 더한다. 100% 가 되면 ready 로 바뀌어 바로 사라진다.
//  - 실패: 같은 자리에 "글꼴을 받지 못했습니다" + [다시 시도].
//  - 받기는 사용자가 시작했고 총 바이트(FONT_FILES.bytes)를 알아 진행률 바다(로딩 규칙 2절 1번). 스피너는 쓰지 않는다.
import { useSyncExternalStore } from "react";
import { FONT_FILES } from "../app/font-manifest.ts";
import type { FontStore } from "../app/font-store.ts";
import { formatBytes } from "../core/format-bytes.ts";
import type { FontKey } from "../core/objects.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { useLongWait } from "./useLongWait.ts";
import { TEXT_FONT_FAILED_TEXT, TEXT_FONT_WAIT_TEXT } from "./text-editing.ts";

export const FONT_SLOW_TEXT = "네트워크가 느리면 오래 걸릴 수 있습니다";

interface Props {
  readonly fonts: FontStore;
  /** 지켜볼 글꼴(패널 글꼴 줄이 고른 것·받는 중인 것) */
  readonly fontKey: FontKey;
  /** [다시 시도] — 없으면 그 글꼴을 다시 받기만 한다 */
  readonly onRetry?: () => void;
  /** [취소] — 없으면 받기만 멈춘다 */
  readonly onCancel?: () => void;
}

export function FontProgress({ fonts, fontKey, onRetry, onCancel }: Props) {
  const state = useSyncExternalStore(fonts.subscribe, () => fonts.state(fontKey));
  const loading = state.status === "loading";
  const slow = useLongWait(loading, 10_000);
  const file = FONT_FILES[fontKey];
  return (
    <div className="font-progress" aria-busy={loading || undefined}>
      <p className="visually-hidden" role="status" aria-live="polite">{loading ? `${TEXT_FONT_WAIT_TEXT} — ${file.label}` : ""}</p>
      {loading && (
        <div className="font-progress__row">
          <ProgressBar label={`${file.label} ${TEXT_FONT_WAIT_TEXT}`} value={state.received} max={state.total}
            detail={`${formatBytes(state.received)} / ${formatBytes(state.total)}`} />
          <button type="button" className="btn font-progress__cancel" onClick={() => (onCancel ?? (() => fonts.cancel(fontKey)))()}>취소</button>
        </div>
      )}
      {loading && slow && <p className="font-progress__slow">{FONT_SLOW_TEXT}</p>}
      {state.status === "failed" && (
        <p className="font-progress__error" role="alert">
          {TEXT_FONT_FAILED_TEXT}{" "}
          <button type="button" className="btn" onClick={() => (onRetry ?? (() => void fonts.ensure(fontKey)))()}>다시 시도</button>
        </p>
      )}
    </div>
  );
}
