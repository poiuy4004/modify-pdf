// 5단계 B3 과제 10 고침 1: 대체 글 지우기의 까다로운 꼴(검토 C1·I2·I3·M1·M2) — 이름 속성 사전은 원본에서 그 열쇠를 지운다(D17 개정).
// 셈(확인 창 scrubsIf)과 저장 바이트가 같은 결과를 말해야 한다: 지운다고 센 글은 파일 어디에도 없고, 남는 것은 altKept·unreadable 로 보인다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { lexBadDoc, ocDoc, sharedResDoc } from "./test-support/scrub-docs-alt.ts";
import { PLANT, scanFor, SCRUB_AREA, SCRUB_TERMS } from "./test-support/scrub-docs.ts";

async function savedAlt(bytes: Uint8Array): Promise<Uint8Array> {
  const t = await redactSession(bytes);
  const state = { ...withArea(t.state, "a:0", SCRUB_AREA), scrubs: { ...NO_SCRUBS, altText: true, terms: SCRUB_TERMS } };
  return new Uint8Array(built(await t.build(state)).bytes);
}

for (const formUses of [false, true]) {
  test(`폼이 쪽 자원 사전을 함께 가리켜도(폼 안 쓰임 ${formUses ? "있음" : "없음"}) 셈 1·altKept 0 이고 저장 바이트에 심은 글이 없다(C1·M2)`, async () => {
    const bytes = await sharedResDoc(formUses);
    const { pdf, scan } = await scanFor(bytes);
    assert.deepEqual([scrubCountsOf(pdf, scan, "altText").bySource.marked, scan.altKept], [1, 0]);
    assert.deepEqual([...(await appearsAnywhereMany(await savedAlt(bytes), plantedForms(PLANT)))], []);
  });
}

test("/OC 이름 속성(숨긴 층 OCG 의 /ActualText): 열쇠만 빠지고 쪽이 가리키는 것은 /OCGs 에 등록된 그 OCG 그대로(I2)", async () => {
  const out = await savedAlt(await ocDoc());
  const doc = await reopen(out);
  const ocgs = doc.catalog.lookup(PDFName.of("OCProperties"), PDFDict).lookup(PDFName.of("OCGs"), PDFArray);
  const used = doc.getPage(0).node.Resources()!.lookup(PDFName.of("Properties"), PDFDict).get(PDFName.of("L0"));
  assert.equal(String(used), String(ocgs.get(0)), "쪽의 /OC 이름이 등록된 OCG 를 가리키지 않는다");
  const ocg = doc.context.lookup(used, PDFDict);
  assert.deepEqual([ocg.has(PDFName.of("ActualText")), ocg.has(PDFName.of("Name"))], [false, true]);
  assert.equal(await appearsAnywhere(out, PLANT), false);
});

test("렉서가 읽지 못하는 인라인 사전(/Foo 1 0 R): 곳 대신 읽지 못함으로 세고, 저장은 막지 않고 그 사전을 남긴다(I3·M1)", async () => {
  const bytes = await lexBadDoc();
  const { pdf, scan } = await scanFor(bytes);
  assert.deepEqual([scan.scans.marked.places.length, scan.scans.marked.unreadable], [0, 1]);
  assert.equal(scrubCountsOf(pdf, scan, "altText").bySource.marked, 0);
  assert.equal(await appearsAnywhere(await savedAlt(bytes), PLANT), true, "읽지 못한 사전은 셈대로 남는다");
});
