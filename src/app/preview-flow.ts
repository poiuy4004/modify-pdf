// 쪽 미리보기 요청 흐름(3단계 과제 10, 계획 설계 결정 9·20·21). 화면(usePreviewDemand)이 원하는 쪽의 판(더한 회전 + 내용 판)을 요청하면
//  1) 그 판이 지금 상태(history.present)나 그 쪽의 중간 상태(interim-store.ts)의 판일 때만 만든다 — 지난 판은 만들 수 없다(그 열쇠에
//     다른 판의 그림이 담기지 않게). 그래서 요청이 쌓이지 않는다: 지난 판의 요청은 엔진에 가지 않고, 진행 중인 것은 화면의 keep 이 끊는다.
//  2) 한 쪽짜리 상태(screenPreviewState — previewState 에서 메모를 뺀 것, 과제 16)와 그 쪽의 자산 짐(payloadForPage)으로 엔진 preview 를 부른다. cancelled·source-missing 은 한 번
//     다시 요청한다(preview-retry.ts).
//  3) 끝내 실패하면 결정 20(A12 로 좁힘): 실패한 판이 지금 상태의 그 쪽 판이고 지금 상태가 마지막 개체 commit(lastObjectCommit)이며
//     그 commit 이 그 쪽을 바꿨고(앞 칸에서는 다른 판) 앞 칸의 그 쪽 판이 그려진다고 확인됐고(previousConfirmed) 같은 문서일 때만
//     그 commit 을 롤백하고(합쳐진 칸이면 칸 전체) 까닭을 알린다. 그 밖(실행 취소로 돌아온 판·중간 상태·쪽 편집 뒤)은 쪽 실패 표시
//     (과제 9 — 저장소의 failed)가 맡는다. 글 편집 commit(4단계 A)은 lastObjectCommit 을 지우므로 여기서 되돌리지 않는다(스펙 4). 끊긴 요청(signal)·한 번 다시 한 뒤의 cancelled·source-missing 은 조작 탓이 아니라 롤백하지 않는다.
// 미리보기 저장소는 앱이 하나 쥐고(wire-app.ts) 문서가 바뀌면 비운다 — 문서 세대는 바탕 원본 번호(sourceId)로 본다.
import type { Rotation } from "../core/coords.ts";
import { contentKey } from "../core/content-key.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { screenPreviewState } from "../core/preview-state.ts";
import { previewKey } from "../core/view-pages.ts";
import type { EngineClient } from "../engine/client.ts";
import { isTransientPreviewError, retryOnceOnTransient } from "../viewer/preview-retry.ts";
import type { PreviewMaker, PreviewStore } from "../viewer/preview-store.ts";
import type { AppStore } from "./app-store.ts";
import type { AssetStore } from "./asset-store.ts";
import { failureReason } from "./download-text.ts";
import { MissingAssetError, payloadForPage, type FontSource } from "./engine-payload.ts";
import { createUnfilledMemory, sanitizeUnfilled, type UnfilledMemory } from "./preview-unfilled.ts";
import { PREVIEW_MISSING_ASSET_REASON } from "./object-text.ts";
import type { InterimStore } from "./interim-store.ts";

/**
 * 그 쪽의 그 판 미리보기를 만드는 함수. 지금 상태(또는 그 쪽의 중간 상태)의 그 쪽 더한 회전이 rotation 이 아니거나 내용 판이 content 가
 * 아니면 null — 만들 수 없는 판은 요청하지 않는다
 */
export type MakePreview = (page: PageId, rotation: Rotation, content: string) => PreviewMaker | null;

/** 그 쪽·그 판의 미리보기를 요청한다(저장소가 같은 열쇠를 한 번만 만든다. 이미 있으면 쓴 차례만 새로 적는다) */
export type RequestPreview = (page: PageId, rotation: Rotation, content: string) => void;

