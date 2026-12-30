// 5단계 B3 과제 13(D15·N1 Ruling·조정자 판정 3): 확인 창 셈 = 저장 셈 — 실제 흐름. 계획(redact-plan) → 확인 창의 선택 → [적용]의 합치기
// (markApplied + withScrubPick — 리듀서와 같다) → 그 상태로 build → detail.scrubs. 켠 깃발마다 scrubsIf[flag] 와 detail.scrubs[flag] 가 같고,
// 끈 깃발은 detail.scrubs 에 없다. 비움의 근거는 저장 바이트 검사(appearsAnywhereMany — D27).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Box } from "../core/coords.ts";
import { deletePages } from "../core/page-ops.ts";
import { REMNANT_DOC_SOURCES, SCRUB_FLAGS, type RemnantDocSource, type RemnantReport, type ScrubFlag } from "../core/remnant-report.ts";
import { countAttachments } from "./remnant-attach.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantDoc, plantedForms } from "./test-support/remnant-docs.ts";
import { attachedText } from "./test-support/remnant-plant-meta.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";
import type { BuiltOut } from "./test-support/line-session.ts";

/** 1쪽 둘째 줄 "LEE 5522"(y 670 — 세로 판정 [665, 690])만 덮는 영역 */
const AREA_LEE_5522: Box = [101, 661, 179, 693];
/** 출처마다 다른 심은 글(말 "kim" 이 걸린다). 문서 정보만 둘째 줄의 말("lee")로 */
const planted = (s: RemnantDocSource): string => (s === "info" ? "LEE-5522-info" : `KIM-7731-${s}`);

/** 모든 출처에 심고 첨부·JS 도 둔 두 쪽 문서(칸 위젯의 /Contents 에도 칸 글이 든다 — field 의 곳, 과제 13 판정 7) */
const allSourcesDoc = () => plantDoc(Object.fromEntries(REMNANT_DOC_SOURCES.map((s) => [s, planted(s)])), "pdfdoc", {},
  { embedded: 1, fileAnnot: true, imageAF: true, js: true }, [["KIM 7731", "LEE 5522"], ["plain"]]);

/** 켠 깃발마다 확인 창 셈 = 저장 셈, 끈 깃발은 detail.scrubs 에 없다 */
function assertEqualCounts(out: BuiltOut, remnants: RemnantReport, on: readonly ScrubFlag[]): void {
  for (const f of SCRUB_FLAGS) {
    if (on.includes(f)) assert.deepEqual(out.detail.scrubs?.[f], remnants.scrubsIf[f], `깃발 ${f}`);
    else assert.equal(out.detail.scrubs?.[f], undefined, `끈 깃발 ${f} 가 detail 에 있다`);
  }
}

/** 출처들의 심은 글이 입력 바이트에는 있고(양성 대조 — 고침 1 M-2) 저장 바이트 어디에도 없다. 첨부 스트림(/EmbeddedFile)도 없다 */
async function assertGone(before: Uint8Array, bytes: Uint8Array, sources: readonly RemnantDocSource[]): Promise<void> {
  for (const s of sources) {
    assert.notDeepEqual([...(await appearsAnywhereMany(before, plantedForms(planted(s))))], [], `출처 ${s} 의 글이 입력에 없다(대조 실패)`);
    assert.deepEqual([...(await appearsAnywhereMany(bytes, plantedForms(planted(s))))], [], `출처 ${s} 의 글이 남았다`);
  }
  assert.equal(await appearsAnywhere(bytes, "/EmbeddedFile"), false, "첨부 스트림이 남았다");
}

/** 심은 첨부 셋(트리 f0·FileAttachment a·그림 /AF af)의 내용이 입력에는 있고 저장 바이트에는 없다(고침 1 M-2) */
async function assertAttachGone(before: Uint8Array, bytes: Uint8Array): Promise<void> {
  const texts = ["f0.txt", "a.txt", "af.txt"].map(attachedText);
  assert.equal((await appearsAnywhereMany(before, texts)).size, texts.length, "첨부 내용이 입력에 없다(대조 실패)");
  assert.deepEqual([...(await appearsAnywhereMany(bytes, texts))], [], "첨부 내용이 남았다");
}

