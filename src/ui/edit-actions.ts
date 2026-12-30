import type { DownloadState, ExportJob } from "../app/app-store.ts";

/** 편집 화면의 다른 파일 열기·실행 취소·다시 실행·내려받기·추출 동작(App 이 스토어·downloader·extractor·intake 로 만든다) */
export interface EditActions {
  /** [다른 파일 열기]로 고른 파일(intake.open — 변경 경고·큰 파일 질문을 거친다) */
  openFiles(files: File[]): void;
  undo(): void;
  redo(): void;
  download(): void;
  cancelDownload(): void;
  dismissDownloadError(): void;
  /** 작업 줄 [추출](과제 13) */
  extract(): void;
  cancelExtract(): void;
  dismissExtractError(): void;
  /** 작업 줄 [나누기](과제 15): 대화상자를 연다 */
  openSplit(): void;
}

/** 도구 모음·안내가 보는 편집 상태. 문서가 없으면(여는 중) 모두 막힌다 */
export interface EditStatus {
  canUndo: boolean;
  canRedo: boolean;
  /** 실행 취소·다시 실행을 막는 이유(끼워 넣는 중 — 과제 12). 없으면 null */
  locked: string | null;
  download: DownloadState;
  extract: DownloadState;
  /** 결과 파일을 만드는 중인 일(한 번에 하나 — export-busy.ts). 없으면 null */
  exporting: ExportJob | "split" | null;
  /** [내려받기]·Ctrl/⌘+S 를 막는 이유(downloadBlock — 다른 결과 파일을 만드는 중, 끼워 넣는 중). 없으면 null */
  downloadBlocked: string | null;
}

/** 내려받기 버튼의 id: 실패 안내의 [다시 시도]·닫기, 진행 안내의 [취소] 뒤 포커스를 돌려받는다 */
export const DOWNLOAD_BUTTON_ID = "download-button";
/** 작업 줄 [추출] 버튼의 id: 추출의 실패 안내·진행 안내 뒤 포커스를 돌려받는다 */
export const EXTRACT_BUTTON_ID = "extract-button";
/** 작업 줄 [나누기] 버튼의 id: 나누기 대화상자가 닫히면 포커스를 돌려받는다(과제 15) */
export const SPLIT_BUTTON_ID = "split-button";
