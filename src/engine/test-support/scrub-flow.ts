// 엔진 시험 전용(5단계 B3 과제 13): 지우기의 실제 흐름 — 앱과 같다. 계획 요청(redact-plan) → 확인 창의 선택(chosen) → [적용]의 합치기
// (리듀서 reduceCommit 과 같은 markApplied + withScrubPick — 말 목록·건드리는 쪽은 계획 결과에서) → 그 상태로 build·미리보기.
// remnant-docs.ts 가 120줄을 넘지 않게 따로 둔다(GC6 의 "새 도우미는 remnant-docs.ts" 에서 벗어남 — 보고에 적음). 제품 코드가 import 하지 않는다.
import assert from "node:assert/strict";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../../core/coords.ts";
import type { DocState, PageId } from "../../core/doc-state.ts";
import { screenPreviewState } from "../../core/preview-state.ts";
import { addRedaction, markApplied } from "../../core/redactions.ts";
import type { RemnantReport } from "../../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, type ScrubChoice } from "../../core/scrubs.ts";
import { withScrubPick } from "../../app/redact-scrub-commit.ts";
import { built, type BuiltOut } from "./line-session.ts";
import { remnantDoc } from "./remnant-docs.ts";
import { addNotes, countSourceWalks, planOf, remnantSession } from "./remnant-session.ts";

const EMPTY = { images: {}, fonts: {} };

/** 미리보기 시험의 걸린 주석 글(말 "kim" 이 걸린다) */
export const NOTE = "KIM-7731-note";

/** 1쪽 "KIM 7731"(적용 영역을 둘 쪽), 2쪽 글 주석 NOTE(영역 없음), 3쪽 주석 없음 */
export async function noteDoc(): Promise<PDFDocument> {
  const doc = await remnantDoc([["KIM 7731"], ["plain"], ["plain"]]);
  addNotes(doc, 1, [NOTE]);
  return doc;
}

/** 문서를 연 세션과 실제 흐름의 걸음들 */
export async function scrubFlow(doc: PDFDocument) {
  const t = await remnantSession(doc);
  const build = async (st: DocState): Promise<BuiltOut & { saved: Uint8Array }> => {
    const out = built(await t.ask({ type: "build", sourceId: "a", state: st, assets: EMPTY }));
    return { ...out, saved: new Uint8Array(out.bytes) };
  };
  /** 영역들을 후보로 계획하고, 막힌 영역이 없음을 본 뒤 고른 깃발로 [적용]한 상태와 계획의 보고 */
  const apply = async (state: DocState, areas: readonly (readonly [PageId, Box])[], chosen: Partial<ScrubChoice>): Promise<{ state: DocState; remnants: RemnantReport }> => {
    let st = state;
    const candidates: Record<PageId, number[]> = {};
    for (const [page, rect] of areas) {
      const added = addRedaction(st, page, rect);
      assert.ok(added !== null, "영역을 더하지 못했다");
      st = added.state;
      candidates[page] = [...(candidates[page] ?? []), added.id];
    }
    const plan = planOf(await t.plan(st, candidates).reply);
    for (const p of plan.pages) assert.ok(p.pageBlocked === null && p.areas.every((a) => a.blocked === null), `막힌 영역: ${JSON.stringify(p)}`);
    return { state: withScrubPick(markApplied(st, candidates), { ...NO_SCRUB_CHOICE, ...chosen }, plan.remnants), remnants: plan.remnants };
  };
  /** 화면과 같은 미리보기 상태(screenPreviewState)의 미리보기 바이트와 출처 걸음 수(1 이면 걸이가 돌았다 — subset 길) */
  const preview = async (st: DocState, page: PageId): Promise<{ bytes: Uint8Array; walks: number }> => {
    const { value, walks } = await countSourceWalks(() => t.ask({ type: "preview", sourceId: "a", state: screenPreviewState(st, page), assets: EMPTY }));
    assert.equal(value.ok, true, JSON.stringify(value));
    return { bytes: new Uint8Array((value as unknown as { result: { bytes: ArrayBuffer } }).result.bytes), walks };
  };
  return { ...t, build, apply, preview };
}
