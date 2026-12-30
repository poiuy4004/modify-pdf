// 줄 요청·문단 요청에 싣는 그 쪽의 문단 편집(5단계 D — 계획 D31). 없으면 undefined 를 돌려 요청이 지금과 같게 한다(GC16 — image-edit-inputs.ts 꼴).
// 첫 화면 번들에 든다(줄 흐름이 쓴다).
import type { DocState, PageId } from "../core/doc-state.ts";
import { paragraphEditsOn, toParagraphInput } from "../core/paragraph-edits.ts";
import type { ParagraphEditInput } from "../engine/protocol.ts";

export function paragraphInputsOf(state: DocState | undefined, page: PageId, except?: number): readonly ParagraphEditInput[] | undefined {
  if (state === undefined) return undefined;
  const list = paragraphEditsOn(state, page).filter((e) => e.lines[0] !== except);
  return list.length === 0 ? undefined : list.map(toParagraphInput);
}
