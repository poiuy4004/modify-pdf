// 5단계 B3 과제 13(D25 ⑥·GC16-①, 위험 14) · 최종 고침 판정 1: 켜진 지우기가 없는 문서는 모든 쪽의 판·길·미리보기 바이트·추출 바이트가 지금과 같다
// (말만 실려 있어도). 적용한 문서에서 영역 없는 쪽만 뽑은(subsetState) 파일에도 지우기가 따라가 걸린 주석 글이 없다. 효력 = anyScrub 이라 적용 영역이 없는
// 상태에 손으로 켠 깃발도 효력이 있다(앱은 [적용] 커밋만 켠다). preview-scrub.test.ts 가 120줄을 넘지 않게 따로 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey } from "../core/content-key.ts";
import { subsetState } from "../core/page-ops.ts";
import { mergeScrubs, NO_SCRUBS } from "../core/scrubs.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { NOTE, noteDoc, scrubFlow } from "./test-support/scrub-flow.ts";

test("16-①: 켜진 것이 없는 상태(말만 실림) — 모든 쪽의 판·길·미리보기 바이트가 지금과 같다. 손으로 켜면 건드리는 쪽의 판이 바뀐다(판정 1)", async () => {
  const flow = await scrubFlow(await noteDoc());
  const plain = flow.state;
  const quiet = { ...plain, scrubs: { ...NO_SCRUBS, terms: ["kim"] } };
  for (const page of plain.order) {
    assert.equal(contentKey(quiet, page), contentKey(plain, page), page);
    const [a, b] = [await flow.preview(plain, page), await flow.preview(quiet, page)];
    assert.deepEqual([a.walks, b.walks], [0, 0], page);
    assert.deepEqual(b.bytes, a.bytes, page);
  }
  const on = { ...plain, scrubs: mergeScrubs(NO_SCRUBS, { docInfo: true, altText: true, found: true, attachments: true }, ["kim"], { found: ["a:1"], attachments: [] }, plain.order) };
  assert.notEqual(contentKey(on, "a:1"), contentKey(plain, "a:1"));
  assert.equal((await flow.preview(on, "a:1")).walks, 1);
});

test("추출(위험 14): 적용한 문서에서 영역 없는 2쪽만 뽑은 파일에도 걸린 주석 글이 없다. 켜진 지우기가 없는 문서에서 뽑은 파일은 지금과 바이트가 같다", async () => {
  const flow = await scrubFlow(await noteDoc());
  const { state } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { found: true });
  const picked = await flow.build(subsetState(state, ["a:1"]));
  assert.deepEqual([...(await appearsAnywhereMany(picked.saved, plantedForms(NOTE)))], []);
  const plain = flow.state;
  const quiet = { ...plain, scrubs: { ...NO_SCRUBS, terms: ["kim"] } };
  const [a, b] = [await flow.build(subsetState(plain, ["a:1"])), await flow.build(subsetState(quiet, ["a:1"]))];
  assert.deepEqual(b.saved, a.saved);
  assert.notDeepEqual([...(await appearsAnywhereMany(b.saved, plantedForms(NOTE)))], [], "켜진 것이 없으니 주석은 그대로다 — 대조군");
});
