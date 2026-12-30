import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { drawOverrides } from "../viewer/draw-override.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import type { ObjectHost } from "./object-host.ts";
import { pageSketchable } from "./sketchable.ts";

const NONE: ReadonlyMap<PageId, string> = new Map();
const NEVER = () => false;

export interface DrawOverride {
  /** 쪽마다 캔버스가 그릴 판(지금 판과 다른 쪽만) */
  readonly override: ReadonlyMap<PageId, string>;
  /** 그 쪽(끄는 중이면 중간 상태)의 개체를 덧그리기 층이 모두 그리는가 — 밑그림(resolveBase)도 이때만 */
  readonly sketchable: (page: PageId) => boolean;
}

/**
 * 문서 영역 캔버스가 그릴 판(viewer/draw-override.ts drawOverrides — 3단계 과제 12, 수정 1회차에서 끌기 밖의 바꿈까지). 새 판의 미리보기가
 * 준비되거나 그림 비트맵이 오면 바뀌므로 미리보기 저장소·자산 창고를 구독한다. 내용이 같으면 같은 Map 을 돌려준다(그리기 관리자 refresh 를 줄인다).
 * interim 은 끄는 중의 중간 판(interim.contents()). host 가 없으면(개체 층 없음) 바꾸지 않는다
 */
export function useDrawOverride(
  interim: ReadonlyMap<PageId, string> | undefined,
  pages: readonly ViewPage[],
  previews: PreviewStore,
  host: Pick<ObjectHost, "store" | "interim" | "assets"> | null,
): DrawOverride {
  const want = interim ?? NONE;
  const byId = useMemo(() => new Map(pages.map((p) => [p.id, p] as const)), [pages]);
  const sketchable = useCallback(
    (page: PageId) => {
      if (host === null) return false;
      const state = host.interim.get(page) ?? host.store.getState().doc?.history.present;
      return state !== undefined && pageSketchable(state, page, host.assets);
    },
    [host],
  );
  const last = useRef<ReadonlyMap<PageId, string>>(NONE);
  const snapshot = useCallback(() => {
    last.current = host === null ? want : drawOverrides(want, byId, previews, sketchable, last.current);
    return last.current;
  }, [want, byId, previews, sketchable, host]);
  const subscribe = useCallback(
    (cb: () => void) => {
      const offPreviews = previews.subscribe(cb);
      const offAssets = host?.assets.subscribe(cb);
      return () => {
        offPreviews();
        offAssets?.();
      };
    },
    [previews, host],
  );
  const override = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => ({ override, sketchable: host === null ? NEVER : sketchable }), [override, sketchable, host]);
}
