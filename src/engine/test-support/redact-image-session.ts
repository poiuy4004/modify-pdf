// 그림 가리기 시험의 저장·확인 창 셈(5단계 B2 과제 6b 의 build-redact-image.test.ts 에서 옮김 — 마스크 시험(build-redact-mask.test.ts)도 같은 것을 쓴다).
import assert from "node:assert/strict";
import type { DocState, PageId } from "../../core/doc-state.ts";
import type { RedactPageReport, RedactPlanResult } from "../../core/redact-report.ts";
import { built } from "./line-session.ts";
import { redactSession, withArea } from "./redact-docs.ts";

const EMPTY = { images: {}, fonts: {} };

/** 세션에서 저장한 결과 바이트·알림 세부 */
export async function saved(bytes: Uint8Array, areas: readonly [PageId, readonly number[]][]) {
  const t = await redactSession(bytes);
  let state: DocState = t.state;
  for (const [page, rect] of areas) state = withArea(state, page, [...rect] as never);
  const out = built(await t.build(state));
  return { t, state, bytes: new Uint8Array(out.bytes), detail: out.detail, reports: out.detail.redactionReports ?? [] };
}

/** 확인 창과 같은 계획(후보 = 적용하지 않은 영역) */
export async function planOf(t: Awaited<ReturnType<typeof redactSession>>, state: DocState, areas: readonly [PageId, readonly number[]][]): Promise<RedactPlanResult> {
  let s = state;
  for (const [page, rect] of areas) s = withArea(s, page, [...rect] as never, false);
  const candidates = Object.fromEntries(areas.map(([page]) => [page, s.redactions[page]!.map((a) => a.id)]));
  const r = await t.ask({ type: "redact-plan", sourceId: "a", state: s, candidates, assets: EMPTY });
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: RedactPlanResult }).result;
}

/** 쪽 보고에서 확인 창·내려받기가 같아야 할 셈 */
export const facts = (p: RedactPageReport) => ({ areas: p.areas.map((a) => a.counts), rewrite: p.rewrite, whole: p.whole });
