import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef } from "@cantoo/pdf-lib";
import { readPageContent, writePageContent } from "./page-content.ts";
import { applyPatches } from "./line-patch.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (u: Uint8Array) => String.fromCharCode(...u);
const reopen = async (doc: PDFDocument) => PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
const leafOf = (doc: PDFDocument, i: number) => doc.getPage(i).node;
const refsOf = (doc: PDFDocument, i: number) => (leafOf(doc, i).get(PDFName.of("Contents")) as PDFArray).asArray() as PDFRef[];

test("여러 스트림을 \\n 으로 이어 하나로 읽는다(압축된 것도)", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["q 1 0 0 1 0 0 cm", "BT ET", "Q"], compress: true }] }));
  const c = readPageContent(doc.context, leafOf(doc, 0))!;
  assert.equal(text(c.bytes), "q 1 0 0 1 0 0 cm\nBT ET\nQ\n");
  assert.deepEqual(c.parts.map((p) => text(c.bytes.subarray(p.start, p.end))), ["q 1 0 0 1 0 0 cm", "BT ET", "Q"]);
});

test("패치가 닿은 스트림만 새 스트림이 되고, 다시 읽으면 패치한 바이트와 같다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["0 g", "BT (AB) Tj ET", "1 g"] }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const old = refsOf(doc, 0);
  const at = text(before.bytes).indexOf("AB");
  const patches = [{ start: at, end: at + 1, bytes: b("X") }];
  const dropped = writePageContent(doc.context, leafOf(doc, 0), before, patches);
  const now = refsOf(doc, 0);
  assert.equal(now[0], old[0]);
  assert.notEqual(now[1], old[1]);
  assert.equal(now[2], old[2]);
  assert.deepEqual(dropped, [old[1]]);
  assert.deepEqual(readPageContent(doc.context, leafOf(doc, 0))!.bytes, applyPatches(before.bytes, patches));
  const again = await reopen(doc);
  assert.equal(text(readPageContent(again.context, leafOf(again, 0))!.bytes), "0 g\nBT (XB) Tj ET\n1 g\n");
});

test("경계를 넘는 패치는 닿은 스트림들을 하나로 합친다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["BT (A", "B) Tj ET", "Q"] }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const at = text(before.bytes).indexOf("A");
  const patches = [{ start: at, end: at + 3, bytes: b("XY") }]; // "A\nB" → "XY"
  writePageContent(doc.context, leafOf(doc, 0), before, patches);
  assert.equal(refsOf(doc, 0).length, 2);
  assert.equal(text(readPageContent(doc.context, leafOf(doc, 0))!.bytes), "BT (XY) Tj ET\nQ\n");
});

test("함께 쓰는 스트림: 다른 쪽은 바뀌지 않는다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: "BT (AB) Tj ET" }, { content: "0 g" }] });
  leafOf(doc, 1).set(PDFName.of("Contents"), leafOf(doc, 0).get(PDFName.of("Contents"))!); // 두 쪽이 같은 배열·같은 스트림
  const loaded = await reopen(doc);
  const before = readPageContent(loaded.context, leafOf(loaded, 0))!;
  const at = text(before.bytes).indexOf("A");
  writePageContent(loaded.context, leafOf(loaded, 0), before, [{ start: at, end: at + 1, bytes: b("X") }]);
  const saved = await reopen(loaded);
  assert.equal(text(readPageContent(saved.context, leafOf(saved, 0))!.bytes), "BT (XB) Tj ET\n");
  assert.equal(text(readPageContent(saved.context, leafOf(saved, 1))!.bytes), "BT (AB) Tj ET\n");
});

test("패치가 없으면 쪽을 건드리지 않는다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: "0 g" }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const raw = leafOf(doc, 0).get(PDFName.of("Contents"));
  assert.deepEqual(writePageContent(doc.context, leafOf(doc, 0), before, []), []);
  assert.equal(leafOf(doc, 0).get(PDFName.of("Contents")), raw);
});

