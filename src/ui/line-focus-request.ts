// 속성 패널 "글 편집" 쪽 항목의 줄 포커스 요청(4단계 A 과제 14 수정 1 — 스펙 5.3 "누르면 그 줄로 간다", 조정자 판정): 패널이 그 쪽으로 가게 한 뒤
// 요청을 남기면, 그 쪽의 줄 층(LineLayer)이 줄 정보를 얻은 뒤 첫 고친 줄(읽는 차례)의 단추에 포커스를 둔다(상자는 열지 않는다).
// 쪽이 화면에 들어와 줄 정보를 읽기까지 기다림이 있어 요청을 잠시 남겨 둔다 — 오래된 요청(LINE_FOCUS_REQUEST_MS)은 버린다.
// 남아 있는 동안 사용자가 다른 조작(누르기·키·포커스 이동)을 하면 요청을 버린다 — 나중에 그 조작이 옮긴 포커스를 빼앗지 않게(과제 14 재검토 m1 — 과제 16).
// 요청을 남긴 누르기·Enter 의 keydown 은 ask 보다 먼저 일어나므로 버리지 않는다(Space 는 keyup 에서 누르기가 된다 — keyup 은 보지 않는다).
import type { PageId } from "../core/doc-state.ts";

/** 요청을 남겨 두는 시간(ms) — 쪽을 옮기고 줄 정보를 읽는 동안 */
export const LINE_FOCUS_REQUEST_MS = 5000;

/** 요청을 버리는 사용자 조작 */
const USER_ACTIONS = ["pointerdown", "keydown", "focusin"] as const;

export interface LineFocusRequest {
  /** 그 쪽의 첫 고친 줄로 포커스를 보내 달라고 남긴다(앞 요청을 바꾼다) */
  ask(page: PageId): void;
  /** 그 쪽에 건넬 요청이 있는가(가져가지 않는다) */
  pending(page: PageId): boolean;
  /** 그 쪽의 요청을 가져간다(있으면 참 — 한 번만) */
  take(page: PageId): boolean;
  subscribe(listener: () => void): () => void;
}

/** events: 사용자 조작을 듣는 곳(문서 — 잡기 단계). null 이면 듣지 않는다 */
export function createLineFocusRequest(now: () => number = () => performance.now(), events: EventTarget | null = null): LineFocusRequest {
  let asked: { readonly page: PageId; readonly at: number } | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  const unwatch = () => {
    for (const type of USER_ACTIONS) events?.removeEventListener(type, drop, true);
  };
  function drop(): void {
    unwatch();
    if (asked === null) return;
    asked = null;
    notify();
  }
  const pending = (page: PageId) => asked !== null && asked.page === page && now() - asked.at <= LINE_FOCUS_REQUEST_MS;
  return {
    ask(page) {
      unwatch();
      asked = { page, at: now() };
      for (const type of USER_ACTIONS) events?.addEventListener(type, drop, true);
      notify();
    },
    pending,
    take(page) {
      if (!pending(page)) return false;
      asked = null;
      unwatch();
      notify(); // 구독자(useSyncExternalStore)가 거짓을 보아야 다음 요청의 참이 바뀜으로 보인다
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** 앱 하나에 하나(세션 메모리) */
export const lineFocusRequest: LineFocusRequest = createLineFocusRequest(undefined, typeof document === "undefined" ? null : document);
