// 5단계 B3 과제 9: 가리기 계획 안의 남은 곳 찾기(계획 D1·D15·C2) — 계획 요청(redact-plan)으로 돌린다.
// 쪽 글은 쓸기 뒤 결과 문서에서 찾고(이미 뺀 글자는 찾히지 않는다), 쪽은 rebuilt.kept ↔ state.order 로 짚는다(쪽 조작 뒤에도).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deletePages, insertBlank, movePages } from "../core/page-ops.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { assertCovered, pageJudges, remnantDoc } from "./test-support/remnant-docs.ts";
import { addFileAnnot, addNotes, AREA_KIM_7731, countSourceWalks, planOf, remnantSession, withCandidate } from "./test-support/remnant-session.ts";

const PAGE_BOX = [0, 0, 612, 792] as const;
const KIM_GLYPHS = [0, 1, 2, 3, 4, 5, 6, 7];

test("① 1쪽 'KIM 7731' 을 빼면 남은 곳은 2쪽 하나(사각형 1) — 1쪽은 이미 뺐다(D1), 말 ≥ 3, 말 목록에 kim7731", async () => {
  const doc = await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]);
  const t = await remnantSession(doc);
  const c = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const r = planOf(await t.plan(c.state, c.candidates).reply).remnants;
  assert.deepEqual(r.text.map((h) => [h.page, h.hits, h.rects.length, h.capped]), [["a:1", 1, 1, 0]]);
  assertCovered(r.text[0]!.rects, await pageJudges(doc, 1, KIM_GLYPHS), [...PAGE_BOX]);
  assert.ok(r.terms >= 3, String(r.terms));
  assert.equal(r.terms, r.termList.length);
  assert.ok(r.termList.includes("kim7731"));
  assert.deepEqual([r.unreadPages, r.images.length, r.imageDrawsUnlocated, r.termsDropped, r.unmapped], [0, 0, 0, 0, 0]);
});

test("② 쪽 조작 뒤(3쪽 지움 + 빈 쪽 끼움 + 2쪽을 맨 앞으로): 남은 곳의 쪽은 원래 2쪽의 PageId, 사각형은 그 쪽 글자 위(C2)", async () => {
  const doc = await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]);
  const t = await remnantSession(doc);
  let state = deletePages(t.state, ["a:2"]);
  state = insertBlank(state, "a:0", { width: 612, height: 792 }, "blank-1");
  state = movePages(state, ["a:1"], "a:0");
  assert.deepEqual(state.order, ["a:1", "a:0", "blank-1"]);
  const c = withCandidate(state, "a:0", AREA_KIM_7731);
  const r = planOf(await t.plan(c.state, c.candidates).reply).remnants;
  assert.deepEqual(r.text.map((h) => [h.page, h.hits, h.rects.length]), [["a:1", 1, 1]]);
  assertCovered(r.text[0]!.rects, await pageJudges(doc, 1, KIM_GLYPHS), [...PAGE_BOX]);
});

test("⑦ 출처 걸음은 계획 한 번에 한 번(걸이는 report 에서 0회), 말 목록 = 지금 뺀 말 ∪ 앞서 실은 말, 주석 셈은 토글과 무관", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["x"]]);
  addNotes(doc, 1, ["KIM 7731", "call kim 7731"]);
  addFileAnnot(doc, 1);
  const t = await remnantSession(doc);
  const before = { ...t.state, scrubs: { ...NO_SCRUBS, terms: ["lee5522"] } }; // 앞 적용이 실은 말 — 깃발은 모두 꺼짐
  const c = withCandidate(before, "a:0", AREA_KIM_7731);
  const { value, walks } = await countSourceWalks(async () => planOf(await t.plan(c.state, c.candidates).reply).remnants);
  assert.equal(walks, 1, "출처를 두 번 훑었다(D15)");
  assert.ok(value.termList.includes("kim7731") && value.termList.includes("lee5522"), "말 목록이 두 쪽을 다 품지 않는다");
  assert.equal(value.termList[0], "lee5522", "앞 말을 먼저 남긴다(m12)");
  assert.equal(value.sources.annot.hits, 2, "깃발이 모두 꺼져도 주석 셈이 난다");
  assert.equal(value.scrubsIf.found.bySource.annot, 2, "켜면 지울 셈이 토글과 무관하게 나지 않는다(과제 10)");
  // 첨부: FileAttachment 주석 하나(+ 그 /FS 는 /AF 가 아니다) — 쪽은 kept[i] ↔ order[i] 로 옮긴 PageId(과제 9 판정 5)
  assert.deepEqual([value.attachments, value.attachLimited, value.scrubPages.attachments], [1, false, ["a:1"]]);
});
