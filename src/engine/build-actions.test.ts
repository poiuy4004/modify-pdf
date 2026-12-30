// 과제 7 고침 1(검토 I2): 동작(action)이 가리키는 칸·주석 정리.
// 바탕 — /ResetForm·/SubmitForm 의 /Fields, /Hide 의 /T 에서 결과에 없는 칸·주석을 빼고, 대상이 비면 그 동작을 뺀다(/Next 사슬은 잇는다).
// 끼워 넣은 쪽 — 주석의 동작은 URI·GoTo·GoToR 만 남기고 나머지와 /AA 는 뺀다(스펙 5.2). 주석 자체는 남는다(알림 actions-removed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { annotsOf, insertAll, keepPages, load, name } from "./test-support/build7.ts";
import { S, acroForm, addAnnots, link, pagesDoc, pg, textWidget } from "./test-support/fix7-docs.ts";
import type { Parts } from "./test-support/fix7-docs.ts";

const BASE = readFixture("en-times.pdf");

/** 쪽0 의 링크 동작(/A) — 사슬은 /Next 를 따라 /S 이름들로 */
function chainOf(doc: PDFDocument, annot: PDFDict): string[] {
  const out: string[] = [];
  let a = doc.context.lookup(annot.get(name("A"))) as PDFObject | undefined;
  while (a instanceof PDFDict && out.length < 10) {
    out.push((a.get(name("S")) as PDFName).decodeText());
    const next = doc.context.lookup(a.get(name("Next")));
    a = next instanceof PDFArray ? doc.context.lookup(next.get(0)) : next;
  }
  return out;
}

/** 2쪽: 쪽1 의 칸 b(값·모양 비밀), 쪽0 의 칸 a, 쪽0 의 링크 동작 = action(w0, w1) */
const resetDoc = (action: (p: Parts, w0: PDFObject, w1: PDFObject) => Record<string, unknown>, withAp = true): Promise<Uint8Array> => pagesDoc(2, (p) => {
  const w0 = textWidget(p, pg(p, 0), "a", { V: S("A-KEEP") });
  const w1 = textWidget(p, pg(p, 1), "b", { V: S("V-DEL-SECRET") }, withAp ? "AP-DEL-SECRET" : undefined);
  acroForm(p, [w0, w1]);
  link(p, pg(p, 0), { A: action(p, w0, w1) });
});

for (const withAp of [true, false]) {
  test(`바탕 동작: 남긴 쪽 링크의 /ResetForm 이 지운 쪽 칸만 가리키면 동작을 빼고 저장(모양 ${withAp ? "있음" : "없음"}) — 값·모양이 남지 않는다`, async () => {
    const out = await keepPages(await resetDoc((_, __, w1) => ({ S: "ResetForm", Fields: [w1] }), withAp), [0]);
    for (const needle of ["V-DEL-SECRET", "AP-DEL-SECRET"]) assert.equal(await appearsAnywhere(out.bytes, needle), false, needle);
    const doc = await load(out.bytes);
    const l = annotsOf(doc, 0).find((a) => a.get(name("Subtype")) === name("Link")) as PDFDict;
    assert.equal(l.get(name("A")), undefined);
    assert.ok(out.notices.includes("actions-removed"));
    assert.equal(out.detail.removedActions, 1);
  });
}

test("바탕 동작: /Fields 일부(칸 ref·이름 글)만 지운 쪽이면 그것만 빼고 동작은 남는다, 제외 꼴(Flags 1)이 비면 /Fields 없이 남는다", async () => {
  const mixed = await keepPages(await resetDoc((_, w0, w1) => ({ S: "ResetForm", Fields: [w0, w1, S("a"), S("b")] })), [0]);
  const doc = await load(mixed.bytes);
  const a = doc.context.lookup(annotsOf(doc, 0).find((x) => x.get(name("Subtype")) === name("Link"))?.get(name("A")), PDFDict);
  const fields = doc.context.lookup(a.get(name("Fields")), PDFArray).asArray();
  assert.equal(fields.length, 2);
  assert.equal((doc.context.lookup(fields[1]) as PDFString).decodeText(), "a");
  assert.equal(mixed.detail.removedActions, 0);
  const exclude = await keepPages(await resetDoc((_, __, w1) => ({ S: "SubmitForm", F: { FS: "URL", F: S("https://x.test") }, Flags: 1, Fields: [w1] })), [0]);
  const d2 = await load(exclude.bytes);
  const a2 = d2.context.lookup(annotsOf(d2, 0).find((x) => x.get(name("Subtype")) === name("Link"))?.get(name("A")), PDFDict);
  assert.equal(a2.get(name("S")), name("SubmitForm"));
  assert.equal(a2.get(name("Fields")), undefined);
  assert.equal(await appearsAnywhere(exclude.bytes, "V-DEL-SECRET"), false);
});

