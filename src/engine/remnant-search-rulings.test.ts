// 5단계 B3 과제 9 고침 1(검토 I1·M1·M2): 조정자 판정 1·2·3 과 오류·앞 적용 말의 길을 지키는 시험.
// 판정 1 = 일부만 읽은 쪽도 unreadPages, 판정 2 = 같은 그림 대상은 쓸기 뒤에도 닿는 goneImages, 판정 3 = 한 쪽의 글·그림 자리가 영역 상한을 나눠 쓴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, type PDFStream } from "@cantoo/pdf-lib";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { addRedaction } from "../core/redactions.ts";
import { reachedGone } from "./remnant-plan.ts";
import { withArea } from "./test-support/redact-docs.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { addImageDraws, AREA_KIM_7731, planOf, remnantSession, withCandidate } from "./test-support/remnant-session.ts";
import { DOC_SOURCE_DEPS } from "./remnant-source-deps.ts";

const IMAGE_AT = [300, 300, 350, 330] as const;
const IMAGE_COVER = [295, 295, 355, 335] as const;

test("판정 1: 글꼴이 없어 건너뛴 찍기가 있는 쪽(incomplete)은 unreadPages 에 들고, 그 쪽의 읽힌 글은 여전히 찾는다", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["x"]]);
  const c = doc.context;
  doc.getPage(1).node.set(PDFName.of("Contents"), c.register(c.stream("BT /F9 20 Tf 100 700 Td (zz) Tj /F1 20 Tf 0 -30 Td (KIM 7731) Tj ET")));
  const t = await remnantSession(doc);
  const k = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const r = planOf(await t.plan(k.state, k.candidates).reply).remnants;
  assert.equal(r.unreadPages, 1);
  assert.deepEqual(r.text.map((h) => [h.page, h.hits]), [["a:1", 1]]);
});

test("판정 2: 같은 그림 대상은 쓸기 뒤에도 닿는 goneImages 만 — 닿는 그림을 그리는 다른 쪽은 자리, 닿지 않는 그림은 대상 밖", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["x"]]);
  addImageDraws(doc, [0, 1], [...IMAGE_AT]);
  const t = await remnantSession(doc);
  const a = withCandidate(t.state, "a:0", [...IMAGE_COVER]);
  const r = planOf(await t.plan(a.state, a.candidates).reply).remnants;
  assert.deepEqual(r.images.map((h) => [h.page, h.hits, h.rects.length]), [["a:1", 1, 1]]);
  // 거르기 자체: 닿음(reach.objects)에 없는 스트림은 대상에서 빠진다(결과 쪽은 닿지 않는 스트림을 그릴 수 없어 쪽 걸음만으로는 드러나지 않는다)
  const kept = {} as PDFStream, gone = {} as PDFStream;
  const report = { redactions: { goneImages: [{ stream: kept }, { stream: gone }] }, reach: { refs: new Set(), objects: new Set([kept]) } };
  assert.deepEqual([...reachedGone(report as never)], [kept]);
});

test("판정 3: 상한 근처 쪽에서 글 자리가 먼저 room 을 쓰고, 그림은 남은 room 0 이라 capped — 합이 상한을 넘지 않는다", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["KIM 7731", "KIM 7731"]]);
  addImageDraws(doc, [0, 1], [...IMAGE_AT]);
  const t = await remnantSession(doc);
  let state = t.state;
  for (let i = 0; i < REDACT_AREAS_PER_PAGE - 2; i++) state = addRedaction(state, "a:1", [10, 10 + i * 3, 12, 12 + i * 3])!.state; // 적용하지 않은 영역 198
  const k = withCandidate(state, "a:0", AREA_KIM_7731);
  const both = addRedaction(k.state, "a:0", [...IMAGE_COVER])!;
  const r = planOf(await t.plan(both.state, { "a:0": [...k.candidates["a:0"]!, both.id] }).reply).remnants;
  const text = r.text.find((h) => h.page === "a:1")!, image = r.images.find((h) => h.page === "a:1")!;
  // 두 줄은 접은 글에서 이어져(줄 사이 없음 — D6 ②) 닿은 곳 하나로 모이고, 사각형은 줄마다 하나(D7)
  assert.deepEqual([text.hits, text.rects.length, text.capped], [1, 2, 0]);
  assert.deepEqual([image.hits, image.rects.length, image.capped], [1, 0, 1]);
  assert.ok(text.rects.length + image.rects.length <= 2);
});

test("M1: 남은 곳 찾기가 던지면 계획은 실패(internal)로 끝나고 다음 요청은 정상 — 빈 보고로 낮추지 않는다(GC17)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"], ["KIM 7731"]]));
  const k = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const real = DOC_SOURCE_DEPS.searchDocSources;
  DOC_SOURCE_DEPS.searchDocSources = () => Promise.reject(new Error("탐침"));
  let r;
  try {
    r = await t.plan(k.state, k.candidates).reply;
  } finally {
    DOC_SOURCE_DEPS.searchDocSources = real;
  }
  assert.equal(r.ok, false);
  assert.equal((r as unknown as { error: { code: string } }).error.code, "internal");
  assert.equal(planOf(await t.plan(k.state, k.candidates).reply).remnants.text.length, 1);
});

test("M2: 앞서 적용한 영역이 뺀 글의 말도 다시 찾는다(scrubs.terms 가 비어도 — 다시 쓰기는 모든 적용을 원본에서 다시 한다)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"], ["KIM 7731"], ["LEE 5522"]]));
  const before = withArea(t.state, "a:0", AREA_KIM_7731); // 앞 적용
  const k = withCandidate(before, "a:2", AREA_KIM_7731); // 3쪽의 LEE 5522(같은 자리·같은 글자 수)
  const r = planOf(await t.plan(k.state, k.candidates).reply).remnants;
  assert.ok(r.termList.includes("kim7731") && r.termList.includes("lee5522"), JSON.stringify(r.terms));
  assert.deepEqual(r.text.map((h) => h.page), ["a:1"]);
});
