import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import { insertBlank, insertSource, rotatePages } from "../core/page-ops.ts";
import { rebuildPages } from "./build-pages.ts";
import { EngineError } from "./errors.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import { readFixture } from "./test-support/fixtures.ts";

const load = async (bytes: Uint8Array): Promise<PDFDocument> => PDFDocument.load(bytes, { updateMetadata: false });

function keepOnly(pageCount: number, indices: readonly number[]): DocState {
  const s = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount });
  const order = indices.map((i) => `a:${i}`);
  return { ...s, order, pages: Object.fromEntries(order.map((id) => [id, s.pages[id]])) as DocState["pages"] };
}

const numbers = (v: unknown): number[] => (v as PDFArray).asArray().map((x) => (x as PDFNumber).asNumber());

test("rebuildPages [7,0,3,9]: 한 층 트리, 상속 속성은 쪽에, 가장 가까운 조상의 값, 회전은 원본 그대로", async () => {
  const pdf = await load((await richDoc()).bytes);
  const before = pdf.getPages().map((p) => p.ref);
  const rebuilt = await rebuildPages(pdf, keepOnly(10, [7, 0, 3, 9]), new Map());
  const ctx = pdf.context;
  assert.deepEqual(rebuilt.kept, [7, 0, 3, 9].map((i) => before[i]));
  assert.deepEqual(rebuilt.basePlaced, rebuilt.kept);
  assert.deepEqual(rebuilt.inserted, []);
  assert.deepEqual(rebuilt.removedBase, [1, 2, 4, 5, 6, 8].map((i) => before[i]));
  assert.deepEqual(rebuilt.sourcePageRefs.get("a"), before);
  assert.equal(rebuilt.placed.get("a")?.get(7), before[7]);

  const root = pdf.catalog.lookup(PDFName.of("Pages"), PDFDict);
  assert.equal(root.lookup(PDFName.of("Count"), PDFNumber).asNumber(), 4);
  const kids = root.lookup(PDFName.of("Kids"), PDFArray).asArray();
  assert.deepEqual(kids, rebuilt.kept);
  for (const ref of kids) {
    const leaf = ctx.lookup(ref, PDFDict);
    assert.equal(leaf.get(PDFName.of("Type")), PDFName.of("Page"));
    assert.equal(leaf.get(PDFName.of("Parent")), pdf.catalog.get(PDFName.of("Pages")));
    assert.ok(leaf.get(PDFName.of("MediaBox")) !== undefined && leaf.get(PDFName.of("Resources")) !== undefined);
  }
  const p7 = ctx.lookup(kids[0], PDFDict), p0 = ctx.lookup(kids[1], PDFDict);
  assert.deepEqual(numbers(p7.lookup(PDFName.of("MediaBox"))), [0, 0, 400, 300]); // 할아버지 노드 B0 의 값
  assert.deepEqual(numbers(p7.lookup(PDFName.of("CropBox"))), [5, 5, 395, 295]);
  assert.equal(p7.lookup(PDFName.of("Rotate"), PDFNumber).asNumber(), 90); // 뿌리의 Rotate
  assert.deepEqual(numbers(p0.lookup(PDFName.of("MediaBox"))), [0, 0, 300, 400]);
  assert.equal(p0.get(PDFName.of("Rotate")), undefined); // 회전 0 은 키를 지운다
  // 가까운 노드(B)의 자원이 이긴다: Im7 은 2×2 그림(B0 의 가짜는 1×1 빨강)
  const im7 = p7.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Im7"));
  assert.equal((im7 as unknown as { dict: PDFDict }).dict.lookup(PDFName.of("Width"), PDFNumber).asNumber(), 2);
});

test("rebuildPages 회전: 원본(상속) 회전에 상태의 회전을 더한다", async () => {
  const pdf = await load((await richDoc()).bytes);
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 10 });
  state = rotatePages(state, ["a:0"], 90);
  state = rotatePages(state, ["a:7"], -90);
  state = rotatePages(state, ["a:8"], 90);
  const rebuilt = await rebuildPages(pdf, state, new Map());
  const rot = (i: number): number | undefined => pdf.context.lookup(rebuilt.kept[i], PDFDict).lookupMaybe(PDFName.of("Rotate"), PDFNumber)?.asNumber();
  assert.equal(rot(0), 90);
  assert.equal(rot(7), undefined); // 90 + 270 = 0
  assert.equal(rot(8), 180);
  assert.equal(rot(1), undefined);
});

