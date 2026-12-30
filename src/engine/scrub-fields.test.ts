// 5단계 B3 과제 11: [찾은 것 지우기]의 양식 갈래(계획 D18·D26). /V·/DV 가 걸린 칸은 칸을 두고 두 값과 그 칸 모든 위젯의 /AP 를 지운다.
// /Opt 는 걸린 항목만 빼고 그것이 /V 면 /V 도, /TU 는 열쇠만. 값만 지웠으면 정리 사슬 대신 XFA 만 뺀다(m5 — 구조 나무를 건드리지 않는다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { applyScrubs, scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { PLANT, SCRUB_TERMS, scanFor } from "./test-support/scrub-docs.ts";
import { addCycleStruct, annotDoc, fieldDoc, N, savedFound } from "./test-support/scrub-docs-found.ts";

/** 이름(/T)으로 /Fields 의 칸 */
function field(doc: PDFDocument, name: string): PDFDict {
  const c = doc.context;
  const fields = c.lookup(doc.catalog.get(N("AcroForm")), PDFDict).lookup(N("Fields"), PDFArray).asArray().map((r) => c.lookup(r, PDFDict));
  const f = fields.find((d) => (d.get(N("T")) as PDFString | undefined)?.decodeText() === name);
  assert.ok(f !== undefined, `칸 ${name} 이 /Fields 에 없다`);
  return f;
}
const kidsOf = (doc: PDFDocument, f: PDFDict): PDFDict[] => f.lookup(N("Kids"), PDFArray).asArray().map((r) => doc.context.lookup(r, PDFDict));

test("값 일치: 칸은 /Fields 에 남고 /V·/DV 가 없으며 두 위젯 모두 /AP 가 없다 — 다른 칸의 /ResetForm 은 그대로, 바이트(위젯 모양 포함)에 심은 글이 없다", async () => {
  const out = await savedFound(await fieldDoc());
  const doc = await reopen(out.bytes);
  const p = field(doc, "name");
  assert.deepEqual([p.has(N("V")), p.has(N("DV"))], [false, false]);
  assert.deepEqual(kidsOf(doc, p).map((w) => w.has(N("AP"))), [false, false]);
  const reset = field(doc, "reset").lookup(N("A"), PDFDict);
  assert.equal(doc.context.lookup(reset.lookup(N("Fields"), PDFArray).get(0)), p, "다른 칸의 /ResetForm 이 바뀌었다");
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], [], "심은 값이 저장 바이트에 남았다");
});

test("/Opt: 걸린 항목만 빠지고 그것이 /V 라 /V 도 없다, /TU 만 걸린 칸은 열쇠만 빠지고 값·모양은 그대로", async () => {
  const doc = await reopen((await savedFound(await fieldDoc())).bytes);
  const ch = field(doc, "choice");
  assert.deepEqual(ch.lookup(N("Opt"), PDFArray).asArray().map((s) => (s as PDFString).decodeText()), ["a", "b"]);
  assert.deepEqual([ch.has(N("V")), ch.has(N("I")), ch.has(N("AP"))], [false, false, false]);
  const u = field(doc, "tip");
  assert.deepEqual([u.has(N("TU")), (u.get(N("V")) as PDFString).decodeText(), u.has(N("AP"))], [false, "memo", true]);
});

test("XFA 가 있는 문서: 값을 지우면 XFA 가 빠지고(사슬의 dropXfa) xfa-removed 알림", async () => {
  const out = await savedFound(await fieldDoc({ xfa: true }));
  const doc = await reopen(out.bytes);
  assert.equal(doc.context.lookup(doc.catalog.get(N("AcroForm")), PDFDict).has(N("XFA")), false);
  assert.ok(out.notices.includes("xfa-removed"), out.notices.join());
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});

test("셈: 확인 창의 found 셈 = 저장이 처리한 셈(칸 곳 5 — P /V·/DV, C /Opt·/V, U /TU · 비운 칸 2)", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await (await fieldDoc()).save({ useObjectStreams: false }));
  const want = scrubCountsOf(pdf, scan, "found");
  assert.deepEqual([want.bySource.field, want.fieldsEmptied, want.annotsRemoved], [5, 2, 0]);
  const out = applyScrubs(ctx, { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true }, scan, kept);
  assert.deepEqual([out.done.found, out.gone.size, out.fieldTouched], [want, 0, true]);
});

test("판정 불가 구조 나무: 값만 지우면 /StructTreeRoot 가 남고(m5), 주석을 통째로 빼면 B1 처럼 통째로 빠지며 tags-removed 알림(위험 15)", async () => {
  const values = await savedFound(await fieldDoc({ tweak: addCycleStruct }));
  assert.equal((await reopen(values.bytes)).catalog.has(N("StructTreeRoot")), true, "값만 지웠는데 구조 나무가 빠졌다");
  assert.equal(values.notices.includes("tags-removed"), false);
  const annots = await savedFound(await annotDoc(addCycleStruct));
  assert.equal((await reopen(annots.bytes)).catalog.has(N("StructTreeRoot")), false);
  assert.ok(annots.notices.includes("tags-removed"), annots.notices.join());
  assert.equal(annots.detail.tagsRemovedWhole, true);
});
