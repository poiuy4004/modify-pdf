// 엔진 요청에 싣는 그림 편집(5단계 A 과제 5 — 계획 개정 1 D10′·D12′). 글 판정 요청(line-flow·line-revert-flow·replace-flow)과 그림 판정 요청
// (image-edit-flow)이 함께 쓴다.
//  - 글 요청: 그 쪽에 그림 편집이 있을 때만 싣는다(없으면 undefined — 요청이 지금과 같다).
//  - 그림 판정: 그 쪽의 글·그림 편집(대상 포함), 같은 원본의 다른 쪽 그림 편집, 상태의 차례에 남은 그 원본의 쪽 번호.
//  쪽 회전은 싣지 않는다 — 갈기 맞춤은 편집의 fitRotation 으로 고정한다(최종 검토 I1).
//  - 5단계 D(D31·개정 2 F4): 그림 판정은 그 쪽에 문단 편집이 있을 때만 문단 편집과 적용 가리기 영역을 함께 싣는다(없으면 둘 다 싣지 않는다 — 요청이 지금과 같다).
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import { imageEditsOn, toImageInput, type ImageEdit } from "../core/image-edits.ts";
import { lineEditsOn, toLineInput } from "../core/line-edits.ts";
import type { ImageEditInput, ImageJudgeRequestBody } from "../engine/protocol.ts";
import { paragraphInputsOf } from "./paragraph-inputs.ts";
import { redactInputsOf } from "./redact-inputs.ts";

/** 그 쪽의 그림 편집(엔진 입력 꼴). 없으면 undefined */
export function imageInputsOf(state: DocState | undefined, page: PageId): readonly ImageEditInput[] | undefined {
  if (state === undefined) return undefined;
  const edits = imageEditsOn(state, page);
  return edits.length === 0 ? undefined : edits.map(toImageInput);
}

/**
 * 그림 판정 요청(D10′). edit = 판정할 편집(그 쪽 목록의 같은 그리기 자리를 갈아 끼운다).
 * others 는 같은 원본의 차례에 있는 다른 쪽 가운데 그림 편집이 있는 쪽만, order 는 차례에 남은 그 원본의 쪽 번호(차례대로)
 */
export function imageJudgeBody(state: DocState, page: PageId, p: SourcePage, edit: ImageEdit): ImageJudgeRequestBody {
  const images = [...imageEditsOn(state, page).filter((e) => e.draw !== edit.draw), edit].sort((a, b) => a.draw - b.draw).map(toImageInput);
  const others: { index: number; images: readonly ImageEditInput[] }[] = [];
  const order: number[] = [];
  for (const id of state.order) {
    const q = Object.hasOwn(state.pages, id) ? state.pages[id] : undefined;
    if (q === undefined || q.kind !== "source" || q.source !== p.source) continue;
    order.push(q.sourceIndex);
    const theirs = imageEditsOn(state, id);
    if (id !== page && theirs.length > 0) others.push({ index: q.sourceIndex, images: theirs.map(toImageInput) });
  }
  const paragraphs = paragraphInputsOf(state, page);
  const redactions = paragraphs === undefined ? undefined : redactInputsOf(state, page);
  return {
    sourceId: p.source, index: p.sourceIndex,
    lines: lineEditsOn(state, page).map(toLineInput), images, target: edit.draw, others, order,
    ...(paragraphs === undefined ? {} : { paragraphs }), ...(redactions === undefined ? {} : { redactions }),
  };
}
