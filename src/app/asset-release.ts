// 그림 자산 놓기(3단계 스펙 3.1 — 2단계의 원본 놓기 source-release.ts 와 같은 규칙): 이력(past·present·future·saved·base)의 어느 칸도,
// 그리고 extraKeep(클립보드·최근 서명 — 과제 17)도 가리키지 않게 된 그림만 놓는다. 너무 일찍 놓으면 실행 취소·다시 실행으로 되살린
// 그림의 바이트가 없다. 쪽 지우기로 개체가 사라져도 그 상태가 이력에 있으면 놓지 않는다(assetsInHistory).
// 판정은 이력 객체나 extraKeep 이 준 집합의 내용이 바뀐 뒤에만 한다(스크롤 같은 다른 상태 변화마다 이력 전체를 훑지 않는다 —
// extraKeep 이 매번 새 Set 을 주어도 내용으로 비교한다: 과제 10 수정 1회차, 검토 Minor 7). 판정 때는 상태 변화와 extraChanged 알림
// (진행 중인 만들기의 붙잡기·풀기 — build-holds.ts)이다. 클립보드를 바꾸는 복사는 상태 알림을 보내므로 그때 본다.
// 그림을 창고에 두는 일(put)과 그 그림을 넣는 commit 은 같은 차례(동기)여야 한다 — object-edit.ts 의 addImage 가 그렇게 한다.
// 문서를 닫거나 바꿔 열 때 전부 놓는 것은 wire-app 이 onDocumentChange 로 한다.
import { assetsInHistory } from "../core/asset-usage.ts";
import type { DocState } from "../core/doc-state.ts";
import type { History } from "../core/history.ts";
import type { AssetId } from "../core/objects.ts";
import type { AppStore } from "./app-store.ts";
import type { AssetStore } from "./asset-store.ts";

/** 두 집합의 내용이 같은가 */
function sameMembers(a: ReadonlySet<AssetId>, b: ReadonlySet<AssetId>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/**
 * 상태가 바뀔 때마다·extraChanged 가 알릴 때마다(그리고 부르는 즉시 한 번) 이력이나 extraKeep 의 내용이 바뀌었으면 놓을 그림을 놓는다.
 * 돌려준 함수로 구독을 푼다
 */
export function watchAssetRelease(
  store: AppStore,
  assets: AssetStore,
  extraKeep: () => ReadonlySet<AssetId>,
  extraChanged?: (listener: () => void) => () => void,
): () => void {
  let seen: History<DocState> | null = null;
  let seenExtra: ReadonlySet<AssetId> | null = null;
  const check = (): void => {
    const history = store.getState().doc?.history ?? null;
    if (history === null) return;
    const extra = extraKeep();
    if (history === seen && seenExtra !== null && sameMembers(extra, seenExtra)) return;
    seen = history;
    seenExtra = extra;
    const keep = new Set(assetsInHistory(history));
    for (const id of extra) keep.add(id);
    assets.release(keep);
  };
  check();
  const offStore = store.subscribe(check);
  const offExtra = extraChanged?.(check);
  return () => {
    offStore();
    offExtra?.();
  };
}

/**
 * 열린 문서가 바뀌면(닫힘·다른 문서 — 바탕 원본 번호로 본다) run 을 한 번 부른다. 같은 문서 안의 변화에는 부르지 않는다.
 * wire-app 이 이 자리에서 그림 창고·미리보기 저장소·중간 상태·클립보드를 비운다. 돌려준 함수로 구독을 푼다
 */
export function onDocumentChange(store: Pick<AppStore, "getState" | "subscribe">, run: () => void): () => void {
  let current = store.getState().doc?.sourceId ?? null;
  return store.subscribe(() => {
    const next = store.getState().doc?.sourceId ?? null;
    if (next === current) return;
    current = next;
    run();
  });
}
