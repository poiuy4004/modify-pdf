import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { DownloadState, EditScroll, FindAction, FindState, FitMode, InsertState, OpenDocument, PageJump } from "../app/app-store.ts";
import { INSERT_BUSY_DROP_TEXT, VIEW_ONLY_INSERT_REASON } from "../app/insert-text.ts";
import type { PageId } from "../core/doc-state.ts";
import { baseSource } from "../app/doc-access.ts";
import { revealPending } from "../app/find-reduce.ts";
import type { Platform } from "../app/shortcuts.ts";
import { clearHighlights } from "../viewer/find-highlights.ts";
import type { PageRenderer } from "../viewer/page-renderer.ts";
import type { EditNotice } from "../app/app-store.ts";
import type { Selection } from "../core/selection.ts";
import { CopyGapNotice } from "./CopyGapNotice.tsx";
import { EditToast } from "./EditToast.tsx";
import { PageActionBar } from "./PageActionBar.tsx";
import type { PageEditUi } from "./usePageEdit.ts";
import { DocumentPane } from "./DocumentPane.tsx";
import { FindBar } from "./FindBar.tsx";
import { useReplaceWiring } from "./useReplace.ts";
import { ThumbnailPanel } from "./ThumbnailPanel.tsx";
import { EDITOR_TITLE_ID } from "./Toolbar.tsx";
import { useDrawSources } from "./useDrawSources.ts";
import { useDrawOverride } from "./useDrawOverride.ts";
import { useFindSearch } from "./useFindSearch.ts";
import { usePageGeometries } from "./usePageGeometries.ts";
import { useViewGeometries } from "./useViewGeometries.ts";
import { useViewPages } from "./useViewPages.ts";
import { currentThumb } from "./thumb-focus.ts";
import { usePreviewWiring, type PreviewSource } from "./usePreviewWiring.ts";
import type { FindView } from "./usePageFinds.ts";
import type { ZoomActions } from "./zoom-actions.ts";
import type { ObjectHost } from "./object-host.ts";
import { THUMB_PANEL_NAME } from "../app/edit-text.ts";
import { notesSource } from "./thumb-notes.ts";

interface Props {
  doc: OpenDocument;
  /** 문서 위 안내(거절·진단). 가운데 영역 맨 위에 둔다 */
  notices: ReactNode;
  zoom: number;
  fit: FitMode;
  currentPage: number;
  jump: PageJump | null;
  /** 편집 뒤 스크롤 요청(과제 8). seq 가 바뀌면 문서 영역이 한 번 맞춘다 */
  editScroll: EditScroll | null;
  zoomActions: ZoomActions;
  onCurrentPage: (pageIndex: number) => void;
  onGoToPage: (pageIndex: number) => void;
  onAnnounce: (text: string) => void;
  /** 찾기(과제 13) */
  find: FindState;
  onFind: (action: FindAction) => void;
  platform: Platform;
  /** 쪽 편집(과제 10): 작업 줄·썸네일 선택·삭제 */
  pageUi: PageEditUi;
  selection: Selection;
  /** 편집 알림(알림 줄). 닫는 타이머는 이 컴포넌트(문서마다 새로 만들어진다) 안의 EditToast 에 있다 */
  editNotice: EditNotice | null;
  onDismissNotice: (seq: number) => void;
  onUndo: () => void;
  /** 끼워 넣는 중(과제 12) */
  insert: InsertState | null;
  /** 추출하는 중(작업 줄 [추출]의 스피너·막기 — 과제 13) */
  extracting: DownloadState;
  onExtract: () => void;
  onSplit: () => void;
  /**
   * 개체 있는 쪽의 미리보기 저장소와 요청 함수(3단계 — 앱의 preview-flow, 과제 10). 없으면 요청하지 않는다(앱 없이 그리는 시험)
   */
  preview?: PreviewSource | null;
  /** 쪽 → 보일 내용 판(조작 중의 중간 키 — 설계 결정 21, 과제 10·12 가 준다) */
  previewOverride?: ReadonlyMap<PageId, string>;
  /** 개체 층(과제 12)이 앱에서 받는 것 */
  objectHost?: ObjectHost | null;
}

/** 썸네일 패널에 파일을 놓아 끼워 넣기(과제 12): 막힌 이유(보기 전용·넣는 중)와 놓은 파일을 넣을 자리 */
function usePanelDrop(doc: OpenDocument, insert: InsertState | null, pageUi: PageEditUi, onAnnounce: (text: string) => void) {
  const blocked = doc.viewOnly !== null ? VIEW_ONLY_INSERT_REASON : insert !== null ? INSERT_BUSY_DROP_TEXT : null;
  return useMemo(
    () => ({
      blocked,
      onFiles: (files: File[], folders: number, afterId: PageId | null) => pageUi.insertFiles(files, { afterId, folders }),
      onBlocked: onAnnounce,
    }),
    [blocked, pageUi, onAnnounce],
  );
}

/** 문서 영역이 받는 찾기 상태: 막대가 닫혀 있으면 null(강조를 모두 뺀다) */
function useFindView(find: FindState, onFind: (a: FindAction) => void): FindView | null {
  const { open, matches, current, reveal } = find;
  const pending = revealPending(find);
  const onUserScroll = useCallback(() => onFind({ type: "find-user-scroll" }), [onFind]);
  return useMemo(
    () => (open ? { matches, current: current === null ? null : (matches[current] ?? null), reveal, pending, onUserScroll } : null),
    [open, matches, current, reveal, pending, onUserScroll],
  );
}

