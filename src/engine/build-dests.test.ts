// 과제 7: 이름 있는 목적지·/OpenAction — 지운 쪽을 가리키는 것은 지운다(스펙 5.2). destTarget 의 풀기 규칙.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFString } from "@cantoo/pdf-lib";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { keepPages, load, name } from "./test-support/build7.ts";
import { destTarget, makeBuildCtx } from "./build-context.ts";
import type { PageRebuild } from "./build-pages.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));

function treeNames(doc: PDFDocument): string[] {
  const names = doc.context.lookup(doc.catalog.get(name("Names")), PDFDict);
  const tree = doc.context.lookup(names?.get(name("Dests")));
  if (!(tree instanceof PDFDict)) return [];
  const arr = doc.context.lookup(tree.get(name("Names")), PDFArray);
  return arr.asArray().filter((_, i) => i % 2 === 0).map((s) => (s as PDFString).decodeText());
}

test("이름 있는 목적지: 쪽7 삭제 → 이름 트리에 dest7 없음·dest3 있음, 이름 글자도 없다", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(7));
  assert.deepEqual(treeNames(await load(out.bytes)), ["dest3"]);
  assert.equal(await appearsAnywhere(out.bytes, "dest7"), false);
});

test("이름 있는 목적지: 쪽5 삭제 → 카탈로그 /Dests 에 old5 없음", async () => {
  const r = await rich();
  const doc = await load((await keepPages(r.bytes, without(5))).bytes);
  const dests = doc.context.lookup(doc.catalog.get(name("Dests")));
  assert.ok(!(dests instanceof PDFDict) || dests.get(name("old5")) === undefined);
});

test("이름 있는 목적지: 쪽3·7 삭제 → /Names 에 /Dests 없음", async () => {
  const r = await rich();
  const doc = await load((await keepPages(r.bytes, without(3, 7))).bytes);
  const names = doc.context.lookup(doc.catalog.get(name("Names")));
  assert.ok(!(names instanceof PDFDict) || names.get(name("Dests")) === undefined);
});

test("/OpenAction: 쪽3 삭제 → 없음, 쪽4 삭제 → 있음", async () => {
  const r = await richDoc({ openAction: 3 });
  assert.equal((await load((await keepPages(r.bytes, without(3))).bytes)).catalog.get(name("OpenAction")), undefined);
  assert.notEqual((await load((await keepPages(r.bytes, without(4))).bytes)).catalog.get(name("OpenAction")), undefined);
});

test("destTarget: 배열·이름(/Dests)·문자열(이름 트리)·/D 사전·없는 이름·쪽 아닌 것", async () => {
  const r = await rich();
  const pdf = await load(r.bytes);
  const pages = pdf.getPages().map((p) => p.ref);
  const rebuilt = { kept: pages, removedBase: [], inserted: [] } as unknown as PageRebuild;
  const ctx = makeBuildCtx(pdf, rebuilt);
  const c = pdf.context;
  assert.deepEqual(destTarget(ctx, c.obj([pages[2] as never, "Fit"])), { kind: "page", ref: pages[2] });
  assert.deepEqual(destTarget(ctx, name("old5")), { kind: "page", ref: pages[5] });
  assert.deepEqual(destTarget(ctx, PDFString.of("dest7")), { kind: "page", ref: pages[7] });
  assert.deepEqual(destTarget(ctx, c.obj({ D: [pages[1] as never, "Fit"] })), { kind: "page", ref: pages[1] });
  assert.deepEqual(destTarget(ctx, PDFString.of("nope")), { kind: "unresolved" });
  assert.deepEqual(destTarget(ctx, c.obj([3, "Fit"])), { kind: "unresolved" });
  assert.deepEqual(destTarget(ctx, undefined), { kind: "unresolved" });
});
