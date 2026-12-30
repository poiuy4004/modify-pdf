// 편집 요청에 싣는 적용 가리기 영역(5단계 B1 과제 8 — 계획 D25′·D28, 개정 1 M2). 줄 정보(line-info-request.ts)·바꾸기(replace-flow)·
// 그림 목록(image-draw-store) 요청이 함께 쓴다. 적용하지 않은 영역은 파일에 영향이 없으므로(D3) 싣지 않는다. 사각형은 상태에 저장된 그대로
// (상자 원점 기준 쪽 공간) — 사용자 공간으로 바꾸는 것은 엔진 한 곳(redact-areas.ts)이다.
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { appliedOn } from "../core/redactions.ts";

/** 그 쪽의 적용된 영역 사각형(id 차례). 없으면 undefined(요청이 지금과 같다) */
export function redactInputsOf(state: DocState | undefined, page: PageId): readonly Box[] | undefined {
  if (state === undefined) return undefined;
  const applied = appliedOn(state, page);
  return applied.length === 0 ? undefined : applied.map((r) => r.rect);
}
