// 중간 상태 걷기(3단계 과제 12, 계획 설계 결정 21·덧붙임 A9). 끄는 동안 쪽의 중간 상태(interim-store.ts)는 캔버스가 조작 중인 개체를 뺀
// 그림을 보이게 한다. 조작이 끝나 지금 상태가 바뀐 뒤에는 그 쪽의 목표 판(지금 상태의 그 쪽 판) 미리보기가 준비되거나 실패하면 걷는다 —
// 그때까지 캔버스는 중간 판을, 덧그리기 층은 commit 된 모습을 보인다(빈 화면·두 번 보임 없음).
//  - 지금 상태가 중간 상태를 둘 때의 상태 그대로면(끄는 중) 둔다.
//  - 바뀌었으면(commit·실행 취소·다시 실행·롤백·다른 조작): 그 쪽이 없거나 개체가 없으면(판 "") 바로, 아니면 목표 판이 ready·failed 일 때 걷는다.
//  - 도구가 바뀌거나 문서가 닫히면 바로 걷는다(문서가 바뀔 때는 wire-app 의 onDocumentChange 도 비운다).
// 끄다가 취소(Esc 등)한 것은 화면이 바로 걷는다.
import { assetsOf } from "../core/asset-usage.ts";
import { contentKey } from "../core/content-key.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { AssetId } from "../core/objects.ts";
import { previewKey } from "../core/view-pages.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import type { AppStore } from "./app-store.ts";
import type { InterimStore } from "./interim-store.ts";

/** 목표 판이 끝났는가(준비·실패). 쪽이 없거나 개체가 없으면 기다릴 것이 없다 */
function settled(present: DocState, page: PageId, previews: Pick<PreviewStore, "get">): boolean {
  const p = Object.hasOwn(present.pages, page) ? present.pages[page] : undefined;
  if (p === undefined || !present.order.includes(page)) return true;
  const content = contentKey(present, page);
  if (content === "") return true;
  const status = previews.get(previewKey(page, p.rotation, content))?.status;
  return status === "ready" || status === "failed";
}

/** 위 규칙으로 걷기를 지켜본다. 돌려준 함수로 멈춘다 */
export function watchInterimRelease(store: AppStore, previews: Pick<PreviewStore, "get" | "subscribe">, interim: InterimStore): () => void {
  // 쪽마다: 중간 상태를 처음 본 때의 지금 상태, 그 뒤 지금 상태가 한 번이라도 바뀌었는가(실행 취소로 같은 상태에 돌아와도 끝난 조작이다)
  const since = new Map<PageId, { state: DocState; present: DocState | undefined; moved: boolean }>();
  let tool = store.getState().tool;
  const check = (): void => {
    const s = store.getState();
    const present = s.doc?.history.present;
    const toolChanged = s.tool !== tool;
    tool = s.tool;
    const pages = [...interim.contents().keys()];
    for (const page of since.keys()) if (!pages.includes(page)) since.delete(page);
    for (const page of pages) {
      const st = interim.get(page);
      if (st === null) continue;
      const seen = since.get(page);
      if (seen === undefined || seen.state !== st) since.set(page, { state: st, present, moved: false });
      const entry = since.get(page)!;
      if (present !== entry.present) entry.moved = true;
      if (present === undefined || toolChanged) interim.set(page, null);
      else if (entry.moved && settled(present, page, previews)) interim.set(page, null);
    }
  };
  check();
  const offs = [store.subscribe(check), previews.subscribe(check), interim.subscribe(check)];
  return () => offs.forEach((off) => off());
}

/** 중간 상태들이 가리키는 그림 자산 — 걷기 전에 놓이지 않게 자산 놓기(asset-release.ts)의 extraKeep 에 더한다 */
export function interimAssets(interim: InterimStore): ReadonlySet<AssetId> {
  const out = new Set<AssetId>();
  for (const page of interim.contents().keys()) {
    const st = interim.get(page);
    if (st !== null) for (const id of assetsOf(st)) out.add(id);
  }
  return out;
}