test("rebuildPages 끼워 넣기·빈 쪽: 원본마다 copyPages 한 번, 빈 쪽은 크기·회전·빈 자원", async () => {
  const pdf = await load(readFixture("ko-nanumgothic.pdf"));
  const src = await load((await richDoc()).bytes);
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 });
  state = insertSource(state, { id: "b", name: "b.pdf", byteLength: 1, pageCount: 10 }, 1);
  state = { ...state, order: state.order.filter((id) => id === "a:0" || id === "b:6" || id === "b:2") };
  state = insertBlank(state, "a:0", { width: 300, height: 400 }, "blank-1");
  state = rotatePages(state, ["blank-1"], 90);
  const srcRefs = src.getPages().map((p) => p.ref);
  let calls = 0;
  const original = pdf.copyPages.bind(pdf);
  pdf.copyPages = async (doc, indices) => {
    calls++;
    assert.deepEqual(indices, [2, 6]); // 오름차순, 상태에 있는 쪽만
    return original(doc, indices);
  };
  const rebuilt = await rebuildPages(pdf, state, new Map([["b", src]]));
  assert.equal(calls, 1);
  assert.equal(rebuilt.kept.length, 4);
  assert.deepEqual(rebuilt.inserted, [rebuilt.kept[2], rebuilt.kept[3]]);
  assert.equal(rebuilt.placed.get("b")?.get(2), rebuilt.kept[2]);
  assert.deepEqual(rebuilt.sourcePageRefs.get("b"), srcRefs);
  const blank = pdf.context.lookup(rebuilt.kept[1], PDFDict);
  assert.deepEqual(numbers(blank.lookup(PDFName.of("MediaBox"))), [0, 0, 300, 400]);
  assert.equal(blank.lookup(PDFName.of("Rotate"), PDFNumber).asNumber(), 90);
  assert.equal(blank.get(PDFName.of("Contents")), undefined);
  assert.equal(blank.lookup(PDFName.of("Resources"), PDFDict).keys().length, 0);
  const b6 = pdf.context.lookup(rebuilt.kept[3], PDFDict);
  assert.equal(b6.lookup(PDFName.of("Rotate"), PDFNumber).asNumber(), 90); // 원본 쪽6 의 상속 회전
  assert.deepEqual(numbers(b6.lookup(PDFName.of("MediaBox"))), [0, 0, 400, 300]);
  assert.equal(b6.get(PDFName.of("Parent")), pdf.catalog.get(PDFName.of("Pages")));
});

test("rebuildPages: 원본 쪽 번호가 범위 밖이거나 같은 원본 쪽이 두 번이면 internal, 세션에 없는 원본이면 source-missing", async () => {
  const pdf = await load((await richDoc()).bytes);
  const s = keepOnly(10, [0, 1]);
  const twice: DocState = { ...s, order: ["a:0", "x"], pages: { ...s.pages, x: { kind: "source", id: "x", source: "a", sourceIndex: 0, rotation: 0 } } };
  await assert.rejects(rebuildPages(pdf, twice, new Map()), (e: unknown) => e instanceof EngineError && e.code === "internal");
  const out: DocState = { ...s, order: ["y"], pages: { y: { kind: "source", id: "y", source: "a", sourceIndex: 10, rotation: 0 } } };
  await assert.rejects(rebuildPages(pdf, out, new Map()), (e: unknown) => e instanceof EngineError && e.code === "internal");
  const missing: DocState = { ...s, order: ["z"], pages: { z: { kind: "source", id: "z", source: "q", sourceIndex: 0, rotation: 0 } } };
  await assert.rejects(rebuildPages(pdf, missing, new Map()), (e: unknown) => e instanceof EngineError && e.code === "source-missing");
  void ({} as PDFRef);
});
