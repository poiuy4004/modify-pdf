// 과제 7 고침 1: 이름·쪽 번호 목적지(검토 I1·Minor 4).
// 끼워 넣은 쪽 — 이름(/Dests 사전·/Names /Dests 트리)과 정수 쪽 번호는 원본에서 풀어, 대상 쪽이 함께 들어왔으면 결과의 새 쪽 ref +
// 원래 보기 방식의 명시 목적지로 다시 적고 아니면 뺀다. 바탕 — 쪽 차례가 바뀌면 정수 쪽 번호를 원래 쪽의 ref 로 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { readFixture } from "./test-support/fixtures.ts";
import { annotsOf, insertAll, keepPages, load, name, outlineItems, pageRefs } from "./test-support/build7.ts";
import { S, link, pagesDoc, pg } from "./test-support/fix7-docs.ts";

const BASE = readFixture("en-times.pdf");

/** 주석의 목적지 배열(/Dest 또는 /A /D) */
function destOf(doc: PDFDocument, annot: PDFDict): PDFArray {
  const raw = annot.get(name("Dest")) ?? doc.context.lookup(annot.get(name("A")), PDFDict).get(name("D"));
  return doc.context.lookup(raw, PDFArray);
}

const view = (doc: PDFDocument, arr: PDFArray): string[] => arr.asArray().slice(1).map((x) => String(doc.context.lookup(x) as PDFObject));

/** 3쪽 원본: 쪽0 링크 넷 — 트리 이름 n2(문자열 /Dest), /Dests 이름 d1(이름 /Dest), 트리 이름 n2(/A GoTo /D), 없는 이름 zz. 쪽1 링크: 정수 [2 /Fit] */
const namedSrc = (): Promise<Uint8Array> => pagesDoc(3, (p) => {
  const xyz = p.ctx.obj([pg(p, 2), "XYZ", 10, 150, 2]);
  p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ Dests: p.ctx.register(p.ctx.obj({ Names: [S("n2"), xyz] })) }));
  p.doc.catalog.set(PDFName.of("Dests"), p.ctx.obj({ d1: { D: [pg(p, 1), "FitH", 120] } }));
  link(p, pg(p, 0), { Dest: S("n2") });
  link(p, pg(p, 0), { Dest: PDFName.of("d1") });
  link(p, pg(p, 0), { A: { S: "GoTo", D: S("n2") } });
  link(p, pg(p, 0), { Dest: S("zz") });
  link(p, pg(p, 1), { Dest: [2, "Fit"] });
}, "NAMED");

/** 같은 이름 n2 를 자기 쪽0 으로 가진 바탕(이름이 바탕으로 풀리면 틀린다) */
const collidingBase = (): Promise<Uint8Array> => pagesDoc(1, (p) => {
  p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ Dests: p.ctx.register(p.ctx.obj({ Names: [S("n2"), [pg(p, 0), "Fit"]] })) }));
}, "BASE");

test("끼워 넣은 이름 목적지: 원본에서 풀어 결과의 끼워 넣은 쪽 ref + 원래 보기 방식으로, 풀리지 않는 이름만 뺀다(바탕의 같은 이름과 섞이지 않음)", async () => {
  const { result } = await insertAll(await collidingBase(), await namedSrc());
  const doc = await load(result.bytes);
  const refs = pageRefs(doc); // 0 = 바탕, 1..3 = 끼워 넣은 0..2
  const links = annotsOf(doc, 1);
  assert.equal(links.length, 3);
  assert.equal(destOf(doc, links[0] as PDFDict).get(0), refs[3]);
  assert.deepEqual(view(doc, destOf(doc, links[0] as PDFDict)), ["/XYZ", "10", "150", "2"]);
  assert.equal(destOf(doc, links[1] as PDFDict).get(0), refs[2]);
  assert.deepEqual(view(doc, destOf(doc, links[1] as PDFDict)), ["/FitH", "120"]);
  assert.equal(destOf(doc, links[2] as PDFDict).get(0), refs[3]);
  assert.equal(result.detail.removedLinks, 1);
  assert.ok(result.notices.includes("links-removed"));
  assert.equal(destOf(doc, annotsOf(doc, 2)[0] as PDFDict).get(0), refs[3], "정수 쪽 번호 2 → 끼워 넣은 쪽2");
});

test("끼워 넣은 이름·정수 목적지: 대상 쪽이 함께 들어오지 않으면 뺀다", async () => {
  const { result } = await insertAll(BASE, await namedSrc(), ["a:0", "b:0", "b:1"]);
  const doc = await load(result.bytes);
  const refs = pageRefs(doc);
  const links = annotsOf(doc, 1);
  assert.equal(links.length, 1); // d1 → 끼워 넣은 쪽1 만 남는다
  assert.equal(destOf(doc, links[0] as PDFDict).get(0), refs[2]);
  assert.equal(annotsOf(doc, 2).length, 0);
  assert.equal(result.detail.removedLinks, 4);
});

/** 3쪽 바탕: 쪽0 링크 [2 /Fit](정수), 책갈피 → [1 /Fit](정수) */
const intBase = (): Promise<Uint8Array> => pagesDoc(3, (p) => {
  link(p, pg(p, 0), { Dest: [2, "Fit"] });
  const outlines = p.ctx.nextRef();
  const item = p.ctx.register(p.ctx.obj({ Title: S("one"), Parent: outlines, Dest: [1, "Fit"] }));
  p.ctx.assign(outlines, p.ctx.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
  p.doc.catalog.set(PDFName.of("Outlines"), outlines);
}, "INT");

test("바탕 정수 쪽 번호 목적지: 차례를 바꾸면 원래 쪽의 ref 로 고정하고, 그 쪽을 지우면 링크·책갈피를 뺀다", async () => {
  const bytes = await intBase();
  const moved = await load((await keepPages(bytes, [2, 1, 0])).bytes);
  const refs = pageRefs(moved);
  assert.equal(destOf(moved, annotsOf(moved, 2)[0] as PDFDict).get(0), refs[0]);
  assert.equal(moved.context.lookup((outlineItems(moved)[0] as PDFDict).get(name("Dest")), PDFArray).get(0), refs[1]);
  const gone = await keepPages(bytes, [0, 1]);
  const doc = await load(gone.bytes);
  assert.equal(annotsOf(doc, 0).length, 0);
  assert.equal(gone.detail.removedLinks, 1);
  const kept = await load((await keepPages(bytes, [0, 2])).bytes);
  assert.equal(outlineItems(kept).length, 0);
  assert.ok(destOf(kept, annotsOf(kept, 0)[0] as PDFDict).get(0) instanceof PDFNumber === false);
});
