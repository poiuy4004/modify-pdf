// 엔진 시험 전용(5단계 B3 과제 14): 찾기 창 요청(redact-find)을 remnantSession 세션으로 보내는 도우미. 제품 코드가 import 하지 않는다.
// remnant-docs.ts·remnant-session.ts 가 120줄에 가까워 따로 둔다.
import assert from "node:assert/strict";
import type { Box } from "../../core/coords.ts";
import type { DocState } from "../../core/doc-state.ts";
import type { EngineResponse } from "../protocol.ts";
import type { RedactFindProgress, RedactFindResult } from "../protocol-remnant.ts";
import { yieldOnce } from "../yield-once.ts";
import type { remnantSession } from "./remnant-session.ts";
import { lineDoc, simpleFont, widthsOf } from "./line-docs.ts";

export type Rig = Awaited<ReturnType<typeof remnantSession>>;
export const PAGE_BOX: Box = [0, 0, 612, 792];
export const find = (t: Rig, state: DocState, query: unknown) => t.send({ type: "redact-find", sourceId: "a", state, query, assets: { images: {}, fonts: {} } });

export function resultOf(r: EngineResponse): RedactFindResult {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: RedactFindResult }).result;
}
export const errorOf = (r: EngineResponse) => (assert.equal(r.ok, false), (r as unknown as { error: { code: string; message: string } }).error);

/** 찾기가 끝날 때까지(또는 phase 가 stopAt 에 닿을 때까지) 진행을 묻는다 — 양보마다 한 번 */
export async function pollFind(t: Rig, job: { id: number; reply: Promise<EngineResponse> }, stopAt?: RedactFindProgress["phase"]) {
  const seen: RedactFindProgress[] = [];
  let done = false;
  void job.reply.then(() => (done = true));
  while (!done) {
    const p = (await t.ask({ type: "redact-find-progress", job: job.id })) as unknown as { result: RedactFindProgress };
    if (!done) seen.push(p.result);
    if (stopAt !== undefined && p.result.phase === stopAt) break;
    await yieldOnce();
  }
  return seen;
}

/** 쪽마다 내용 스트림을 그대로 쓴 612×792 문서(글꼴 F1 = remnantDoc 과 같은 /Widths 글꼴 — 폭 500) */
export const latinDoc = (contents: readonly string[]) => lineDoc(contents, (c) => ({ F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true }) }));
