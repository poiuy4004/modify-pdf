// 문단 편집의 상태 전이(5단계 D — 계획 D9·D10). 줄 편집과 같은 문(commitBlocked·expected)을 쓰고 이력 한 칸으로 넣는다(line-reduce.ts 의 withCommit).
//  - paragraph-commit: 엔진 판정을 받은 문단 편집을 넣은 다음 상태(그 줄들의 줄 편집·겹치는 문단 편집은 같은 칸에서 사라진다 — putParagraphEdit).
//  - paragraph-revert: 첫 줄이 first 인 문단 편집을 없앤 다음 상태([원래대로], 또는 글이 원래와 같아졌을 때).
// 다음 상태(next)는 문단 조각이 expected 에서 계산해 싣는다(paragraph-actions.ts — 꼴 검사·같은 내용 거르기도 거기서). 첫 화면 번들에 드는 이 파일은
// 문단 연산을 끌어오지 않는다(D38 — 첫 화면 예산). 여기서는 expected 가 지금 상태인지·고칠 수 있는 쪽인지·바뀐 것이 있는지만 본다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import type { AppAction, AppState } from "./app-store.ts";
import { withCommit } from "./line-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";

/** next = expected 에서 계산한 다음 상태(paragraph-actions.ts 가 만든다). expected = 판정을 요청할 때의 지금 상태(그 사이 바뀌었으면 버린다) */
export type ParagraphAction =
  | { readonly type: "paragraph-commit"; readonly page: PageId; readonly next: DocState; readonly expected: DocState }
  | { readonly type: "paragraph-revert"; readonly page: PageId; readonly next: DocState; readonly expected: DocState };

// ParagraphAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const TYPES = { "paragraph-commit": true, "paragraph-revert": true } as const satisfies Record<ParagraphAction["type"], true>;
export const isParagraphAction = (action: AppAction): action is ParagraphAction => Object.hasOwn(TYPES, action.type);

export function reduceParagraph(state: AppState, action: ParagraphAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  const present = doc.history.present;
  if (commitBlocked(state, doc) || action.expected !== present || action.next === present || lineEditablePage(present, action.page) === null) return state;
  return withCommit(state, doc, action.next);
}
