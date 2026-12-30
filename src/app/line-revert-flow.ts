// 편집을 빼는 길의 되돌리기 연쇄(4단계 B 과제 8 — 계획 D24, A 최종 검토 N3). 한 쪽의 편집은 함께 계산하면 모두 받아진다(core/line-edits.ts 머리
// 주석의 불변식). 한 줄의 편집을 빼면 남는 편집의 계산이 달라져 어떤 편집이 받아지지 않게 되거나 갈래가 바뀔 수 있다 — 그대로 두면 저장의
// 검사 6 이 막는다. 그래서 남는 편집으로 줄 정보를 한 번 물어:
//  - 받아지지 않게 된 편집(줄 정보의 verdict 가 null, 또는 지문이 다른 줄)은 함께 빼고,
//  - 갈래가 달라진 편집은 값의 verdict 를 새 판정으로 고쳐(검사 6 이 서게),
//  - line-set 한 칸으로 넣는다. 함께 뺀 편집이 있으면 "함께 되돌린 줄 n개"를 알린다.
// 편집을 빼는 길은 모두 이것을 쓴다(수정 1 I1 — 조정자 판정: D24 의 문구가 좁았다): [원래대로](revertLine), 끝내기·줄 층 서식 바꾸기가
// 엔진의 unchanged(글이 원본과 같고 서식이 없음 — 원본대로 다시 친 줄·서식을 지운 줄)를 받았을 때(line-flow.ts finishLine). 과제 9 의
// 바꾸기가 편집을 빼는 쪽도 같은 규칙을 따른다.
// 엔진이 실패하면 A 처럼 그 줄만 뺀다(사용자 동작은 막지 않는다 — 깨진 남는 편집은 저장 때 검사 6 이 알린다). 기다리는 사이 상태가
// 바뀌었으면 넣지 않는다(먼저 받은 편집이 이긴다). 그 사이 문서가 바뀌었으면(흐름 판 — reset) 알리지도 않는다(수정 1 Minor 4).
// 거르기(recheck)는 찾아 바꾸기(replace-flow.ts — 과제 9)도 쓰므로 line-recheck.ts 에 있다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { lineEditablePage, lineEditsOn, toLineInput } from "../core/line-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { imageInputsOf } from "./image-edit-inputs.ts";
import { askLineInfo } from "./line-info-request.ts";
import { paragraphInputsOf } from "./paragraph-inputs.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import type { FlowCtx } from "./line-flow.ts";
import { recheck } from "./line-recheck.ts";
import { LINE_TEXT, revertedWith } from "./line-text.ts";

/** 한 줄 빼기의 결과: applied = 이력 한 칸이 들어갔다, dropped = 함께 뺀 편집 수, current = 기다리는 사이 문서(흐름 판)가 그대로다 */
export interface DropResult { readonly applied: boolean; readonly dropped: number; readonly current: boolean }

const GONE: DropResult = Object.freeze({ applied: false, dropped: 0, current: false });

/**
 * expected 상태에서 그 줄의 편집을 빼고 남는 편집을 다시 묶어 한 칸으로 넣는다(알림은 부르는 쪽이 — 길마다 다르다). 그 줄에 편집이
 * 있어야 한다
 */
export async function dropAndRebundle(ctx: FlowCtx, page: PageId, line: number, expected: DocState): Promise<DropResult> {
  const gen = ctx.generation();
  const rest = lineEditsOn(expected, page).filter((e) => e.line !== line);
  const p = lineEditablePage(expected, page);
  const only = (): DropResult => ({ applied: ctx.revertOne(page, line, expected), dropped: 0, current: gen === ctx.generation() });
  if (rest.length === 0 || p === null) return only();
  let info: LinePageInfo;
  try {
    // 5단계 A D12′: 그 쪽 그림 편집과 겹치는 편집도 다시 묶을 때 빠진다. 5단계 B1 D25′: 적용 영역을 실어 받는 줄 정보에 가린 글이 없게(판정·지문만 쓴다).
    // 5단계 D(D31): 문단 편집과 함께 계산한다(저장과 같게)
    const extras = { images: imageInputsOf(expected, page), redactions: redactInputsOf(expected, page), paragraphs: paragraphInputsOf(expected, page) };
    info = await askLineInfo(ctx.engine, p, rest.map(toLineInput), undefined, extras);
  } catch {
    return ctx.disposed() ? GONE : only();
  }
  if (ctx.disposed()) return GONE;
  const { kept, dropped } = recheck(rest, info);
  return { applied: ctx.setMany([{ page, edits: kept }], expected), dropped, current: gen === ctx.generation() };
}

/** [원래대로](LineFlow.revert): 편집이 없는 줄이면 아무것도 하지 않는다. 넣지 못했으면 stale 을, 아니면 되돌림(함께 뺀 수)을 알린다 */
export async function revertLine(ctx: FlowCtx, page: PageId, line: number): Promise<void> {
  const expected = ctx.present();
  if (ctx.disposed() || expected === undefined || !lineEditsOn(expected, page).some((e) => e.line === line)) return;
  const r = await dropAndRebundle(ctx, page, line, expected);
  if (!r.current) return;
  ctx.notify(!r.applied ? LINE_TEXT.stale : r.dropped > 0 ? revertedWith(r.dropped) : LINE_TEXT.reverted);
}
