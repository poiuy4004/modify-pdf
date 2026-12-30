// 내려받기(과제 14, 스펙 2.2·4.3·5.1). 편집이 한 번도 없는 문서와 보기 전용 문서는 들고 있는 원본 Blob 을 그대로 준다
// (엔진을 부르지 않는다 — 사본이 생기지 않고, 엔진이 죽어 있어도 된다). 그 밖에는 엔진이 만든 결과를 준다
// (구조상 바뀐 것이 없으면 엔진은 원본 복사본을 돌려준다 — 암호·제한·서명이 그대로 남는다. "-편집" 이름은 엔진의 identity 로 정한다).
// 만들고·안내하고·저장하고·취소하는 흐름은 추출과 함께 export-run.ts 에 있다.
//
// 저장 지점: 저장 함수를 부른 뒤 build 를 시작한 때의 상태를 저장 지점으로 기억한다(download-saved). 그동안 더 들어온
// 편집은 저장되지 않은 변경으로 남는다. 취소·실패·안내 창에서 그만두면 기억하지 않는다. 한계: download 속성 링크는 브라우저의
// 저장 창에서 사용자가 취소해도 알려 주지 않으므로 "내려받기를 시작함"을 저장으로 본다.
import { downloadName } from "../core/download-name.ts";
import { isDirty, isUntouched } from "../core/history.ts";
import type { AppState, OpenDocument } from "./app-store.ts";
import { baseSource } from "./doc-access.ts";
import { VIEW_ONLY_EDITED } from "./download-text.ts";
import { downloadBlock } from "./export-busy.ts";
import { createExportController, type ExportController, type ExportControllerDeps, type ExportPlan, type ExportSource } from "./export-run.ts";

export type { SaveFile } from "./save-file.ts";

function downloadSource(doc: OpenDocument, flatten: boolean): ExportSource {
  if (doc.viewOnly !== null) {
    // 엔진이 열지 못한 문서. 편집 기록이 있으면(리듀서가 막는다 — 이중 안전) 편집이 빠진 원본을 조용히 주지 않는다
    if (isDirty(doc.history)) return { kind: "error", error: VIEW_ONLY_EDITED };
    return { kind: "original", blob: baseSource(doc).original };
  }
  // 칸 굳히기를 골랐으면 원본 그대로여도 엔진을 거친다(D16 — 보기 전용은 위에서 이미 갈렸다)
  if (isUntouched(doc.history) && !flatten) return { kind: "original", blob: baseSource(doc).original };
  return { kind: "build", state: doc.history.present };
}

/**
 * 내려받기의 계획: 이름은 결과가 원본 그대로면 원래 이름, 아니면 "-편집". 저장하면 시작할 때의 상태가 저장 지점.
 * 막혔으면(끼워 넣는 중 — 최종 검토 I-1) null
 */
export function planDownload(state: AppState, doc: OpenDocument, flatten = false): ExportPlan | null {
  if (downloadBlock(state) !== null) return null;
  const flattening = flatten && doc.viewOnly === null;
  return {
    source: downloadSource(doc, flattening),
    ...(flattening ? { flatten: true } : {}),
    name: (identity) => downloadName(doc.name, !identity),
    saved: { type: "download-saved", sourceId: doc.sourceId, saved: doc.history.present },
  };
}

export type Downloader = ExportController;

export function createDownloader(deps: ExportControllerDeps): Downloader {
  return createExportController(deps, "download", (state, doc) => planDownload(state, doc, deps.forms?.flatten() ?? false));
}