test("/Contents 가 스트림 하나(참조)여도, 간접 배열이어도 읽고 쓰며 원본 객체를 고치지 않는다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: "BT (AB) Tj ET" }, { content: ["0 g", "BT (CD) Tj ET"] }] });
  const single = refsOf(doc, 0)[0]!;
  leafOf(doc, 0).set(PDFName.of("Contents"), single);
  const arrayRef = doc.context.register(doc.context.obj(refsOf(doc, 1)));
  leafOf(doc, 1).set(PDFName.of("Contents"), arrayRef);
  const loaded = await reopen(doc);
  const ctx = loaded.context;
  const s0 = leafOf(loaded, 0).get(PDFName.of("Contents")) as PDFRef;
  const oldStream = text((ctx.lookup(s0) as PDFRawStream).contents);
  const c0 = readPageContent(ctx, leafOf(loaded, 0))!;
  assert.equal(text(c0.bytes), "BT (AB) Tj ET\n");
  assert.deepEqual(writePageContent(ctx, leafOf(loaded, 0), c0, [{ start: 4, end: 5, bytes: b("Z") }]), [s0]);
  assert.equal(text((ctx.lookup(s0) as PDFRawStream).contents), oldStream);
  assert.equal(text(readPageContent(ctx, leafOf(loaded, 0))!.bytes), "BT (ZB) Tj ET\n");

  const a1 = leafOf(loaded, 1).get(PDFName.of("Contents")) as PDFRef;
  const oldArray = (ctx.lookup(a1) as PDFArray).asArray().map(String);
  const c1 = readPageContent(ctx, leafOf(loaded, 1))!;
  const at = text(c1.bytes).indexOf("CD");
  writePageContent(ctx, leafOf(loaded, 1), c1, [{ start: at, end: at, bytes: b("+") }]);
  assert.deepEqual((ctx.lookup(a1) as PDFArray).asArray().map(String), oldArray); // 원본 배열은 그대로
  assert.ok(leafOf(loaded, 1).get(PDFName.of("Contents")) instanceof PDFArray); // 쪽에는 새 배열
  const saved = await reopen(loaded);
  assert.equal(text(readPageContent(saved.context, leafOf(saved, 1))!.bytes), "0 g\nBT (+CD) Tj ET\n");
});

test("이음 바이트·경계 자리의 패치: 끼워 넣기는 자리대로, 이음을 고치면 두 부분을 합친다", async () => {
  const make = async () => reopen(await buildSynthetic({ pages: [{ content: ["0 g", "1 g", "2 g"] }] }));
  // 부분 0 의 끝(이음 앞)에 끼워 넣기 → 부분 0 만, 부분 1 의 시작에 끼워 넣기 → 부분 1 만
  for (const [at, changed] of [[3, 0], [4, 1]] as const) {
    const doc = await make();
    const before = readPageContent(doc.context, leafOf(doc, 0))!;
    const old = refsOf(doc, 0);
    const patches = [{ start: at, end: at, bytes: b(" q") }];
    writePageContent(doc.context, leafOf(doc, 0), before, patches);
    const now = refsOf(doc, 0);
    assert.equal(now.length, 3);
    for (let k = 0; k < 3; k++) assert.equal(now[k] === old[k], k !== changed, `at=${at} k=${k}`);
    assert.deepEqual(readPageContent(doc.context, leafOf(doc, 0))!.bytes, applyPatches(before.bytes, patches));
  }
  // 이음 바이트 하나를 공백으로 → 부분 0·1 이 하나로
  const doc = await make();
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const old = refsOf(doc, 0);
  const patches = [{ start: 3, end: 4, bytes: b(" ") }];
  assert.deepEqual(writePageContent(doc.context, leafOf(doc, 0), before, patches), [old[0], old[1]]);
  assert.equal(refsOf(doc, 0).length, 2);
  assert.equal(refsOf(doc, 0)[1], old[2]);
  assert.equal(text(readPageContent(doc.context, leafOf(doc, 0))!.bytes), "0 g 1 g\n2 g\n");
});

