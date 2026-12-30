// 끼워 넣은 원본 놓기(2단계 스펙 3장): 그 원본을 가리키는 상태가 이력(past·present·future·base·saved)에 하나도 남지 않으면
// 그 원본의 PDF.js 문서를 닫고, 엔진의 기억에서 빼고(dropSource), 화면이 쥔 File 을 놓는다(sources 에서 빼기).
// 너무 일찍 놓으면 실행 취소로 되살린 쪽을 그릴 수 없으므로, 판정은 이력 전체(sourcesInHistory)로만 한다.
// 문서를 닫을 때의 정리(모든 원본의 PDF.js 문서 닫기·엔진 close)는 열기 흐름(open-flow.ts 의 release)이 한다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { SourceId } from "../core/doc-state.ts";
import { sourcesInHistory } from "../core/source-usage.ts";
import type { AppStore, LoadedSource } from "./app-store.ts";

export interface ReleaseDeps {
  /** 그 원본의 PDF.js 문서를 닫는다 */
  closePdf(pdf: PDFDocumentProxy): void;
  /** 엔진에 그 원본을 놓게 한다(EngineClient.dropSource). 실패는 삼킨다 — 화면 쪽 놓기는 그대로 진행한다 */
  dropSource(id: SourceId): Promise<void>;
}

const ignore = () => {};

/**
 * 상태가 바뀔 때마다(그리고 부르는 즉시 한 번) 이력이 더는 가리키지 않는 끼워 넣은 원본을 놓는다. 바탕 문서는 놓지 않고,
 * 같은 원본을 두 번 놓지 않는다. 끼워 넣는 중이라 아직 커밋되지 않은 원본은 sources 에 없으므로 영향이 없다
 * (과제 12 의 insert-commit 이 원본 등록과 커밋을 한 번의 상태 변화로 한다). 돌려준 함수로 구독을 푼다.
 */
export function watchSourceRelease(store: AppStore, deps: ReleaseDeps): () => void {
  // 놓기를 시작한 원본. sources-released 를 보내는 dispatch 가 이 함수를 다시 부르므로(구독 안의 dispatch) 먼저 적어 둔다
  const released = new WeakSet<LoadedSource>();
  const check = (): void => {
    const doc = store.getState().doc;
    if (doc === null) return;
    const used = sourcesInHistory(doc.history);
    const drop: SourceId[] = [];
    for (const [id, source] of doc.sources) {
      if (id === doc.sourceId || used.has(id) || released.has(source)) continue;
      released.add(source);
      drop.push(id);
      try {
        deps.closePdf(source.pdf);
      } catch {
        // 이미 닫혔어도 놓기는 이어 간다
      }
      try {
        void deps.dropSource(id).catch(ignore);
      } catch {
        // 엔진에 보내지 못했어도 화면 쪽 놓기는 이어 간다(엔진은 다음 build 의 needs 에 없는 원본을 쓰지 않는다)
      }
    }
    if (drop.length > 0) store.dispatch({ type: "sources-released", ids: drop });
  };
  check();
  return store.subscribe(check);
}
