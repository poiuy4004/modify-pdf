import { useMemo } from "react";
import type { AppState, AppStore } from "../app/app-store.ts";
import type { Downloader } from "../app/download.ts";
import { downloadBlock, exportBusy } from "../app/export-busy.ts";
import type { Extractor } from "../app/extract.ts";
import type { Splitter } from "../app/split-run.ts";
import { canRedo, canUndo } from "../core/history.ts";
import { INSERTING_EDIT_REASON } from "../app/edit-text.ts";
import type { EditActions, EditStatus } from "./edit-actions.ts";

/** 도구 모음·작업 줄·단축키가 쓰는 다른 파일 열기·실행 취소·다시 실행·내려받기·추출 동작 */
export function useEditActions(store: AppStore, exporters: { downloader: Downloader; extractor: Extractor; splitter: Splitter }, openFiles: (files: File[]) => void): EditActions {
  const { downloader, extractor, splitter } = exporters;
  return useMemo<EditActions>(
    () => ({
      openFiles,
      // 2단계: 무엇을 되돌렸는지 상태 알림으로 읽힌다("○○ 을(를) 실행 취소했습니다"). 1단계에는 이력이 없어 버튼이 눌리지 않는다
      undo: () => store.dispatch({ type: "undo" }),
      redo: () => store.dispatch({ type: "redo" }),
      download: downloader.start,
      cancelDownload: downloader.cancel,
      dismissDownloadError: downloader.dismissError,
      extract: extractor.start,
      cancelExtract: extractor.cancel,
      dismissExtractError: extractor.dismissError,
      openSplit: splitter.open,
    }),
    [store, downloader, extractor, splitter, openFiles],
  );
}

/** 열린 문서의 편집 상태(문서가 없으면 null) */
export function useEditStatus(state: AppState): EditStatus | null {
  const { doc, download, extract, editLock } = state;
  const history = doc?.history ?? null;
  const locked = editLock === null ? null : INSERTING_EDIT_REASON;
  const exporting = exportBusy(state);
  const downloadBlocked = downloadBlock(state);
  return useMemo(
    () => (history === null ? null : { canUndo: canUndo(history), canRedo: canRedo(history), locked, download, extract, exporting, downloadBlocked }),
    [history, download, extract, exporting, locked, downloadBlocked],
  );
}
