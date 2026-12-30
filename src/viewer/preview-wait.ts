// 찾기가 개체 있는 쪽의 글을 읽기 전에 그 쪽의 미리보기를 기다린다(3단계 과제 9): 요청한 뒤 저장소를 구독해 준비되면 참,
// 실패하거나 항목이 없어지면(만들 길 없음·끊김·문서 닫힘) 거짓 — 거짓이면 찾기는 원래 쪽 글로 찾는다. 끊기(signal)면 거짓으로
// 바로 끝내고 구독을 뗀다(끝없이 기다리지 않는다).
import type { PreviewStatus, PreviewStore } from "./preview-store.ts";

/**
 * 쪽 위 덧씌우는 기다림 표시의 판정(과제 9 수정 1회차, 검토 M1): 개체 있는 쪽(content)이 지금 판을 아직 보이지 못했고(shown 거짓)
 * 지금 판이 실패하지 않았으면 기다림. 저장소 상태(loading 등)로 세지 않는다 — 판이 바뀐 직후 한 렌더에서는 새 열쇠의 항목이 아직
 * 없어(undefined) 기다림이 끊기고, 그러면 지연 시계(useDelayGate)가 판이 바뀔 때마다 처음부터 다시 세어 스피너가 영영 안 나온다.
 */
export function previewWaiting(content: string, shown: boolean, status: PreviewStatus | undefined): boolean {
  return content !== "" && !shown && status !== "failed";
}

/**
 * 이만큼 기다리면 문구를 바꾼다(전역 로딩 규칙 3절 — 10초 이상, ui/useLongWait.ts). 취소 수단은 두지 않는다: 미리보기 요청은 그 판의 것이라 내용을
 * 바꾸거나 되돌리면 요청이 바뀌고(지난 판의 요청은 keep 이 끊는다), 따로 멈출 일이 없다.
 */
export const PREVIEW_LONG_WAIT_MS = 10_000;

/** 미리보기를 그리지 못한 쪽 위의 안내(3단계 과제 9) */
export const PREVIEW_FAILED_TEXT = "이 쪽의 넣은 내용을 그리지 못했습니다";
/**
 * 실패에서 빠져나오는 길(과제 14 검토 Minor 6·롤백 재검토 Minor 1). 롤백하지 않은 실패(A12)에서는 그리지 못한 개체가 이력에 남고 화면에
 * 보이지 않으며, 그 쪽의 다른 조작도 마지막 준비 판에 덧그려지지 않는다 — 어느 개체인지 짚는 길은 두지 않았다(노트 9절)
 */
export const PREVIEW_FAILED_HINT = "실행 취소하거나 그리지 못한 개체(보이지 않아도 눌러 고를 수 있습니다)를 지우면 다시 그립니다";
/** 덧씌우는 기다림 표시의 상태 알림(보조기기) */
export const PREVIEW_WAIT_TEXT = "넣은 내용을 그리는 중";
/** 10초 넘게 기다릴 때(PREVIEW_LONG_WAIT_MS) — 스피너 옆에 보이고 상태 알림으로도 읽힌다 */
export const PREVIEW_LONG_WAIT_TEXT = "넣은 내용을 그리는 데 시간이 걸리고 있습니다";

/**
 * 상태 알림(role=status) 문구: 실패 > 긴 기다림 > 기다림(스피너가 보일 때만). 기다림이 끝나면 곧바로 빈다 — 스피너는 최소 유지로 한동안
 * 남지만 긴 기다림 표시는 바로 꺼지므로, waiting 을 보지 않으면 그 한 렌더에 짧은 문구로 되돌아가 다시 읽힌다(과제 9 수정 2회차 m2).
 */
export function previewStatusText(w: { failed: boolean; waiting: boolean; spinner: boolean; long: boolean }): string {
  if (w.failed) return `${PREVIEW_FAILED_TEXT}. ${PREVIEW_FAILED_HINT}`;
  if (!w.waiting || !w.spinner) return "";
  return w.long ? PREVIEW_LONG_WAIT_TEXT : PREVIEW_WAIT_TEXT;
}

/** 쪽 위 미리보기 표시가 그릴 것(ui/PreviewWaitNote.tsx) */
export interface PreviewNoteParts {
  /** 상태 알림(role=status) 글. 자리는 늘 두고 글만 바꾼다 — 비어 있으면 "" */
  readonly status: string;
  /** 덧씌우는 스피너 */
  readonly spinner: boolean;
  /** 실패 안내와 [다시 시도] */
  readonly error: boolean;
}

/**
 * 쪽 위 미리보기 표시(과제 10 수정 1회차 — 검토가 찾은 과제 9 결함): 상태 알림 자리는 개체 유무와 상관없이 늘 둔다. 개체 없는 쪽에서 자리를
 * 빼 두면, 다시 실행으로 실패한 판에 돌아올 때 알림 자리가 실패 문구를 담은 채 새로 붙고 — 내용을 담고 생긴 라이브 영역은 보조기기 대부분이
 * 읽지 않는다. 개체 없는 쪽(active 거짓)은 빈 글이고 표시도 없다. 한 경계에 표시 하나: 실패면 스피너를 얹지 않는다.
 * failedStatus: 실패 알림 글을 바꾼다(가린 쪽 — app/redact-text.ts redactPreviewFailedStatus, 5단계 B1 과제 10)
 */
export function previewNoteParts(w: { active: boolean; failed: boolean; waiting: boolean; spinner: boolean; long: boolean }, failedStatus?: string): PreviewNoteParts {
  if (!w.active) return { status: "", spinner: false, error: false };
  const status = w.failed && failedStatus !== undefined ? failedStatus : previewStatusText(w);
  return { status, spinner: w.spinner && !w.failed, error: w.failed };
}

export function waitPreview(store: PreviewStore, key: string, request: () => void, signal: AbortSignal): Promise<boolean> {
  request();
  const verdict = (): boolean | null => {
    if (signal.aborted) return false;
    const entry = store.get(key);
    if (entry === undefined || entry.status === "failed") return false;
    return entry.status === "ready" ? true : null;
  };
  const now = verdict();
  if (now !== null) return Promise.resolve(now);
  return new Promise((resolve) => {
    const finish = (v: boolean) => {
      off();
      signal.removeEventListener("abort", onAbort);
      resolve(v);
    };
    const onAbort = () => finish(false);
    const off = store.subscribe(() => {
      const v = verdict();
      if (v !== null) finish(v);
    });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
