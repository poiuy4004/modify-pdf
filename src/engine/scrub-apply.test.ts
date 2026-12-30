// 5단계 B3 과제 10: 지우기 묶음(계획 D15 N7) — 깃발마다 대상을 지우기 전에 다 모으고, 확인 창의 셈(scrubCountsOf)과 저장이 처리하며 센 셈(done)이
// 같다. 처리 차례는 목적지 이름 → 문서 정보 → 대체 글 → 찾은 것 → 첨부. 걸이는 지울 것이 없으면 두 번째 쓸기를 하지 않는다(reach null).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import { SCRUB_FLAGS } from "../core/remnant-report.ts";
import { NO_SCRUBS, type Scrubs } from "../core/scrubs.ts";
import { scrubAfterSweep } from "./build-scrub-hook.ts";
import { applyScrubs, scrubCountsOf } from "./scrub-apply.ts";
import { altDoc, metaDoc, scanFor, SCRUB_TERMS } from "./test-support/scrub-docs.ts";

const scrubs = (s: Partial<Scrubs>): Scrubs => ({ ...NO_SCRUBS, terms: SCRUB_TERMS, ...s });

test("docInfo: 확인 창 셈 = 저장 셈 — /Info 열쇠 6(네 열쇠 + 걸린 Comments + 배열 안이 걸린 Custom), XMP 스트림 2(카탈로그 + 나눠 쓰는 그림 것 하나)", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await metaDoc());
  const want = scrubCountsOf(pdf, scan, "docInfo");
  assert.deepEqual([want.bySource.info, want.bySource.xmp], [6, 2]);
  const out = applyScrubs(ctx, scrubs({ docInfo: true }), scan, kept);
  assert.deepEqual(out.done.docInfo, want);
  assert.equal(out.pdfaStripped, false);
});

test("docInfo: PDF/A 를 밝힌 카탈로그 XMP 면 pdfaStripped(빼기 전에 판정 — N6)", async () => {
  const { kept, scan, ctx } = await scanFor(await metaDoc(true));
  assert.equal(applyScrubs(ctx, scrubs({ docInfo: true }), scan, kept).pdfaStripped, true);
});

test("altText: 확인 창 셈 = 저장 셈 — 구조 1, 표시된 내용 3(인라인 BDC·DP·이름 사전), 폼 안의 걸린 글은 곳이 아니라 altKept 1", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await altDoc(true), [...SCRUB_TERMS, "other-5150"]);
  const want = scrubCountsOf(pdf, scan, "altText");
  assert.deepEqual([want.bySource.alt, want.bySource.marked, scan.altKept], [1, 3, 1]);
  assert.deepEqual(applyScrubs(ctx, scrubs({ altText: true }), scan, kept).done.altText, want);
});

test("셈은 토글과 무관하고(넷 다 늘 난다), 처리 차례는 목적지 이름 → 문서 정보 → 대체 글 → 찾은 것 → 첨부", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await altDoc());
  const counts = SCRUB_FLAGS.map((f) => scrubCountsOf(pdf, scan, f));
  assert.equal(counts.length, 4);
  const trace: string[] = [];
  applyScrubs(ctx, scrubs({ docInfo: true, altText: true, found: true, attachments: true }), scan, kept, { trace });
  assert.deepEqual(trace, ["dests", "docInfo", "altText", "found", "attachments"]);
  const fresh = await scanFor(await altDoc()); // 지운 문서를 옛 훑기로 다시 지우지 않는다(대상은 지우기 전 문서에서 모은다)
  const none: string[] = [];
  applyScrubs(fresh.ctx, scrubs({ altText: true }), fresh.scan, fresh.kept, { trace: none });
  assert.deepEqual(none, ["altText"], "꺼진 깃발의 걸음이 돌았다");
});

test("걸이: 지울 것이 없으면 두 번째 쓸기를 하지 않고 reach null, 지웠으면 쓸기의 닿음", async () => {
  const state = (s: Partial<Scrubs>) => ({ ...createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 }), scrubs: scrubs({ ...s, scope: "subset" }) });
  const empty = await scanFor(await metaDoc());
  const nothing = await scrubAfterSweep(empty.ctx, state({ altText: true }));
  assert.deepEqual([nothing?.reach, nothing?.counts.altText?.bySource.alt], [null, 0]);
  const some = await scanFor(await metaDoc(true));
  const done = await scrubAfterSweep(some.ctx, state({ docInfo: true }));
  assert.notEqual(done?.reach, null);
  assert.deepEqual([done?.counts.docInfo?.bySource.info, done?.pdfaStripped], [6, true]);
});
