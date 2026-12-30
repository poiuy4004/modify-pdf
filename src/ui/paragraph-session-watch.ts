// 열린 문단 세션 고르기·지키기(5단계 D 과제 14 — 과제 13 검토 c1). 세션의 쪽이나 줄이 밑에서 바뀌면(실행 취소·다시 하기·그 쪽의 다른 편집·쪽 지우기·돌리기·
// 차례 바꾸기) 세션을 닫는다 — 거절 문구 없이(낡은 세션 — stale). 열 때 본 「쪽 자리 + 줄 정보 판(lineVersion)」이 달라지면 닫는다. 줄 정보 판은 그 쪽의
// 회전·글 편집·그림 편집·적용된 가리기·문단 편집을 모두 담는다 — 줄의 지문·글이 달라질 수 있는 모든 변화다. 개체·보기 상태로는 닫지 않는다.
// 문단 조각에만 든다(openParagraph 가 세션을 연 뒤 건다). 화면(층)이 붙어 있지 않아도 돈다 — 쪽을 지우면 층이 사라져도 세션이 닫힌다.
// 과제 14 고침 2회차(G1 — B): 밑에서 바뀌어 닫으면 say(화면 알림 띠)로 closedByChange 를 알린다 — 친 글을 말없이 잃지 않는다. 세션 자신의 끝내기·
// [원래대로]는 흐름의 commit(paragraphFlowOf 가 ownChange 로 감싼다) 안에서 dispatch 하므로 알리지 않는다. 표지는 그 동기 dispatch 한 번에만 선다 —
// 끝내기 판정을 기다리는 동안의 밖 변화는 알린다(고침 3회차 R2-m1).
import type { AppStore } from "../app/app-store.ts";
import { lineVersion } from "../app/line-info-store.ts";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { ParagraphSession, ParagraphSessionStore } from "./paragraph-session.ts";

/** 이 쪽의 열린 세션(없거나 다른 쪽이면 null) — 문단 층이 자기 쪽 세션만 구독한다(과제 13 검토 r1. 세션 객체는 고칠 때마다 새것이다) */
export function sessionOnPage(store: Pick<ParagraphSessionStore, "getState">, page: PageId): ParagraphSession | null {
  const s = store.getState();
  return s !== null && s.page === page ? s : null;
}

/** 그 상태에서 그 쪽의 자리와 줄 정보 판(쪽이 없으면 null) */
function pageKey(state: DocState | undefined, page: PageId): string | null {
  const at = state === undefined ? -1 : state.order.indexOf(page);
  return at < 0 ? null : `${at}|${lineVersion(state!, page)}`;
}

/** 세션 자신이 문서를 바꾸는 중(끝내기·[원래대로]) — 이 동안 지킴이 닫아도 알리지 않는다 */
const own = new WeakSet<ParagraphSessionStore>();

/** 세션 자신의 바꿈(동기 dispatch 한 번)을 표지를 세운 채 돌린다 — 엔진 판정을 기다리는 동안은 세우지 않는다(과제 14 고침 3회차 R2-m1) */
export function ownChange(session: ParagraphSessionStore, run: () => void): void {
  own.add(session);
  try {
    run();
  } finally {
    own.delete(session);
  }
}

/** 지금 열린 세션을 지킨다. 밖의 변화로 닫으면 say 로 알린다. 돌려주는 것은 지킴 풀기(세션이 닫히면 스스로 푼다) */
export function watchParagraphPage(
  store: Pick<AppStore, "getState" | "subscribe">, session: ParagraphSessionStore, page: PageId, say?: (text: string) => void,
): () => void {
  let last = store.getState().doc?.history.present;
  const key = pageKey(last, page);
  const offStore = store.subscribe(() => {
    const now = store.getState().doc?.history.present;
    if (now === last) return; // 문서 밖 상태(보기·도구 등)는 셈하지 않는다
    last = now;
    if (pageKey(now, page) === key) return;
    stop();
    session.close();
    if (!own.has(session)) say?.(PARAGRAPH_TEXT.closedByChange);
  });
  const offSession = session.subscribe(() => void (session.getState() === null && stop()));
  function stop(): void {
    offStore();
    offSession();
  }
  return stop;
}
