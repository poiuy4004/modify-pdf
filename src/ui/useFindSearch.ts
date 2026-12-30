import { useEffect, useMemo, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { FindAction, FindState, LoadedSource } from "../app/app-store.ts";
import type { SourceId } from "../core/doc-state.ts";
import { prepareQuery } from "../core/find.ts";
import { isPreviewTextKey, type ViewPage } from "../core/view-pages.ts";
import { runSearch, viewPageItems } from "../viewer/find-search.ts";
import { createWaitTurn, type RenderGate } from "../viewer/find-turn.ts";
import { createPageTextCache, type PageTextCache } from "../viewer/page-text-cache.ts";

/** 쪽 결과를 상태에 넣는 간격. 캐시에 담긴 쪽은 아주 빨리 와서 쪽마다 넣으면 앱 전체가 쪽마다 다시 그려진다 */
const FLUSH_MS = 100;

// 쪽 결과 묶어 넣기: 처음 것은 바로(첫 결과가 늦지 않게), 그 뒤로는 FLUSH_MS 마다 한꺼번에(한 작업 안의 여러 dispatch 는
// React 가 한 번에 그린다).
function createBatcher(dispatch: (a: FindAction) => void) {
  let queue: FindAction[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    last = performance.now();
    const out = queue;
    queue = [];
    for (const a of out) dispatch(a);
  };
  return {
    push(a: FindAction) {
      queue.push(a);
      const wait = last + FLUSH_MS - performance.now();
      if (wait <= 0) flush();
      else timer ??= setTimeout(flush, wait);
    },
    flush,
    cancel() {
      clearTimeout(timer);
      queue = [];
    },
  };
}

interface Input {
  /** 편집 순서의 그릴 쪽(검색은 이 자리 순서로 돈다 — Match.page 는 자리) */
  pages: readonly ViewPage[];
  /** 지금 화면이 쥔 원본들(놓인 원본의 글자 캐시를 지운다) */
  sources: ReadonlyMap<SourceId, LoadedSource>;
  /** 원본 번호 → PDF.js 문서(useDrawSources) */
  sourcePdf: (source: SourceId) => PDFDocumentProxy | null;
  /** 미리보기 글자 열쇠(preview:쪽#판) → 준비된 미리보기 문서(없으면 null). 문서 동안 그대로(3단계 과제 9) */
  previewPdf: (textKey: string) => PDFDocumentProxy | null;
  /** 개체 있는 쪽의 미리보기를 요청하고 기다린다: 준비되면 참(그 글로 찾는다), 실패면 거짓(원래 쪽 글로 찾는다) */
  waitPreview: (page: ViewPage, signal: AbortSignal) => Promise<boolean>;
  find: FindState;
  /** 검색을 시작할 쪽(시작할 때의 현재 쪽) */
  currentPage: number;
  /** 문서 영역의 그리기 관리자: 그리기가 바쁘면 쪽 글자 읽기를 미룬다(PDF.js 워커는 하나) */
  gate: RenderGate | null;
  onFind: (action: FindAction) => void;
}

/** 화면이 놓은 원본(sources 에서 빠진 것)의 글자 캐시 항목을 지운다 */
function useDropReleased(cache: PageTextCache, sources: ReadonlyMap<SourceId, LoadedSource>): void {
  const seen = useRef(new Set(sources.keys()));
  useEffect(() => {
    for (const id of seen.current) if (!sources.has(id)) cache.dropSource(id);
    seen.current = new Set(sources.keys());
  }, [cache, sources]);
}

// 찾기 상태가 "찾는 중"이 될 때마다(검색어·다시 시도·열기·편집 = 판 번호) 문서 전체를 자리 순서로 한 쪽씩 찾는다. 판이
// 바뀌거나 막대를 닫거나 문서가 바뀌면(이 훅이 사라짐) 진행 중 검색을 끊는다. 쪽 글자 캐시는 문서마다 하나이고 키가
// 원본 + 원본 쪽 번호라 편집 뒤 다시 찾을 때 이미 읽은 쪽은 다시 읽지 않는다. 문서를 닫으면 비운다.
// 3단계(과제 9): 개체 있는 쪽의 글은 미리보기 PDF 에서 읽는다(키 preview:쪽#판 — 같은 판이면 다시 읽지 않는다).
export function useFindSearch({ pages, sources, sourcePdf, previewPdf, waitPreview, find, currentPage, gate, onFind }: Input): void {
  const cache = useMemo(() => createPageTextCache((source) => (isPreviewTextKey(source) ? previewPdf(source) : sourcePdf(source))), [sourcePdf, previewPdf]);
  useEffect(() => () => cache.clear(), [cache]);
  useDropReleased(cache, sources);
  const latest = useRef({ currentPage, gate, onFind, pages, waitPreview });
  useEffect(() => {
    latest.current = { currentPage, gate, onFind, pages, waitPreview };
  }, [currentPage, gate, onFind, pages, waitPreview]);
  const pageCount = pages.length;

  const query = find.status === "searching" ? prepareQuery(find.query) : null;
  const { run } = find;
  useEffect(() => {
    if (query === null) return;
    const abort = new AbortController();
    const batch = createBatcher((a) => latest.current.onFind(a));
    // 검색을 시작할 때의 편집 순서로 돈다(편집하면 찾기 상태의 판이 바뀌어 처음부터 다시 찾는다)
    // 개체 있는 쪽은 미리보기를 기다려 그 글(넣은 텍스트 상자 포함)로 찾는다 — 끊기면 기다림도 끝난다
    const preview = (p: ViewPage) => latest.current.waitPreview(p, abort.signal);
    const deps = { getItems: viewPageItems(latest.current.pages, cache.get, preview), waitTurn: createWaitTurn(() => latest.current.gate) };
    void runSearch({ query, pageCount, startPage: latest.current.currentPage, signal: abort.signal }, deps, {
      onPage: (page, matches, hasText) => batch.push({ type: "find-page", run, page, matches, hasText }),
      onFailed: (page) => batch.push({ type: "find-page-failed", run, page }),
      onSkipped: (page) => batch.push({ type: "find-page-skipped", run, page }),
      onDone: (truncated) => {
        batch.push({ type: "find-done", run, truncated });
        batch.flush();
      },
    });
    return () => {
      abort.abort();
      batch.cancel();
    };
  }, [query, run, pageCount, cache]);
}