export interface PreviewFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "preview">;
  readonly previews: PreviewStore;
  readonly assets: AssetStore;
  readonly fonts: FontSource;
  readonly interim: InterimStore;
  /**
   * 미리보기 응답이 그 쪽의 줄 정보를 실어 왔을 때(4단계 A — 글 편집이 있는 쪽, 스펙 6.1): 그 판(state 의 그 쪽)의 줄 정보로 넣는다.
   * wire-app.ts 가 lineFlow.accept 를 잇는다 — 편집을 적용한 뒤 화면이 줄 정보를 다시 묻지 않게(과제 11)
   */
  readonly onLines?: (page: PageId, state: DocState, info: LinePageInfo) => void;
  /**
   * 미리보기 응답마다(5단계 C D30): 그 쪽에서 엔진이 채우지 못한 칸 이름(값은 없다). 빈 목록이면 그 쪽의 표시를 지운다.
   * 취소됐거나 이미 지난 판의 응답은 부르지 않는다 — 지금 판의 표시를 덮어쓰지 않게
   */
  readonly onUnfilled?: (page: PageId, names: readonly string[]) => void;
}

export interface PreviewFlow {
  readonly request: RequestPreview;
  readonly makePreview: MakePreview;
  /** 앱을 내릴 때: 새 요청을 받지 않고 늦게 온 실패로 롤백하지 않는다 */
  dispose(): void;
}

/** state 의 그 쪽이 그 판(더한 회전 + 내용 판)인가 */
function isVersion(state: DocState, page: PageId, rotation: Rotation, content: string): boolean {
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  return p !== undefined && state.order.includes(page) && p.rotation === rotation && contentKey(state, page) === content;
}

const NOOP_MAKER: PreviewMaker = () => Promise.reject(new Error("이미 있는 열쇠"));

/** 그 판을 가진 상태: 지금 상태, 아니면 그 쪽의 중간 상태. 둘 다 아니면 null */
function stateFor(deps: PreviewFlowDeps, page: PageId, rotation: Rotation, content: string): DocState | null {
  const present = deps.store.getState().doc?.history.present;
  if (present !== undefined && isVersion(present, page, rotation, content)) return present;
  const between = deps.interim.get(page);
  return between !== null && isVersion(between, page, rotation, content) ? between : null;
}

interface Attempt {
  readonly sourceId: string;
  readonly page: PageId;
  readonly rotation: Rotation;
  readonly content: string;
}

/**
 * 직전 상태(마지막 칸 앞)의 그 쪽 판이 그려진다고 확인됐는가(A12): 개체가 없는 쪽(원본 그대로인 판)이거나, 그 판의 미리보기가 저장소에
 * ready 로 있다. 저장소를 그대로 묻는다 — 따로 기억하지 않으므로 더 드는 메모리가 없고(저장소 상한 PREVIEW_CACHE_MAX 안), 문서를 닫거나
 * 바꾸면 저장소와 함께 비워진다. 밀려나 없어진 판·loading·failed 는 확인되지 않은 것으로 본다(되돌리지 않는 쪽이 안전하다)
 */
function previousConfirmed(previews: PreviewStore, previous: DocState | undefined, page: PageId): boolean {
  if (previous === undefined || !previous.order.includes(page) || !Object.hasOwn(previous.pages, page)) return false;
  const content = contentKey(previous, page);
  if (content === "") return true;
  return previews.get(previewKey(page, previous.pages[page]!.rotation, content))?.status === "ready";
}

/**
 * 결정 20 의 롤백(A12 로 좁힘): 끊기지 않은 실패이고, 같은 문서의 지금 상태가 마지막 개체 commit 이며, 그 commit 이 바꾼 쪽이 실패한
 * 판이고, 그 쪽의 직전 판이 그려진다고 확인됐을 때만 — 그래야 실패가 마지막 칸 탓이다
 */
