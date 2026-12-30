// 추출(스펙 4.5, 과제 13): 작업 줄의 대상(선택이 있으면 선택, 없으면 지금 쪽)만 지금 순서·지금 회전대로 담은 PDF 하나.
// engine.build(subsetState(present, 대상)) — 빠진 쪽은 지운 쪽과 같이 정리된다(책갈피·링크·양식·구조 정보, 암호 다시 걸기, 알림).
// 손대지 않은 문서도 엔진을 거친다(원본 Blob 을 주면 빠진 쪽이 그대로 남는다). 대상이 문서 전체이고 상태가 원본 그대로면 엔진이
// 원본 바이트를 준다 — 이름은 그래도 "-추출". 열린 문서·이력·저장 지점·선택은 바뀌지 않는다(저장이 아니다).
// 내려받기와 같은 흐름(export-run.ts)·같은 기다림 표시·같은 안내 창을 쓴다.
import { extractName } from "../core/download-name.ts";
import { subsetState } from "../core/page-ops.ts";
import type { AppState, OpenDocument } from "./app-store.ts";
import { extractBlock } from "./export-busy.ts";
import { createExportController, type ExportController, type ExportControllerDeps, type ExportPlan } from "./export-run.ts";
import { defaultTargets } from "./page-edit.ts";

export type Extractor = ExportController;

function planExtract(state: AppState, doc: OpenDocument): ExportPlan | null {
  const targets = defaultTargets(state);
  if (extractBlock(state) !== null || targets.length === 0) return null;
  return { source: { kind: "build", state: subsetState(doc.history.present, targets) }, name: () => extractName(doc.name) };
}

export function createExtractor(deps: ExportControllerDeps): Extractor {
  return createExportController(deps, "extract", planExtract);
}
