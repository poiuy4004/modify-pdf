// 결과 파일(내려받기·추출·나누기)은 한 번에 하나만 만든다(과제 13 동작 규칙 10). 진행 중에도 쪽 편집은 된다 — 만드는 것은
// 시작할 때의 상태다. 끼워 넣는 동안에는 셋 다 시작하지 않는다(최종 검토 I-1): 넣는 중인 쪽은 아직 상태에 없어, 화면은 넣은
// 뒤의 문서인데 「저장했습니다」라고 한 파일은 넣기 전 문서가 된다. 반대로 만드는 중에 넣기를 시작하는 것은 막지 않는다 — 넣기도
// 쪽 편집의 하나라 위 규칙(만드는 것은 시작할 때의 상태, 내려받기의 저장 지점도 그 상태)대로 넣은 뒤에는 변경이 남는다.
// 막는 이유 문구는 이 파일에 둔다.
import type { AppState, DownloadState, ExportJob } from "./app-store.ts";
import { NO_DOC_REASON } from "./edit-text.ts";

export const EXPORT_BUSY_REASON = "다른 결과 파일을 만드는 중입니다";

/** 끼워 넣는 동안 막는 까닭(과제 15·최종 검토 I-1). 넣는 중인 쪽은 아직 상태에 없어, 만든 결과가 화면과 다르다 */
export const SPLIT_INSERTING_REASON = "PDF 를 끼워 넣는 동안에는 나눌 수 없습니다";
export const DOWNLOAD_INSERTING_REASON = "PDF 를 끼워 넣는 동안에는 내려받을 수 없습니다";
export const EXTRACT_INSERTING_REASON = "PDF 를 끼워 넣는 동안에는 추출할 수 없습니다";

/** 보기 전용 문서(엔진이 열지 못함)의 추출·나누기 — 편집이 아닌 동작이라 그 동작의 말로(최종 검토 Minor 6) */
export const VIEW_ONLY_EXTRACT_REASON = "보기 전용 문서라 쪽을 추출할 수 없습니다";
export const VIEW_ONLY_SPLIT_REASON = "보기 전용 문서라 나눌 수 없습니다";

/** 지금 결과 파일을 만드는 중인 일(없으면 null). 결과 안내 창의 답을 기다리는 동안도 만드는 중이다 */
export function exportBusy(state: AppState): ExportJob | "split" | null {
  if (state.download.busy) return "download";
  if (state.extract.busy) return "extract";
  if (state.split.progress !== null || state.split.notices !== null) return "split";
  return null;
}

/**
 * [나누기]를 막는 까닭(할 수 있으면 null): 문서 없음 → 보기 전용(스펙 4.2·9장 9) → 끼워 넣는 중 → 다른 결과 파일을 만드는 중.
 * 나누기 자신이 만드는 중은 이유가 아니다(대화상자가 떠 있어 버튼에 닿지 않고, 시작은 splitter 가 exportBusy 로 막는다)
 */
export function splitBlock(state: AppState): string | null {
  const doc = state.doc;
  if (doc === null) return NO_DOC_REASON;
  if (doc.viewOnly !== null) return VIEW_ONLY_SPLIT_REASON;
  if (state.insert !== null) return SPLIT_INSERTING_REASON;
  const busy = exportBusy(state);
  if (busy !== null && busy !== "split") return EXPORT_BUSY_REASON;
  return null;
}

/**
 * 내려받기·추출에 공통인 막힘: 그 일 자신이 만드는 중이면 이유가 아니다(버튼은 busy 로 막히고, 시작은 runExport 가 exportBusy 로
 * 거른다 — 만드는 중에 넣기를 시작해도 마찬가지) → 끼워 넣는 중 → 다른 결과 파일을 만드는 중
 */
function exportBlock(state: AppState, job: ExportJob, inserting: string): string | null {
  const busy = exportBusy(state);
  if (busy === job) return null;
  if (state.insert !== null) return inserting;
  return busy !== null ? EXPORT_BUSY_REASON : null;
}

/** [추출]을 막는 까닭(할 수 있으면 null): 문서 없음 → 보기 전용(스펙 4.2·9장 9) → exportBlock */
export function extractBlock(state: AppState): string | null {
  const doc = state.doc;
  if (doc === null) return NO_DOC_REASON;
  if (doc.viewOnly !== null) return VIEW_ONLY_EXTRACT_REASON;
  return exportBlock(state, "extract", EXTRACT_INSERTING_REASON);
}

/**
 * [내려받기]·Ctrl/⌘+S 를 막는 까닭(할 수 있으면 null): exportBlock. 보기 전용 문서는 원본을 그대로 내려받으므로 막지 않는다.
 * 단축키는 이 이유를 상태 알림으로 읽고(과제 13 검토 Minor 6), 버튼은 이름표·제목에 붙인다
 */
export function downloadBlock(state: AppState): string | null {
  if (state.doc === null) return NO_DOC_REASON;
  return exportBlock(state, "download", DOWNLOAD_INSERTING_REASON);
}

/**
 * 엔진이 결과를 만드는 중인가 — busy 이고 결과 안내 창의 답을 기다리는 중이 아니다. 답을 기다리는 동안 기다리는 것은 사용자라
 * 버튼 안 스피너를 멈춘다(막기는 busy 로 그대로 — 과제 13 검토 Minor 7)
 */
export function engineWorking(s: DownloadState): boolean {
  return s.busy && !awaitingAnswer(s);
}

/**
 * 결과 안내 창이 답을 기다리는가 — 보일 줄이 있다. 엔진 알림이 없어도 앱 쪽 줄(가리기의 적용하지 않은 영역 등 — 5단계 B1 과제 9)만으로 창이 뜨므로
 * 알림 종류(notices)가 아니라 줄(lines)로 본다(엔진 알림이 있으면 줄도 있다)
 */
export function awaitingAnswer(s: DownloadState): boolean {
  return s.busy && (s.lines.length > 0 || s.notices.length > 0);
}
