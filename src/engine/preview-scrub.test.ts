// 5단계 B3 과제 13(D25 — N2·N3, 개정 3 위험 12): 미리보기에도 지우기를 반영한다 — 건드리는 쪽만 subset 길(걸이가 돈다), 그 밖의 쪽은 판·길·바이트가
// 켜기 전과 같다. 적용 뒤 끼운 쪽은 known 밖이라 건드리는 쪽으로 다룬다. 흐름은 앱과 같다(scrub-flow.ts — 계획 → [적용] → 미리보기·저장).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { contentKey } from "../core/content-key.ts";
import type { PageId } from "../core/doc-state.ts";
import { insertSource } from "../core/page-ops.ts";
import { redactedView } from "../core/view-pages.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms, remnantDoc } from "./test-support/remnant-docs.ts";
import { addNotes, AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { NOTE, noteDoc, scrubFlow } from "./test-support/scrub-flow.ts";

/** 결과 문서 i 쪽에 /Annots 가 있는가 */
const hasAnnots = async (bytes: Uint8Array, i: number): Promise<boolean> => (await reopen(bytes)).getPage(i).node.has(PDFName.of("Annots"));
/** 다섯 구간 판이고 다섯째가 "s…" 인가 */
const fifth = (key: string): boolean => key.split("_").length === 5 && key.split("_")[4]!.startsWith("s");

/** 같은 문서에서 found 를 켜지 않은 적용과 켠 적용 */
async function applied() {
  const flow = await scrubFlow(await noteDoc());
  const off = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], {});
  const on = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { found: true });
  assert.deepEqual(on.state.scrubs.pages, ["a:1"], "건드리는 쪽은 주석이 든 2쪽");
  return { flow, off: off.state, on: on.state };
}

test("영역 없는 쪽의 주석: found 를 켠 2쪽 미리보기는 subset 길(걸이 한 번)이고 주석이 없다 — 저장의 그 쪽과 같다", async () => {
  const { flow, on } = await applied();
  const p = await flow.preview(on, "a:1");
  assert.equal(p.walks, 1, "걸이가 돌지 않았다(copy 길)");
  assert.deepEqual([await hasAnnots(p.bytes, 0), await hasAnnots((await flow.build(on)).saved, 1)], [false, false]);
  assert.deepEqual([...(await appearsAnywhereMany(p.bytes, plantedForms(NOTE)))], []);
});

test("열쇠: 2쪽 판은 다섯째 꼴이고 가린 쪽(redactedView), 켜기 전 판과 다르다. 3쪽은 판·길·바이트가 켜기 전과 같다", async () => {
  const { flow, off, on } = await applied();
  const key = contentKey(on, "a:1");
  assert.ok(fifth(key), key);
  assert.equal(redactedView({ content: key }), true);
  assert.notEqual(key, contentKey(off, "a:1"));
  assert.equal(contentKey(on, "a:2"), contentKey(off, "a:2"));
  const [before, after] = [await flow.preview(off, "a:2"), await flow.preview(on, "a:2")];
  assert.deepEqual([before.walks, after.walks], [0, 0]);
  assert.deepEqual(after.bytes, before.bytes);
});

test("적용 뒤 끼운 쪽(위험 12): known 밖이라 판이 다섯째 꼴, 미리보기는 subset 길이고 끼운 쪽의 걸린 주석이 없다 — 저장의 그 쪽과 같다", async () => {
  const { flow, on } = await applied();
  const other = await remnantDoc([["plain"]]);
  addNotes(other, 0, [NOTE]);
  const bytes = await other.save({ useObjectStreams: false });
  assert.equal((await flow.ask({ type: "add-source", sourceId: "b", bytes: bytes.slice().buffer })).ok, true);
  const state = insertSource(on, { id: "b", name: "b.pdf", byteLength: bytes.length, pageCount: 1 }, 3);
  const page: PageId = "b:0";
  assert.ok(fifth(contentKey(state, page)), contentKey(state, page));
  const p = await flow.preview(state, page);
  assert.equal(p.walks, 1);
  assert.deepEqual([await hasAnnots(p.bytes, 0), await hasAnnots((await flow.build(state)).saved, 3)], [false, false]);
  assert.deepEqual([...(await appearsAnywhereMany(p.bytes, plantedForms(NOTE)))], []);
});
