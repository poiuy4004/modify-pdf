import { useCallback, useEffect, useRef, useState } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { RequestPreview } from "../app/preview-flow.ts";
import { previewKey, type ViewPage } from "../core/view-pages.ts";
import { closePreviewPdf, loadPreviewPdf } from "../viewer/preview-load.ts";
import { createPreviewStore, type PreviewStore } from "../viewer/preview-store.ts";
import { requestWantedPreviews } from "../viewer/preview-demand.ts";

// 요청 함수·만들기 함수의 꼴은 앱의 미리보기 흐름(app/preview-flow.ts — 3단계 과제 10)이 정한다
export type { MakePreview, RequestPreview } from "../app/preview-flow.ts";

/** 화면이 쓰는 미리보기 저장소와 요청 함수(앱이 하나 쥔다 — wire-app.ts) */
export interface PreviewSource {
  readonly store: PreviewStore;
  readonly request: RequestPreview;
}

/**
 * 그릴 쪽(본문·썸네일이 원하는 쪽 — wanted 의 순서가 요청 순서) 가운데 content 가 있는 쪽마다 request. 저장소가 같은 열쇠를 한 번만
 * 만들므로 여러 번 불러도 된다(3단계 과제 9).
 */
export function usePreviewDemand(pages: readonly ViewPage[], wanted: ReadonlySet<PageId>, request: RequestPreview, override?: ReadonlyMap<PageId, string>): void {
  useEffect(() => requestWantedPreviews(pages, wanted, request, override), [pages, wanted, request, override]);
}

const NO_REQUEST: RequestPreview = () => {};

/**
 * 열린 문서 하나의 미리보기 저장소와 요청 함수. 앱이 준 것(source)을 쓰고, 없으면(앱 없이 그리는 시험 등) 요청을 받지 않는 빈 저장소.
 * 문서를 닫으면(이 훅이 사라지면) 저장소를 비운다 — 진행 중 요청을 끊고 PDF.js 문서를 닫는다(앱도 문서가 바뀌면 비운다 — 두 번 비워도 된다).
 * 같은 열쇠의 중복 요청·한 번 다시 요청·실패 시 롤백은 앱의 요청 함수(preview-flow.ts)가 맡는다.
 */
export function usePreviewSource(source: PreviewSource | null): PreviewSource {
  const [fallback] = useState<PreviewSource>(() => ({ store: createPreviewStore(loadPreviewPdf, closePreviewPdf), request: NO_REQUEST }));
  const chosen = source ?? fallback;
  const store = chosen.store;
  useEffect(() => () => store.clear(), [store]);
  return chosen;
}

/**
 * 저장소가 지킬 열쇠(PreviewStore.keep): 원하는 쪽마다 지금 판, override(중간 판)가 있으면 그 판, 마지막으로 준비된 판, 그리고 찾기가
 * 기다리는 열쇠(hold). 그 밖의 진행 중 요청은 끊긴다 — 끄는 동안 지난 판의 요청이 쌓이지 않는다.
 * hold 는 찾기가 쓴다: 기다리는 동안 그 열쇠를 지키고, 돌려준 함수로 놓는다.
 */
export function usePreviewKeep(
  store: PreviewStore,
  pages: readonly ViewPage[],
  wanted: ReadonlySet<PageId>,
  override: ReadonlyMap<PageId, string>,
): { hold: (key: string) => () => void } {
  const held = useRef(new Map<string, number>());
  const latest = useRef({ pages, wanted, override });
  const apply = useCallback(() => {
    const { pages: ps, wanted: want, override: over } = latest.current;
    const keys = new Set(held.current.keys());
    for (const p of ps) {
      if (!want.has(p.id)) continue;
      // 중간 판(끄는 동안 보이는 판)과 지금 판(놓은 뒤의 목표 판 — 이것이 와야 중간 판을 걷는다, 과제 12)을 함께 지킨다
      const shown = over.get(p.id);
      if (shown !== undefined && shown !== "") keys.add(previewKey(p.id, p.rotation, shown));
      if (p.content !== "") keys.add(previewKey(p.id, p.rotation, p.content));
      const ready = store.latestReady(p.id, p.rotation);
      if (ready !== null) keys.add(ready.key);
    }
    store.keep(keys);
  }, [store]);
  // usePreviewDemand(같은 커밋의 앞선 효과)가 지금 판을 요청한 뒤에 지킬 것을 정한다
  useEffect(() => {
    latest.current = { pages, wanted, override };
    apply();
  }, [pages, wanted, override, apply]);
  const hold = useCallback(
    (key: string) => {
      held.current.set(key, (held.current.get(key) ?? 0) + 1);
      apply();
      return () => {
        const n = (held.current.get(key) ?? 1) - 1;
        if (n <= 0) held.current.delete(key);
        else held.current.set(key, n);
      };
    },
    [apply],
  );
  return { hold };
}
