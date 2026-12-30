// 과제 7: 책갈피 — 지운 쪽을 가리키는 항목은 지우고 자식을 그 자리로 올린다(스펙 5.2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFNumber, PDFRef } from "@cantoo/pdf-lib";
import { session } from "./test-support/build-check.ts";
import { withOrder } from "./test-support/build-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { NOW, ids, keepPages, linkTarget, load, name, outlineItems, pageRefs, titleOf } from "./test-support/build7.ts";
import { buildDocument } from "./build.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));

test("책갈피: 쪽3 삭제 → 최상위 A, B1, C, D · 지운 수 2 · 알림 · 대상·연결·/Count", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3));
  const doc = await load(out.bytes);
  const items = outlineItems(doc);
  assert.deepEqual(items.map(titleOf), ["A", "B1", "C", "D"]);
  assert.equal(out.detail.removedBookmarks, 2);
  assert.ok(out.notices.includes("bookmarks-removed"));
  assert.equal(linkTarget(doc, items[0] as PDFDict), pageRefs(doc)[0]);
  const root = doc.context.lookup(doc.catalog.get(name("Outlines")), PDFDict);
  const refs = [root.get(name("First")), ...items.slice(0, -1).map((it) => it.get(name("Next")))];
  assert.equal(root.get(name("Last")), items[2]?.get(name("Next")));
  items.forEach((it, k) => {
    assert.equal(it.get(name("Parent")) instanceof PDFRef, true);
    assert.equal(doc.context.lookup(it.get(name("Parent"))), root, `Parent ${k}`);
    assert.equal(doc.context.lookup(refs[k]), it, `차례 ${k}`);
    if (k > 0) assert.equal(doc.context.lookup(it.get(name("Prev"))), items[k - 1]);
    else assert.equal(it.get(name("Prev")), undefined);
    assert.equal(it.get(name("First")), undefined);
    assert.equal(it.get(name("Count")), undefined);
  });
  assert.equal((root.get(name("Count")) as PDFNumber).asNumber(), 4);
});

test("책갈피: 쪽7 삭제 → C(이름 dest7) 지움, D(URI) 남음", async () => {
  const r = await rich();
  const doc = await load((await keepPages(r.bytes, without(7))).bytes);
  assert.deepEqual(outlineItems(doc).map(titleOf), ["A", "B", "D"]);
  assert.deepEqual(outlineItems(doc, outlineItems(doc)[1]).map(titleOf), ["B1", "B2"]);
});

test("책갈피: 쪽0·3·4·7 삭제 → D 만, 제목이 결과 어디에도 없다", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(0, 3, 4, 7));
  const doc = await load(out.bytes);
  assert.deepEqual(outlineItems(doc).map(titleOf), ["D"]);
  assert.equal(out.detail.removedBookmarks, 5);
  assert.equal(await appearsAnywhere(out.bytes, "(B1)"), false);
});

test("책갈피: D 없는 변형에서 쪽0·3·4·7 삭제 → /Outlines 도 /PageMode /UseOutlines 도 없다", async () => {
  const r = await rich();
  const src = await load(r.bytes);
  const root = src.context.lookup(src.catalog.get(name("Outlines")), PDFDict);
  const c = src.context.lookup(root.get(name("Last")), PDFDict).get(name("Prev"));
  src.context.lookup(c, PDFDict).delete(name("Next"));
  root.set(name("Last"), c as PDFRef);
  src.catalog.set(name("PageMode"), name("UseOutlines"));
  const bytes = await src.save({ useObjectStreams: false });
  const doc = await load((await keepPages(bytes, without(0, 3, 4, 7))).bytes);
  assert.equal(doc.catalog.get(name("Outlines")), undefined);
  assert.equal(doc.catalog.get(name("PageMode")), undefined);
});

test("책갈피: 순서만 바꿈 → 항목 6개 그대로, 대상은 같은 쪽 객체, 알림 없음", async () => {
  const r = await rich();
  const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const out = await keepPages(r.bytes, order);
  const doc = await load(out.bytes);
  const top = outlineItems(doc);
  assert.deepEqual(top.map(titleOf), ["A", "B", "C", "D"]);
  assert.equal(outlineItems(doc, top[1]).length, 2);
  const refs = pageRefs(doc);
  assert.equal(linkTarget(doc, top[0] as PDFDict), refs[order.indexOf(0)]);
  assert.equal(linkTarget(doc, top[1] as PDFDict), refs[order.indexOf(3)]);
  assert.deepEqual(out.notices, []);
  assert.equal(out.detail.removedBookmarks, 0);
});

test("책갈피 순환(/Next 가 자기 자신) → 쪽 삭제 저장에서 /Outlines 가 빠지고 예외 없음", async () => {
  const r = await rich();
  const src = await load(r.bytes);
  const root = src.context.lookup(src.catalog.get(name("Outlines")), PDFDict);
  const first = root.get(name("First")) as PDFRef;
  src.context.lookup(first, PDFDict).set(name("Next"), first);
  const bytes = await src.save({ useObjectStreams: false });
  const { sources, state } = await session([["a", bytes]]);
  const out = await buildDocument(sources, withOrder(state, ids(without(3))), { now: NOW });
  assert.equal((await load(out.bytes)).catalog.get(name("Outlines")), undefined);
});
