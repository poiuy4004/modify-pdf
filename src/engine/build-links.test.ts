// 과제 7: 링크 — 지운 쪽을 가리키는 링크만 뺀다, 끼워 넣은 쪽 사이 링크는 새 쪽으로 다시 적는다(source-remap, 스펙 5.2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { pageText } from "./test-support/build-check.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { annotsOf, insertAll, keepPages, linkTarget, load, name, pageRefs } from "./test-support/build7.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));
const links = (annots: PDFDict[]): PDFDict[] => annots.filter((a) => a.get(name("Subtype")) === name("Link"));

test("링크: 쪽3 삭제 → 쪽0 링크만 빠지고 글자는 그대로, 지운 수 1, 알림", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3));
  const doc = await load(out.bytes);
  assert.equal(links(annotsOf(doc, 0)).length, 0);
  assert.ok(annotsOf(doc, 0).some((a) => a.get(name("Subtype")) === name("Widget")), "같은 쪽 위젯은 남는다");
  assert.ok(pageText(out.bytes, 1).includes(r.marks[0] as string));
  assert.equal(out.detail.removedLinks, 1);
  assert.ok(out.notices.includes("links-removed"));
});

test("링크: 쪽7 삭제 → 쪽1 이름 링크 빠짐 · 쪽6 삭제 → 쪽5 /A GoTo 링크 빠짐 · 쪽2 URI 는 늘 남음", async () => {
  const r = await rich();
  const d7 = await load((await keepPages(r.bytes, without(7))).bytes);
  assert.equal(links(annotsOf(d7, 1)).length, 0);
  assert.equal(links(annotsOf(d7, 2)).length, 1);
  const d6 = await load((await keepPages(r.bytes, without(6))).bytes);
  assert.equal(links(annotsOf(d6, 5)).length, 0);
  assert.equal(links(annotsOf(d6, 2)).length, 1);
  const many = await load((await keepPages(r.bytes, [2])).bytes);
  assert.equal(links(annotsOf(many, 0)).length, 1);
});

test("링크: 순서만 바꿈 → 링크 4개 모두 남고 대상은 같은 쪽 객체", async () => {
  const r = await rich();
  const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const out = await keepPages(r.bytes, order);
  const doc = await load(out.bytes);
  const refs = pageRefs(doc);
  const at = (orig: number): PDFDict[] => links(annotsOf(doc, order.indexOf(orig)));
  assert.equal([0, 1, 2, 5].map((i) => at(i).length).reduce((a, b) => a + b), 4);
  assert.equal(linkTarget(doc, at(0)[0] as PDFDict), refs[order.indexOf(3)]);
  assert.equal(linkTarget(doc, at(5)[0] as PDFDict), refs[order.indexOf(6)]);
  assert.equal(out.detail.removedLinks, 0);
});

test("끼워 넣은 쪽 사이 링크: 쪽5 → 쪽6 은 결과의 끼워 넣은 쪽6 을, 쪽0 → 쪽3 도 다시 적고, 이름 링크(쪽1 → dest7)는 원본에서 풀어 끼워 넣은 쪽7 로", async () => {
  const r = await rich();
  const { result } = await insertAll(readFixture("en-times.pdf"), r.bytes);
  const doc = await load(result.bytes);
  const refs = pageRefs(doc); // 결과 쪽0 = 바탕, 1..10 = 끼워 넣은 쪽0..9
  assert.equal(linkTarget(doc, links(annotsOf(doc, 1 + 5))[0] as PDFDict), refs[1 + 6]);
  assert.equal(linkTarget(doc, links(annotsOf(doc, 1 + 0))[0] as PDFDict), refs[1 + 3]);
  assert.equal(linkTarget(doc, links(annotsOf(doc, 1 + 1))[0] as PDFDict), refs[1 + 7]); // 고침 1(검토 I1)
  assert.equal(links(annotsOf(doc, 1 + 2)).length, 1, "URI 는 그대로");
  assert.equal(result.detail.removedLinks, 0);
});

test("끼워 넣은 뒤 끼워 넣은 쪽6·3 을 지우면 쪽5·쪽0 의 링크도 없다, 지운 쪽 글자는 어디에도 없다", async () => {
  const r = await rich();
  const order = ["a:0", ...[0, 1, 2, 4, 5, 7, 8, 9].map((i) => `b:${i}`)];
  const { result } = await insertAll(readFixture("en-times.pdf"), r.bytes, order);
  const doc = await load(result.bytes);
  assert.equal(links(annotsOf(doc, 1)).length, 0); // b:0
  assert.equal(links(annotsOf(doc, 5)).length, 0); // b:5
  assert.equal(linkTarget(doc, links(annotsOf(doc, 2))[0] as PDFDict), pageRefs(doc)[6]); // b:1 의 이름 링크 → b:7
  assert.equal(result.detail.removedLinks, 2);
  for (const i of [3, 6]) {
    assert.equal(await appearsAnywhere(result.bytes, r.marks[i] as string), false, `marks[${i}]`);
    assert.equal(await appearsAnywhere(result.bytes, r.imageBytes[i] as Uint8Array), false, `imageBytes[${i}]`);
  }
});

test("링크: /Subtype 이 간접 이름(/Link 를 가리키는 객체)이어도 지운 쪽을 가리키면 뺀다(과제 6 재검토 M-B 훑기)", async () => {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const p0 = d.addPage([200, 200]), p1 = d.addPage([200, 200]);
  const sub = c.register(name("Link"));
  p0.node.set(name("Annots"), c.obj([c.register(c.obj({ Type: "Annot", Subtype: sub, Rect: [0, 0, 50, 50], Dest: [p1.ref, name("Fit")] }))]));
  const out = await keepPages(await d.save({ useObjectStreams: false }), [0]);
  assert.equal(annotsOf(await load(out.bytes), 0).length, 0);
  assert.equal(out.detail.removedLinks, 1);
});