function rollbackOnFailure(store: AppStore, previews: PreviewStore, e: unknown, signal: AbortSignal, at: Attempt): void {
  if (signal.aborted || isTransientPreviewError(e)) return;
  const s = store.getState();
  const present = s.doc?.history.present;
  if (s.doc === null || s.doc.sourceId !== at.sourceId || present === undefined || present !== s.lastObjectCommit) return;
  if (!isVersion(present, at.page, at.rotation, at.content)) return;
  // 마지막 칸(합쳐진 칸이면 칸 전체)이 이 쪽을 바꾼 것이어야 한다 — 그 앞 상태에서도 이 쪽이 같은 판이면 실패는 그 앞의 조작 탓이다.
  // 그때 되돌리면 다른 쪽의 죄 없는 조작이 사라진다(과제 10 브라우저 확인에서 찾음). 쪽 실패 표시가 맡는다
  const previous = s.doc.history.past.at(-1);
  if (previous !== undefined && isVersion(previous, at.page, at.rotation, at.content)) return;
  // 같은 쪽의 앞 조작(깨진 개체 넣기)이 원인일 수 있으면 — 직전 판이 그려진다고 확인되지 않았으면 — 되돌리지 않는다. 정상 조작을 잃는
  // 것이 깨진 개체가 남는 것보다 나쁘다. 쪽 실패 표시([다시 시도])가 맡고, 사용자는 실행 취소로 빠져나온다(과제 12 재검토)
  if (!previousConfirmed(previews, previous, at.page)) return;
  const reason = e instanceof MissingAssetError ? PREVIEW_MISSING_ASSET_REASON : failureReason("download", e);
  store.dispatch({ type: "object-rollback", expected: present, reason });
}

/** 그 상태의 그 쪽을 엔진에 보내는 만들기(cancelled·source-missing 은 한 번 다시) */
function engineMaker(deps: PreviewFlowDeps, state: DocState, page: PageId, current: () => boolean, remember: (names: readonly string[]) => void): PreviewMaker {
  return retryOnceOnTransient(async (signal) => {
    const payload = payloadForPage(state, page, deps.assets, deps.fonts);
    const out = await deps.engine.preview(screenPreviewState(state, page), payload, signal);
    if (out.lines !== undefined) deps.onLines?.(page, state, out.lines);
    // 실패 때는 부르지 않는다 — 이름을 알 수 없어 이전 꼬리표를 그대로 둔다
    if (!signal.aborted && current()) {
      const names = sanitizeUnfilled(out.unfilled);
      remember(names);
      deps.onUnfilled?.(page, names);
    }
    return out.bytes;
  });
}

export function createPreviewFlow(deps: PreviewFlowDeps): PreviewFlow {
  const { store, previews } = deps;
  let disposed = false;
  const sourceOf = () => store.getState().doc?.sourceId ?? "";
  const memory: UnfilledMemory = createUnfilledMemory((k) => previews.get(k) !== undefined);

  const makePreview: MakePreview = (page, rotation, content) => {
    const state = stateFor(deps, page, rotation, content);
    const sourceId = store.getState().doc?.sourceId;
    if (state === null || sourceId === undefined) return null;
    const key = previewKey(page, rotation, content);
    const make = engineMaker(deps, state, page, () => stateFor(deps, page, rotation, content) !== null, (names) => memory.record(key, sourceId, names));
    const at: Attempt = { sourceId, page, rotation, content };
    return async (signal) => {
      try {
        return await make(signal);
      } catch (e) {
        if (!disposed) rollbackOnFailure(store, previews, e, signal, at);
        throw e;
      }
    };
  };

  const request: RequestPreview = (page, rotation, content) => {
    if (disposed) return;
    const key = previewKey(page, rotation, content);
    const hit = previews.get(key);
    if (hit !== undefined) {
      // 캐시 적중: 실행 취소로 옛 열쇠가 다시 맞을 수 있다 — 그 판의 꼬리표를 다시 알린다(준비된 항목만)
      if (hit.status === "ready") deps.onUnfilled?.(page, memory.recall(key, sourceOf()));
      return previews.ensure(key, page, NOOP_MAKER);
    }
    const make = makePreview(page, rotation, content);
    if (make !== null) previews.ensure(key, page, make);
  };

  return {
    request,
    makePreview,
    dispose() {
      disposed = true;
    },
  };
}
