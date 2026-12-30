import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { previewKey } from "../core/view-pages.ts";
import type { PreviewStatus, PreviewStore } from "../viewer/preview-store.ts";
import { noSubscribe } from "./no-subscribe.ts";
import { Spinner } from "./Spinner.tsx";
import { PREVIEW_FAILED_HINT, PREVIEW_FAILED_TEXT, PREVIEW_LONG_WAIT_MS, PREVIEW_LONG_WAIT_TEXT, previewNoteParts, previewWaiting } from "../viewer/preview-wait.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { useLongWait } from "./useLongWait.ts";
import { previewStatusHub } from "./preview-status-hub.ts";
import { redactPreviewFailedStatus } from "../app/redact-text.ts";
import { redactFaultOf } from "../viewer/redact-view.ts";
import { RedactPreviewError } from "./RedactPreviewError.tsx";
import { redactFaults } from "./redact-bridge.ts";
import type { RedactFault } from "../engine/errors.ts";

/** 미리보기를 기다리는 쪽: 쪽 번호·더한 회전·지금 판(view-pages.ts previewKey 의 세 값) */
export interface PreviewTarget {
  readonly id: PageId;
  readonly rotation: Rotation;
  readonly content: string;
}

export interface PreviewWait {
  /** 개체가 있는 쪽이다(표시를 보인다 — 상태 알림 자리는 늘 있다) */
  readonly active: boolean;
  /** 지금 판을 아직 보이지 못했다(viewer/preview-wait.ts previewWaiting) */
  readonly waiting: boolean;
  /** 덧씌우는 스피너를 보인다(200ms 뒤 등장·300ms 유지 — useDelayGate) */
  readonly spinner: boolean;
  /** 10초 넘게 기다린다(문구를 바꾼다) */
  readonly long: boolean;
  /** 지금 판의 미리보기가 실패했다 */
  readonly failed: boolean;
  /** 실패했으면 그 오류(가린 쪽의 redact-blocked 를 가린다 — 5단계 B1 과제 10), 아니면 undefined */
  readonly error: unknown;
  retry(): void;
}

const noop = () => {};

/**
 * 그 쪽의 지금 판 미리보기의 기다림·실패. shown 은 보이는 그림이 지금 판(그 회전·그 내용 판)의 미리보기인가.
 * overlay 가 거짓이면(스켈레톤·실패 표시가 이미 그 자리에 있다, 화면 밖) 스피너를 얹지 않는다 — 한 자리에 표시 하나.
 * 로딩 상태 결정(전역 규칙 2절 1단계): 그 자리에 이미 유효한 그림(직전 판의 미리보기·원래 쪽·빈 쪽의 흰 바탕)이 있으므로 지우지 않고
 * 덧씌우는 보조 표시(스피너)를 지연·최소 유지로 얹는다. 기다림은 판이 바뀌어도 이어진다(지연 시계를 다시 세지 않는다 — 검토 M1).
 */
export function usePreviewWait(store: PreviewStore | null, target: PreviewTarget, shown: boolean, overlay: boolean): PreviewWait {
  const { id, rotation, content } = target;
  const key = previewKey(id, rotation, content);
  const status = useSyncExternalStore<PreviewStatus | undefined>(store?.subscribe ?? noSubscribe, () =>
    store === null || content === "" ? undefined : store.get(key)?.status,
  );
  const waiting = previewWaiting(content, shown, status);
  const spinner = useDelayGate(waiting && overlay);
  const long = useLongWait(waiting && overlay, PREVIEW_LONG_WAIT_MS);
  // 오류는 상태가 failed 로 바뀔 때 함께 바뀐다(실패 → 다시 시도 → 실패 사이에는 loading 을 거친다) — 상태 구독으로 충분하다
  const error = status === "failed" ? store?.get(key)?.error : undefined;
  return { active: content !== "", waiting, spinner, long, failed: status === "failed", error, retry: store === null ? noop : () => store.retry(key) };
}

// 쪽 위에 덧씌우는 미리보기 표시: 기다림은 오른쪽 위 작은 스피너(그림을 가리지 않는다), 실패는 그림 위 안내와 [다시 시도].
// 상태 알림 글은 문서 하나의 낭독 영역(PreviewStatusRegion — 늘 있다)에 쪽 번호로 올린다(preview-status-hub.ts, 최종 검토 B.M3):
// 쪽마다 role=status 를 두면 쪽 수만큼 라이브 영역이 생겼다. 실패한 판으로 돌아와도 늘 있는 영역의 글이 바뀌므로 읽힌다.
// 5단계 B1 과제 10(⑩·M18): 가린 쪽(redacted)의 실패는 원본을 보이지 않는 그 자리 안내 — redact-blocked 면 [까닭 보기], 그 밖은 [다시 시도](RedactPreviewError).
// 과제 11b: redact-blocked 의 막힌 적용 영역을 redactFaults 에 둔다(영역 층의 막힘 표시·「이 쪽의 가리기」 목록이 읽는다). showReasons 는 [까닭 보기]의 목록 길.
export function PreviewWaitNote({ wait, page, redacted = false, showReasons }: { wait: PreviewWait; page: PageId; redacted?: boolean; showReasons?: (fault: RedactFault, fallback: () => void) => boolean }) {
  const fault = useMemo(() => (redacted && wait.failed ? redactFaultOf(wait.error) : null), [redacted, wait.failed, wait.error]);
  useEffect(() => redactFaults.set(page, fault), [page, fault]);
  useEffect(() => () => redactFaults.set(page, null), [page]);
  const parts = previewNoteParts(wait, redacted ? redactPreviewFailedStatus(fault !== null) : undefined);
  useEffect(() => previewStatusHub.set(page, parts.status), [page, parts.status]);
  useEffect(() => () => previewStatusHub.remove(page), [page]);
  const retry = (button: HTMLElement) => {
    // 누른 버튼은 다시 요청하는 동안 사라지므로 포커스를 감싼 문서 영역(키보드 스크롤 영역)으로 옮긴다
    button.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
    wait.retry();
  };
  return (
    <>
      {parts.spinner && (
        <div className="page__preview-wait" aria-hidden="true" data-preview-wait="">
          <Spinner />
          {wait.long && <span className="page__preview-wait-text">{PREVIEW_LONG_WAIT_TEXT}</span>}
        </div>
      )}
      {parts.error && redacted && (
        <RedactPreviewError fault={fault} page={page} onRetry={retry} {...(showReasons === undefined || fault === null ? {} : { onShowReasons: (fallback: () => void) => showReasons(fault, fallback) })} />
      )}
      {parts.error && !redacted && (
        <div className="page__preview-error" data-preview-error="">
          <div>
            <p>{PREVIEW_FAILED_TEXT}</p>
            <p className="page__preview-error-hint">{PREVIEW_FAILED_HINT}</p>
          </div>
          <button type="button" className="btn" onClick={(e) => retry(e.currentTarget)}>
            다시 시도
          </button>
        </div>
      )}
    </>
  );
}

/** 쪽 미리보기의 상태 알림을 읽는 영역 하나(문서 영역에 늘 둔다 — 글만 바뀐다) */
export function PreviewStatusRegion() {
  const text = useSyncExternalStore(previewStatusHub.subscribe, previewStatusHub.text);
  return (
    <p className="visually-hidden" role="status" aria-live="polite">
      {text}
    </p>
  );
}
