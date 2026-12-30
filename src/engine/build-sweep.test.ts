import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { hollowStrayPages, reachableFrom, sweepUnreachable, SWEEP_MAX_OBJECTS } from "./build-sweep.ts";
import { EngineError } from "./errors.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import { readFixture } from "./test-support/fixtures.ts";

const isUnsafe = (e: unknown): boolean => e instanceof EngineError && e.code === "unsafe-limit" && e.message === "결과 파일을 안전하게 만들지 못했습니다";

test("SWEEP_MAX_OBJECTS 기본값은 5,000,000", () => {
  assert.equal(SWEEP_MAX_OBJECTS, 5_000_000);
});

test("hollowStrayPages: 목록에 없는 쪽 객체는 /Type 만 남고, 목록에 있는 쪽은 그대로다", async () => {
  const doc = await PDFDocument.load((await richDoc()).bytes, { updateMetadata: false });
  const pages = doc.getPages();
  const kept = [pages[0]?.ref, pages[5]?.ref] as PDFRef[];
  const before = pages[5]?.node.keys().length;
  assert.equal(hollowStrayPages(doc, kept), 8);
  for (const [i, p] of pages.entries()) {
    const node = doc.context.lookup(p.ref, PDFDict);
    if (i === 0 || i === 5) continue;
    assert.deepEqual(node.keys().map((k) => k.asString()), ["/Type"], `쪽 ${i}`);
    assert.equal(node.get(PDFName.of("Type")), PDFName.of("Page"));
  }
  assert.equal(doc.context.lookup(pages[5]?.ref, PDFDict).keys().length, before);
  assert.ok(doc.context.lookup(pages[0]?.ref, PDFDict).get(PDFName.of("Contents")) !== undefined);
});

test("hollowStrayPages: /Type 이 없는 잎도 also 로 주면 껍데기가 된다", async () => {
  const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
  const ctx = doc.context;
  const stray = ctx.register(ctx.obj({ Contents: ctx.register(ctx.stream("BT ET")), MediaBox: [0, 0, 1, 1] }));
  const kept = doc.getPages().map((p) => p.ref);
  assert.equal(hollowStrayPages(doc, kept, [stray]), 1);
  assert.deepEqual(ctx.lookup(stray, PDFDict).keys().map((k) => k.asString()), ["/Type"]);
});

test("sweepUnreachable: 정상 문서 → 지운 수 ≥ 0, 다시 읽은 결과가 열리고 쪽 수가 같다", async () => {
  for (const name of ["ko-nanumgothic.pdf", "en-times.pdf"]) {
    const doc = await PDFDocument.load(readFixture(name), { updateMetadata: false });
    const count = doc.getPageCount();
    assert.ok(sweepUnreachable(doc) >= 0);
    const again = await PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
    assert.equal(again.getPageCount(), count, name);
  }
});

test("sweepUnreachable: 서로를 가리키는 닿지 않는 객체 둘(순환)은 둘 다 지워지고, 닿는 것은 남는다", async () => {
  const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
  const ctx = doc.context;
  const a = ctx.nextRef(), b = ctx.nextRef();
  ctx.assign(a, ctx.obj({ Next: b }));
  ctx.assign(b, ctx.obj({ Next: a }));
  const live = ctx.register(ctx.obj({ Keep: true }));
  doc.catalog.set(PDFName.of("Custom"), live);
  assert.ok(sweepUnreachable(doc) >= 2);
  assert.equal(ctx.lookup(a), undefined);
  assert.equal(ctx.lookup(b), undefined);
  assert.ok(ctx.lookup(live) instanceof PDFDict);
});

test("sweepUnreachable: 한도를 넘으면 아무것도 지우지 않고 저장 실패 오류", async () => {
  const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
  const before = doc.context.enumerateIndirectObjects().length;
  assert.throws(() => sweepUnreachable(doc, { maxObjects: 1 }), isUnsafe);
  assert.equal(doc.context.enumerateIndirectObjects().length, before);
});

test("reachableFrom: 아주 긴 사슬도 재귀 없이 훑는다(스택이 넘치지 않는다)", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  let next: PDFRef | null = null;
  for (let i = 0; i < 200_000; i++) next = ctx.register(next === null ? ctx.obj({}) : ctx.obj({ Next: next }));
  const reach = reachableFrom(ctx, [next as PDFRef]);
  assert.equal(reach.refs.size, 200_000);
});