/** 문서 영역 위에 떠 있는 알림 묶음(복사 안내·편집 알림 — 겹치지 않게 쌓는다) */
function DocFloats(props: Pick<Props, "onAnnounce" | "editNotice" | "onDismissNotice" | "onUndo">) {
  return (
    <div className="doc-floats">
      <CopyGapNotice onAnnounce={props.onAnnounce} />
      <EditToast notice={props.editNotice} onDismiss={props.onDismissNotice} onUndo={props.onUndo} focusAfterUndo={currentThumb} />
    </div>
  );
}

// 열린 문서 하나의 왼쪽 작업 줄·썸네일과 가운데 문서 영역. 문서마다 새로 만들어진다(Editor 의 key) — 앞 문서의 그리기·캔버스는
// 두 그리기 관리자의 destroy 로 모두 정리된다. 쪽 크기(보기 전용 문서의 어림 → 실제)는 둘이 함께 쓴다.
// 썸네일은 문서 영역의 그리기 관리자가 조용할 때만 그린다(PDF.js 워커는 하나).
// 2단계(과제 9): 화면은 편집 상태(history.present)의 순서대로 그린다 — 쪽마다 자기 원본의 PDF.js 문서에서 "원본 회전 +
// 더한 회전"으로(useViewPages), 빈 쪽은 흰 쪽 상자로. 쪽 번호·현재 쪽·찾기의 쪽은 모두 편집 순서의 자리다.
// 3단계(과제 9): 개체 있는 쪽은 엔진이 만든 미리보기 PDF 로 그린다(usePreviewWiring — 문서마다 저장소 하나, 문서를 닫으면 비운다).
// 본문·썸네일이 그려 둘 쪽을 알리면 그 쪽들의 미리보기를 요청하고, 찾기는 개체 있는 쪽의 미리보기를 기다려 그 글로 찾는다.
export function DocumentWorkspace(props: Props) {
  const { doc, notices, zoom, fit, currentPage, jump, editScroll, zoomActions, onCurrentPage, onGoToPage, onAnnounce, find, onFind, platform } = props;
  const { pageUi, selection, editNotice, onDismissNotice, onUndo, insert, extracting, onExtract, onSplit } = props;
  const base = baseSource(doc);
  const baseGeo = usePageGeometries(base.pdf, base.pages, doc.pagesEstimated);
  const pages = useViewPages(doc, baseGeo.pages);
  const geo = useViewGeometries(pages, baseGeo, doc.sourceId);
  const preview = usePreviewWiring(pages, props.preview ?? null, props.previewOverride);
  // 미리보기 요청은 중간 판·지금 판 그대로(위), 캔버스가 그릴 판은 새 판이 아직이면 원래 쪽 밑그림으로 바꾼 것(과제 12 — viewer/draw-override.ts)
  const drawOverride = useDrawOverride(props.previewOverride, pages, preview.store, props.objectHost ?? null);
  const draw = useDrawSources(pages, doc.sources, preview.store, drawOverride);
  const [gate, setGate] = useState<PageRenderer | null>(null);
  const pageCount = pages.length;
  useFindSearch({ pages, sources: doc.sources, sourcePdf: draw.sourcePdf, previewPdf: preview.textPdf, waitPreview: preview.waitPreview, find, currentPage, gate, onFind });
  const findView = useFindView(find, onFind);
  const replace = useReplaceWiring(props.objectHost ?? null, geo.pages, zoom); // 4단계 B 과제 11
  const fileDrop = usePanelDrop(doc, insert, pageUi, onAnnounce);
  const host = props.objectHost ?? null;
  const notes = useMemo(() => (host === null ? null : notesSource(host.store)), [host]);
  const onInsertFiles = useCallback((files: File[]) => pageUi.insertFiles(files), [pageUi]);
  useEffect(() => clearHighlights, []); // 문서를 닫으면 남은 강조를 모두 뺀다
  return (
    <>
      <aside className="editor__thumbs" aria-label={THUMB_PANEL_NAME}>
        <PageActionBar edit={pageUi.edit} onInsertFiles={onInsertFiles} extracting={extracting} onExtract={onExtract} onSplit={onSplit} />
        <ThumbnailPanel pages={pages} geo={geo} resolve={draw.resolveConfirmed} currentPos={currentPage} gate={gate} onGoTo={onGoToPage}
          selection={selection} platform={platform} actions={pageUi} insert={insert} onCancelInsert={pageUi.cancelInsert} fileDrop={fileDrop}
          previews={preview.store} onWanted={preview.onThumbWanted} notes={notes} />
      </aside>
      <main className="editor__main" aria-labelledby={EDITOR_TITLE_ID}>
        {notices}
        <div className="editor__doc">
          {find.open && <FindBar find={find} pageCount={pageCount} currentPage={currentPage} platform={platform} onFind={onFind} onAnnounce={onAnnounce} replace={replace}
            mark={props.objectHost?.redact?.findMark ?? null} />}
          <DocumentPane pages={pages} sources={doc.sources} resolve={draw.resolve} resolveBase={draw.resolveBase} editScroll={editScroll} geo={geo} jump={jump} onRenderer={setGate}
            zoom={zoom} fit={fit} onZoom={zoomActions.change} onFitApplied={zoomActions.applyFit} onCurrentPage={onCurrentPage} onAnnounce={onAnnounce}
            find={findView} previews={preview.store} onWanted={preview.onPaneWanted} override={drawOverride.override} objectHost={props.objectHost ?? null} />
          <DocFloats onAnnounce={onAnnounce} editNotice={editNotice} onDismissNotice={onDismissNotice} onUndo={onUndo} />
        </div>
      </main>
    </>
  );
}