test("바탕 동작: /Hide 가 지운 쪽 메모를 가리키면 빼고 /Next 사슬(URI)은 이어 붙인다 — 메모 내용이 없다", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const memo = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], P: pg(p, 1), Contents: S("MEMO-DEL-SECRET") }));
    addAnnots(p.ctx, pg(p, 1), [memo]);
    link(p, pg(p, 0), { A: { S: "Hide", T: memo, Next: { S: "URI", URI: S("https://keep.test") } } });
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "MEMO-DEL-SECRET"), false);
  const doc = await load(out.bytes);
  assert.deepEqual(chainOf(doc, annotsOf(doc, 0)[0] as PDFDict), ["URI"]);
  assert.equal(out.detail.removedActions, 1);
});

test("바탕 동작: 남긴 위젯 /AA 의 동작이 지운 쪽 칸만 가리키면 /AA 에서 뺀다", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const w1 = textWidget(p, pg(p, 1), "b", { V: S("V-DEL-SECRET") }, "AP-DEL-SECRET");
    const w0 = textWidget(p, pg(p, 0), "a", { AA: { U: { S: "ResetForm", Fields: [w1] }, D: { S: "URI", URI: S("https://k.test") } } });
    acroForm(p, [w0, w1]);
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "V-DEL-SECRET"), false);
  const doc = await load(out.bytes);
  const aa = doc.context.lookup((annotsOf(doc, 0)[0] as PDFDict).get(name("AA")), PDFDict);
  assert.deepEqual(aa.keys().map((k) => k.decodeText()), ["D"]);
});

/** 끼워 넣을 원본: 쪽0 링크 ResetForm → 쪽1 칸(값·모양 비밀), 쪽0 링크 JavaScript, URI 링크(/Next Launch), 쪽0 /AA, 메모 /AA */
const insertSrc = (): Promise<Uint8Array> => pagesDoc(2, (p) => {
  const w1 = textWidget(p, pg(p, 1), "f", { V: S("V-NOTCOPIED-SECRET") }, "W1-NOTCOPIED-SECRET");
  acroForm(p, [w1]);
  link(p, pg(p, 0), { A: { S: "ResetForm", Fields: [w1] } });
  link(p, pg(p, 0), { A: { S: "JavaScript", JS: S("app.alert('JS-SECRET')") } });
  link(p, pg(p, 0), { A: { S: "URI", URI: S("https://keep.test"), Next: { S: "Launch", F: S("evil.exe") } } });
  const memo = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], P: pg(p, 0), Contents: S("memo"), AA: { E: { S: "JavaScript", JS: S("MEMO-JS") } } }));
  addAnnots(p.ctx, pg(p, 0), [memo]);
  p.ctx.lookup(pg(p, 0), PDFDict).set(name("AA"), p.ctx.obj({ O: { S: "JavaScript", JS: S("PAGE-JS") } }));
}, "INS");

test("끼워 넣은 쪽: URI·GoTo·GoToR 밖의 동작과 /AA 는 빼고 주석은 남긴다 — 복사하지 않은 쪽 칸의 값·모양이 따라오지 않는다", async () => {
  const { result } = await insertAll(BASE, await insertSrc(), ["a:0", "b:0"]);
  for (const needle of ["V-NOTCOPIED-SECRET", "W1-NOTCOPIED-SECRET", "JS-SECRET", "MEMO-JS", "PAGE-JS", "evil.exe", "INS-1-BODY"]) {
    assert.equal(await appearsAnywhere(result.bytes, needle), false, needle);
  }
  const doc = await load(result.bytes);
  const annots = annotsOf(doc, 1);
  assert.equal(annots.length, 4);
  assert.deepEqual(annots.map((a) => chainOf(doc, a)), [[], [], ["URI"], []]);
  assert.equal(annots[3]?.get(name("AA")), undefined);
  assert.equal(doc.getPages()[1]?.node.get(name("AA")), undefined);
  assert.ok(result.notices.includes("actions-removed"));
  assert.equal(result.detail.removedActions, 5); // ResetForm·JavaScript·Launch·메모 /AA 하나·쪽 /AA 하나
  assert.ok(!result.notices.includes("links-removed"));
});
