// 줄 층의 서식 바꾸기(4단계 B 과제 8 — 계획 D21, 스펙 5.4): 그 줄의 지금 글 + 새 서식으로 판정 → 받아지면 이력 한 칸(line-commit),
// 서식을 없애 원본과 같아지면(엔진의 unchanged — D3) 편집을 없앤다(line-revert). 판정·넣기는 끝내기와 같은 길(FlowCtx.finish)이라
// 늦은 답은 expected 로 버린다(STALE — A 의 규칙). 서식 값은 화면이 그 줄의 기존 서식과 합친 정규형을 넘긴다(합치기는 과제 10 의
// line-format-view.ts) — 여기서는 받은 값을 그대로 쓴다.
import type { PageId } from "../core/doc-state.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import type { LineFormat } from "../core/line-format.ts";
import type { LineInfo, LineJudgement } from "../core/line-info.ts";
import { cleanLineText } from "../core/text-input.ts";
import type { FlowCtx } from "./line-flow.ts";

export async function applyFormat(ctx: FlowCtx, page: PageId, line: LineInfo, format: LineFormat | undefined, signal?: AbortSignal): Promise<LineJudgement> {
  const state = ctx.present();
  const edited = state === undefined ? undefined : lineEditsOn(state, page).find((e) => e.line === line.line);
  if (edited !== undefined) {
    // 글을 모두 지운 줄에는 서식을 둘 수 없다(D1) — 서식을 빼고 판정하면 "같은 편집"이라 ok 로 읽히므로 엔진에 묻기 전에 거절한다(수정 1 Minor 2)
    if (edited.text === "" && format !== undefined) return { ok: false, reason: "format-empty" };
    return ctx.finish(page, line, edited.text, signal, format, edited.font); // 새 글자를 넣은 편집의 글꼴 선택을 잃지 않게(4단계 C 과제 10)
  }
  if (line.block !== null) return { ok: false, reason: "blocked", block: line.block };
  // 편집이 없는 줄은 원본 글(줄 정보의 글)로. 편집 글은 걸러진 글이어야 하므로(isLineEdit), 탭·줄바꿈이 든 원본 줄은 서식만 바꿀 수 없다
  // (그 글자가 공백이 된다 — 바꾸기의 tab-break 와 같은 까닭). 1,000자를 넘는 원본 줄은 too-long
  const clean = cleanLineText(line.text);
  if (clean.clipped) return { ok: false, reason: "too-long" };
  if (clean.text !== line.text) return { ok: false, reason: "tab-break" };
  return ctx.finish(page, line, line.text, signal, format);
}