/** 지우기 전의 입력 바이트와 그 문서의 흐름 */
async function start() {
  const doc = await allSourcesDoc();
  return { before: await doc.save({ useObjectStreams: false }), flow: await scrubFlow(doc) };
}

/** 그 출처들의 확인 창 셈이 0 이 아니다(지울 것이 있었다 — 양성 대조) */
function assertCounted(remnants: RemnantReport, flag: ScrubFlag, sources: readonly RemnantDocSource[]): void {
  for (const s of sources) assert.ok(remnants.scrubsIf[flag].bySource[s] > 0, `${flag}.${s} 셈이 0`);
}

const FOUND_SOURCES: readonly RemnantDocSource[] = ["annot", "field", "outline", "dest", "label", "layer"];

test("첫 적용(found·attachments): 켠 깃발마다·출처마다 확인 창 셈 = 저장 셈, 찾은 것의 출처 글과 첨부가 바이트에 없다", async () => {
  const { before, flow } = await start();
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { found: true, attachments: true });
  assertCounted(remnants, "found", FOUND_SOURCES);
  assert.ok(remnants.scrubsIf.found.annotsRemoved >= 1 && remnants.scrubsIf.found.destsRenamed === 1 && remnants.scrubsIf.attachments.attachments === 3, JSON.stringify(remnants.scrubsIf));
  const out = await flow.build(state);
  assertEqualCounts(out, remnants, ["found", "attachments"]);
  await assertGone(before, out.saved, FOUND_SOURCES);
  await assertAttachGone(before, out.saved);
  const after = await reopen(out.saved);
  assert.equal(countAttachments(after, after.getPages().map((p) => p.ref)).attachments.files, 0);
});

test("쪽을 지운 상태에서 네 깃발을 다 켬(판정 3): 깃발마다 셈이 같고, 모든 출처의 심은 글이 바이트에 없다", async () => {
  const { before, flow } = await start();
  const all = { docInfo: true, altText: true, found: true, attachments: true };
  const { state, remnants } = await flow.apply(deletePages(flow.state, ["a:1"]), [["a:0", AREA_KIM_7731]], all);
  // 레이블은 쪽 지우기가 먼저 정리해(쪽 레이블 다시 짓기) 지울 셈이 0 — 그 출처는 바이트 검사만으로 본다
  assertCounted(remnants, "found", FOUND_SOURCES.filter((s) => s !== "label"));
  assertCounted(remnants, "docInfo", ["info", "xmp"]);
  assertCounted(remnants, "altText", ["alt", "marked"]);
  assert.ok(remnants.scrubsIf.attachments.attachments > 0, JSON.stringify(remnants.scrubsIf));
  const out = await flow.build(state);
  assertEqualCounts(out, remnants, SCRUB_FLAGS);
  await assertGone(before, out.saved, REMNANT_DOC_SOURCES);
  await assertAttachGone(before, out.saved);
  assert.equal((await reopen(out.saved)).getPageCount(), 1);
});

test("둘째 적용: found 는 잠기고 docInfo 를 새로 켬 — 두 적용의 말이 다 termList 에 들고, 깃발마다 셈이 같다", async () => {
  const { before, flow } = await start();
  const first = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { found: true, attachments: true });
  const second = await flow.apply(first.state, [["a:0", AREA_LEE_5522]], { docInfo: true });
  assert.ok(["kim", "7731", "lee", "5522"].every((t) => second.remnants.termList.includes(t)), "두 적용의 말이 termList 에 없다");
  assert.deepEqual([second.state.scrubs.found, second.state.scrubs.attachments, second.state.scrubs.docInfo], [true, true, true]);
  const out = await flow.build(second.state);
  assertEqualCounts(out, second.remnants, ["docInfo", "found", "attachments"]);
  await assertGone(before, out.saved, [...FOUND_SOURCES, "info", "xmp"]);
});