test("한 부분에 여러 패치, 떨어진 부분 둘 — 새 스트림은 부분마다 하나", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["(ab) Tj", "q", "(cd) Tj"] }] }));
  const before = readPageContent(doc.context, leafOf(doc, 0))!;
  const old = refsOf(doc, 0);
  const s = text(before.bytes);
  const patches = [
    { start: s.indexOf("d"), end: s.indexOf("d") + 1, bytes: b("D") },
    { start: 1, end: 2, bytes: b("A") },
    { start: 2, end: 3, bytes: b("B") },
  ];
  const dropped = writePageContent(doc.context, leafOf(doc, 0), before, patches);
  assert.deepEqual(dropped, [old[0], old[2]]);
  const now = refsOf(doc, 0);
  assert.equal(now[1], old[1]);
  assert.deepEqual(readPageContent(doc.context, leafOf(doc, 0))!.bytes, applyPatches(before.bytes, patches));
});

test("범위를 벗어나거나 마지막 이음 바이트를 고치는 패치는 RangeError 이고 쪽도 문서의 객체도 그대로다", async () => {
  const doc = await reopen(await buildSynthetic({ pages: [{ content: ["0 g", "1 g"] }] }));
  const ctx = doc.context;
  const before = readPageContent(ctx, leafOf(doc, 0))!;
  const raw = leafOf(doc, 0).get(PDFName.of("Contents"));
  const largest = ctx.largestObjectNumber;
  const count = ctx.enumerateIndirectObjects().length;
  const x = b("x");
  const cases = [
    [{ start: 7, end: 8, bytes: x }],
    [{ start: 2, end: 99, bytes: x }],
    [{ start: 1, end: 3, bytes: x }, { start: 2, end: 3, bytes: x }],
    [{ start: 2, end: 1, bytes: x }],
    // 앞 부분의 패치는 맞고 뒤 부분에서 겹침 — 앞 부분의 새 스트림도 등록되지 않아야 한다
    [{ start: 0, end: 1, bytes: x }, { start: 4, end: 6, bytes: x }, { start: 5, end: 6, bytes: x }],
  ];
  for (const patches of cases) {
    assert.throws(() => writePageContent(ctx, leafOf(doc, 0), before, patches), RangeError, JSON.stringify(patches));
    assert.equal(leafOf(doc, 0).get(PDFName.of("Contents")), raw);
    assert.equal(ctx.largestObjectNumber, largest);
    assert.equal(ctx.enumerateIndirectObjects().length, count);
  }
});

test("내용이 없으면 빈 내용, 풀 수 없으면 null, 스트림이 아닌 원소는 건너뛴다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: "0 g" }, { content: "1 g" }, { content: ["2 g", "3 g"] }] });
  const ctx = doc.context;
  leafOf(doc, 0).delete(PDFName.of("Contents"));
  const bad = ctx.register(ctx.stream(b("not zlib"), { Filter: "FlateDecode" }));
  leafOf(doc, 1).set(PDFName.of("Contents"), bad);
  const two = refsOf(doc, 2);
  leafOf(doc, 2).set(PDFName.of("Contents"), ctx.obj([two[0]!, 7, two[1]!]));
  const loaded = await reopen(doc);
  const empty = readPageContent(loaded.context, leafOf(loaded, 0))!;
  assert.equal(empty.bytes.length, 0);
  assert.deepEqual(empty.parts, []);
  assert.equal(readPageContent(loaded.context, leafOf(loaded, 1)), null);
  const mixed = readPageContent(loaded.context, leafOf(loaded, 2))!;
  assert.equal(text(mixed.bytes), "2 g\n3 g\n");
  assert.equal(mixed.parts.length, 2);
});
