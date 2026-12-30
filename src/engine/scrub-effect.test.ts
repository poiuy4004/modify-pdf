// 5단계 B3 최종 고침(엔진 C1·I1, 앱 I-1 — 판정 1·2): 지우기의 효력은 anyScrub(state.scrubs) 하나다. 효력이 있으면 저장은 "원본 그대로"가 아니다.
//  - 원본 둘 문서에서 바탕 원본의 쪽만 뽑은(추출·나누기 조각) 상태는 isPristine 이지만 지우기가 돌아야 한다(C1).
//  - 적용 영역이 있던 쪽을 지운 뒤에도 켜 둔 지우기는 저장에 반영된다(I1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFString, type PDFDocument } from "@cantoo/pdf-lib";
import { isPristine } from "../core/doc-state.ts";
import { deletePages, insertSource, subsetState } from "../core/page-ops.ts";
import { scrubsInEffect } from "../core/scrubs.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { plantedForms, remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const PLANT = "KIM-7731";

/** /Info /Author 에 PLANT 를 심는다 */
function withAuthor(doc: PDFDocument): PDFDocument {
  const c = doc.context;
  c.trailerInfo.Info = c.register(c.obj({ Author: PDFString.of(PLANT) }));
  return doc;
}

const leaks = async (bytes: Uint8Array): Promise<number[]> => [...(await appearsAnywhereMany(bytes, plantedForms(PLANT)))];

/** a.pdf(1쪽 "plain", /Author PLANT) 뒤에 b.pdf(1쪽 "KIM 7731")를 끼우고 b 의 쪽에서 영역을 적용해 넷 다 켠 상태 */
async function twoSources() {
  const flow = await scrubFlow(withAuthor(await remnantDoc([["plain"]])));
  const other = await (await remnantDoc([["KIM 7731"]])).save({ useObjectStreams: false });
  assert.equal((await flow.ask({ type: "add-source", sourceId: "b", bytes: other.slice().buffer })).ok, true);
  const joined = insertSource(flow.state, { id: "b", name: "b.pdf", byteLength: other.length, pageCount: 1 }, 1);
  const { state } = await flow.apply(joined, [["b:0", AREA_KIM_7731]], { docInfo: true, altText: true, found: true, attachments: true });
  return { flow, state };
}

test("C1: 원본 둘 문서에서 바탕 쪽만 뽑은 저장(추출·나누기 조각)은 원본 그대로가 아니고 심은 글이 없다", async () => {
  const { flow, state } = await twoSources();
  const whole = await flow.build(state);
  assert.equal(whole.identity, false);
  assert.deepEqual(await leaks(whole.saved), [], "대조군 — 전체 저장");
  const picked = subsetState(state, ["a:0"]);
  assert.deepEqual([isPristine(picked), scrubsInEffect(picked)], [true, true], "C1 의 조건 — 원본 그대로이면서 효력이 있다");
  const out = await flow.build(picked);
  assert.equal(out.identity, false);
  assert.deepEqual(await leaks(out.saved), []);
});

test("I1: 적용 영역이 있던 쪽을 지운 뒤 저장해도 켜 둔 지우기가 돈다(문서 정보에 심은 글이 없다)", async () => {
  const flow = await scrubFlow(withAuthor(await remnantDoc([["plain"], ["KIM 7731"], ["plain"]])));
  const { state } = await flow.apply(flow.state, [["a:1", AREA_KIM_7731]], { docInfo: true, found: true, attachments: true });
  const gone = deletePages(state, ["a:1"]);
  assert.equal(scrubsInEffect(gone), true);
  const out = await flow.build(gone);
  assert.equal(out.identity, false);
  assert.ok(out.detail.scrubs !== undefined, "지우기 셈이 저장 보고에 있다");
  assert.deepEqual(await leaks(out.saved), []);
});
