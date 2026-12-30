// 5단계 B3 과제 11: [찾은 것 지우기]의 주석 갈래(계획 D18·D26)와 직접 쓴 메모(N8). /Contents·/RC 가 걸린 주석은 짝 팝업과 함께 통째로 빠지고
// 가리키던 구조 OBJR·답글 /IRT 도 정리된다(B1 정리 사슬). /T·/Subj 만 걸리면 그 열쇠만. 이번 다시 쓰기에서 이 앱이 써넣은 메모는 지우지 않고 notes 로 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { NO_SCRUBS, type Scrubs } from "../core/scrubs.ts";
import { applyScrubs, scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { redactSession, reopen } from "./test-support/redact-docs.ts";
import { note } from "./test-support/annot-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { planOf, remnantSession, withCandidate } from "./test-support/remnant-session.ts";
import { PLANT, SCRUB_AREA, SCRUB_TERMS, scanFor } from "./test-support/scrub-docs.ts";
import { annotDoc, N, savedFound } from "./test-support/scrub-docs-found.ts";

const MEMO = `${PLANT} 확인`;
const textOf = (v: unknown): string | undefined => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined);
const annotsOf = (doc: PDFDocument): PDFDict[] =>
  (doc.getPage(0).node.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? []).map((r) => doc.context.lookup(r, PDFDict));
const byRect = (annots: PDFDict[], rect: string): PDFDict => {
  const a = annots.find((x) => x.get(N("Rect"))?.toString() === rect);
  assert.ok(a !== undefined, `주석 ${rect} 이 없다`);
  return a;
};
const withMemo = (s: DocState): DocState => ({ ...s, objects: { "obj-1": note(300, 400, MEMO) }, layers: { "a:0": ["obj-1"] } });

test("주석: /Contents 가 걸린 Text 와 짝 팝업이 빠지고, 답글 /IRT·구조 OBJR 이 정리되며 저장 바이트 어디에도 심은 글이 없다", async () => {
  const out = await savedFound(await annotDoc());
  const doc = await reopen(out.bytes);
  const annots = annotsOf(doc);
  assert.deepEqual(annots.map((a) => a.get(N("Subtype"))?.toString()), ["/Text", "/Text"], "T1·팝업이 남았다");
  assert.equal(byRect(annots, "[ 10 70 30 90 ]").has(N("IRT")), false, "답글이 뺀 주석을 가리킨다");
  assert.equal(doc.catalog.has(N("StructTreeRoot")), true, "구조 나무가 통째로 빠졌다(부분 정리여야 한다)");
  assert.equal(await appearsAnywhere(out.bytes, "OBJR"), false, "뺀 주석의 OBJR 이 남았다");
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], [], "심은 글이 저장 바이트에 남았다");
});

test("주석: /T 만 걸리면 주석은 남고 /T 만 없다", async () => {
  const doc = await reopen((await savedFound(await annotDoc())).bytes);
  const t2 = byRect(annotsOf(doc), "[ 10 40 30 60 ]");
  assert.deepEqual([t2.has(N("T")), textOf(t2.get(N("Contents")))], [false, "memo"]);
});

test("셈: 확인 창의 found 셈 = 저장이 처리한 셈(주석 곳 2 — T1 /Contents·T2 /T, 통째로 뺀 주석 1)", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await (await annotDoc()).save({ useObjectStreams: false }));
  const want = scrubCountsOf(pdf, scan, "found");
  assert.deepEqual([want.bySource.annot, want.annotsRemoved], [2, 1]);
  const out = applyScrubs(ctx, { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true } satisfies Scrubs, scan, kept);
  assert.deepEqual(out.done.found, want);
  assert.equal(out.gone.size, 2, "팝업이 함께 빠지지 않았다");
});

test("직접 쓴 메모(N8): 저장에서 메모는 남고, 같은 글의 바탕 Text(앞서 이 앱으로 저장한 /NM modifypdf-…)는 빠진다", async () => {
  const doc = await reopen((await savedFound(await annotDoc(), withMemo)).bytes);
  const texts = annotsOf(doc).map((a) => textOf(a.get(N("Contents"))));
  assert.ok(texts.includes(MEMO), "직접 쓴 메모가 지워졌다");
  assert.equal(texts.includes(PLANT), false, "바탕 주석이 남았다");
});

test("직접 쓴 메모(N8): 계획의 notes = { hits 1, pages [그 쪽] }, scrubsIf.found 에 메모가 들지 않는다", async () => {
  const t = await remnantSession(await annotDoc());
  const k = withCandidate(withMemo(t.state), "a:0", SCRUB_AREA);
  const state = { ...k.state, scrubs: { ...NO_SCRUBS, terms: SCRUB_TERMS } };
  const r = planOf(await t.plan(state, k.candidates).reply).remnants;
  assert.deepEqual(r.notes, { hits: 1, pages: ["a:0"] });
  assert.deepEqual([r.scrubsIf.found.annotsRemoved, r.scrubsIf.found.bySource.annot], [1, 2]);
});

test("GC16-①: 켜진 것이 없으면(말만 실려도) 저장 바이트가 원본 그대로다. 켜진 것이 있으면 적용 영역이 없어도 다시 쓴다(최종 고침 판정 1·2)", async () => {
  const original = await (await annotDoc()).save({ useObjectStreams: false });
  const t = await redactSession(original);
  const r = built(await t.build({ ...t.state, scrubs: { ...NO_SCRUBS, terms: SCRUB_TERMS } }));
  assert.deepEqual(new Uint8Array(r.bytes), original);
  const on = built(await t.build({ ...t.state, scrubs: { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true } }));
  assert.equal(on.identity, false);
});
