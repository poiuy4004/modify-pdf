import { useCallback, useMemo, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageId } from "../core/doc-state.ts";
import { previewKey, previewKeyOfText, type ViewPage } from "../core/view-pages.ts";
import { waitPreview as waitFor } from "../viewer/preview-wait.ts";
import { requestPageDemand } from "../viewer/preview-demand.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import { usePreviewDemand, usePreviewKeep, usePreviewSource, type PreviewSource } from "./usePreviewDemand.ts";

export type { PreviewSource } from "./usePreviewDemand.ts";

const NO_OVERRIDE: ReadonlyMap<PageId, string> = new Map();

/** 두 목록이 같은 쪽을 같은 순서로 가졌는가(같으면 상태를 바꾸지 않아 다시 그리지 않는다) */
function sameIds(a: readonly PageId[], b: readonly PageId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** 본문·썸네일이 알린 그려 둘 쪽. 본문(보이는 쪽 먼저)이 먼저, 그다음 썸네일 — 이 순서로 미리보기를 요청한다 */
function useWantedUnion() {
  const [pane, setPane] = useState<readonly PageId[]>([]);
  const [thumbs, setThumbs] = useState<readonly PageId[]>([]);
  const onPaneWanted = useCallback((ids: readonly PageId[]) => setPane((old) => (sameIds(old, ids) ? old : ids)), []);
  const onThumbWanted = useCallback((ids: readonly PageId[]) => setThumbs((old) => (sameIds(old, ids) ? old : ids)), []);
  const wanted = useMemo(() => new Set([...pane, ...thumbs]), [pane, thumbs]);
  return { wanted, onPaneWanted, onThumbWanted };
}

export interface PreviewWiring {
  store: PreviewStore;
  onPaneWanted: (ids: readonly PageId[]) => void;
  onThumbWanted: (ids: readonly PageId[]) => void;
  /** 글자 캐시의 미리보기 열쇠(view-pages.ts previewTextKey) → 준비된 미리보기 문서 */
  textPdf: (textKey: string) => PDFDocumentProxy | null;
  /** 찾기: 그 쪽의 지금 판 미리보기를 요청하고 기다린다(기다리는 동안 그 열쇠를 지킨다) */
  waitPreview: (page: ViewPage, signal: AbortSignal) => Promise<boolean>;
}

/**
 * 열린 문서 하나의 미리보기 연결(3단계 과제 9): 저장소, 본문·썸네일이 원하는 쪽의 요청(usePreviewDemand), 지킬 열쇠(usePreviewKeep —
 * 지난 판의 진행 중 요청은 끊긴다), 찾기의 미리보기 읽기. 화면 밖 쪽은 요청하지 않는다(찾기가 그 쪽에 닿을 때만).
 */
export function usePreviewWiring(pages: readonly ViewPage[], source: PreviewSource | null, override: ReadonlyMap<PageId, string> = NO_OVERRIDE): PreviewWiring {
  const { store, request } = usePreviewSource(source);
  const { wanted, onPaneWanted, onThumbWanted } = useWantedUnion();
  usePreviewDemand(pages, wanted, request, override);
  const { hold } = usePreviewKeep(store, pages, wanted, override);
  const textPdf = useCallback(
    (textKey: string) => {
      const key = previewKeyOfText(textKey);
      const entry = key === null ? undefined : store.get(key);
      return entry?.status === "ready" ? entry.pdf : null;
    },
    [store],
  );
  const waitPreview = useCallback(
    async (page: ViewPage, signal: AbortSignal) => {
      const key = previewKey(page.id, page.rotation, page.content);
      const release = hold(key);
      try {
        return await waitFor(store, key, () => requestPageDemand(page, request), signal);
      } finally {
        release();
      }
    },
    [store, request, hold],
  );
  return { store, onPaneWanted, onThumbWanted, textPdf, waitPreview };
}
