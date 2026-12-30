// 5단계 B3 과제 13(D15 개정 3 N7 — 먼저 모으고 나중에 지움): 두 깃발의 대상인 곳은 깃발마다 그 몫으로 센다. /Contents 가 걸린 FileAttachment 주석은
// found.annotsRemoved 와 attachments 둘 다에 들고, found 걸음이 그 주석을 먼저 빼도 첨부 셈이 줄지 않는다. 첨부 셈은 파일 명세 하나를 하나로(판정 1).
// scrub-equal.test.ts 가 120줄을 넘지 않게 따로 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ScrubFlag } from "../core/remnant-report.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { ATTACH, attachDoc, type AttachAt } from "./test-support/scrub-docs-attach.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const NOTE = "KIM-7731-note";

/** 주석 하나(/Contents NOTE, /FS + /AF)의 문서를 chosen 으로 적용·저장 */
async function save(af: AttachAt["annotAF"], chosen: Partial<Record<ScrubFlag, boolean>>) {
  const flow = await scrubFlow(await attachDoc({ annot: true, annotAF: af, annotContents: NOTE }, ["KIM 7731"]));
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], chosen);
  return { remnants, out: await flow.build(state) };
}

test("겹침: found·attachments 를 함께 켜도 found.annotsRemoved 1·attachments 2(주석 /FS + 다른 /AF) — 확인 창 = 저장, 주석·첨부 내용이 바이트에 없다", async () => {
  const { remnants, out } = await save("other", { found: true, attachments: true });
  assert.deepEqual([remnants.scrubsIf.found.annotsRemoved, remnants.scrubsIf.attachments.attachments], [1, 2]);
  assert.deepEqual(out.detail.scrubs?.found, remnants.scrubsIf.found);
  assert.deepEqual(out.detail.scrubs?.attachments, remnants.scrubsIf.attachments);
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [...plantedForms(NOTE), ATTACH.annot, ATTACH.annotAF]))], []);
});

test("겹침: 같은 문서에서 attachments 만 켠 저장도 2, found 만 켜면 주석은 빠지되 detail 에 첨부 셈이 없다", async () => {
  const only = await save("other", { attachments: true });
  assert.deepEqual([only.remnants.scrubsIf.attachments.attachments, only.out.detail.scrubs?.attachments?.attachments], [2, 2]);
  assert.equal(only.out.detail.scrubs?.found, undefined);
  const found = await save("other", { found: true });
  assert.deepEqual([found.out.detail.scrubs?.found?.annotsRemoved, found.out.detail.scrubs?.attachments], [1, undefined]);
});

test("판정 1: 주석의 /AF 가 그 주석의 /FS 와 같은 파일 명세면 첨부 1 — 확인 창 = 저장", async () => {
  const { remnants, out } = await save("same", { found: true, attachments: true });
  assert.equal(remnants.scrubsIf.attachments.attachments, 1);
  assert.deepEqual(out.detail.scrubs?.attachments, remnants.scrubsIf.attachments);
});
