// 줄 정보 요청 하나(5단계 B1 과제 8): 줄 층 읽기(line-flow)·되돌리기 연쇄(line-revert-flow)·바꾸기 다시 묶기(replace-flow)가 함께 쓴다.
// 그 쪽의 그림 편집(5단계 A D12′)과 적용 가리기 영역(D25′ — 걸친 줄은 엔진이 redacted·빈 글로 낸다)을 있을 때만 싣는다 — 둘 다 없으면 요청이 지금과 같다.
// 5단계 D(D31): 그 쪽의 문단 편집도 있을 때만 싣는다(적용 영역을 함께 — D35: 엔진이 영역에 걸친 문단을 응답에서 뺀다).
import type { SourcePage } from "../core/doc-state.ts";
import type { Box } from "../core/coords.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import type { EngineClient } from "../engine/client.ts";
import type { ImageEditInput, LineEditInput, ParagraphEditInput } from "../engine/protocol.ts";

/** 줄 정보 요청에 더 싣는 것(없으면 싣지 않는다) */
export interface LineInfoExtras {
  readonly images?: readonly ImageEditInput[] | undefined;
  readonly redactions?: readonly Box[] | undefined;
  readonly paragraphs?: readonly ParagraphEditInput[] | undefined;
}

/** 쪽 p 의 줄 정보를 묻는다. 실린 것이 없으면 인자를 줄여(signal 이 없으면 넷) 지금과 같은 요청으로 */
export function askLineInfo(engine: Pick<EngineClient, "lineInfo">, p: SourcePage, edits: readonly LineEditInput[], signal: AbortSignal | undefined, extras: LineInfoExtras): Promise<LinePageInfo> {
  const { images, redactions, paragraphs } = extras;
  if (paragraphs !== undefined) return engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits, signal, images, redactions, paragraphs);
  if (redactions !== undefined) return engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits, signal, images, redactions);
  if (images !== undefined) return engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits, signal, images);
  return signal === undefined ? engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits) : engine.lineInfo(p.source, p.sourceIndex, p.rotation, edits, signal);
}
