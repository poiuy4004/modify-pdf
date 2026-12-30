import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { openDocument, type OpenedDocument } from "./open.ts";
import { LineShelf, pageWeight } from "./line-shelf.ts";
import { computeLines } from "./line-requests.ts";
import { PAGE_READ_LIMIT } from "./line-limits.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
async function opened(pages: readonly string[]): Promise<OpenedDocument> {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  return openDocument(await doc.save({ useObjectStreams: false }));
}

test("쪽 모형은 세션 전체에서 PAGE_READ_LIMIT 개까지 LRU 로 든다", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const lines = await shelf.of("a", await opened(Array.from({ length: PAGE_READ_LIMIT + 1 }, () => PAGE)));
  const first = await lines.page(0);
  assert.ok(first.model !== null);
  assert.equal(await lines.page(0), first, "같은 쪽은 같은 객체");
  for (let i = 1; i <= PAGE_READ_LIMIT; i++) await lines.page(i);
  assert.equal(shelf.held, PAGE_READ_LIMIT);
  const again = await lines.page(0);
  assert.notEqual(again, first, "가장 오래 쓰지 않은 첫 쪽은 놓였다가 새로 읽힌다");
  assert.equal(shelf.held, PAGE_READ_LIMIT);
  // 최근에 쓴 쪽은 남는다: 32 를 다시 읽으면 같은 객체
  const last = await lines.page(PAGE_READ_LIMIT);
  assert.equal(await lines.page(PAGE_READ_LIMIT), last);
  await assert.rejects(lines.page(PAGE_READ_LIMIT + 1), RangeError);
  await assert.rejects(lines.page(-1), RangeError);
});

test("쪽 모형은 무게(글자 + 찍기 + 자리 명령 + 내용 바이트 몫)로도 묶는다 — 혼자 넘는 쪽은 들되 다른 것은 놓는다", async () => {
  const light = PAGE;
  const heavy = `BT /F1 10 Tf 100 700 Td (${"A".repeat(400)}) Tj ET`;
  const doc = await opened([light, light, light, light, heavy]);
  const probe = await new LineShelf(nodeCMaps).of("p", doc);
  const w = pageWeight((await probe.page(0)).model);
  const hw = pageWeight((await probe.page(4)).model);
  assert.ok(w > 0 && hw > 3 * w, `${w} ${hw}`);

  const shelf = new LineShelf(nodeCMaps, { weightLimit: 3 * w });
  const lines = await shelf.of("a", doc);
  for (let i = 0; i < 4; i++) await lines.page(i);
  assert.equal(shelf.held, 3);
  assert.equal(shelf.weight, 3 * w);
  await lines.page(4);
  assert.equal(shelf.held, 1, "혼자 넘는 쪽만 남는다");
  assert.equal(shelf.weight, hw);
  await lines.page(0);
  assert.equal(shelf.held, 1, "가벼운 쪽을 들면 무거운 쪽을 놓는다");
  assert.equal(shelf.weight, w);
});

test("읽지 못하는 쪽은 model null, 무게 0 으로 든다", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const lines = await shelf.of("a", await opened(["BT /F1 10 Tf (A Tj ET"]));
  const v = await lines.page(0);
  assert.equal(v.model, null);
  assert.equal(shelf.held, 1);
  assert.equal(shelf.weight, 0);
});

test("drop 은 그 원본의 선반과 쪽만 놓고, clear 는 모두 놓는다", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const docA = await opened([PAGE, PAGE]);
  const a = await shelf.of("a", docA);
  const b = await shelf.of("b", await opened([PAGE]));
  await a.page(0);
  await a.page(1);
  const b0 = await b.page(0);
  assert.equal(shelf.held, 3);
  assert.equal(await shelf.of("a", docA), a, "같은 원본은 같은 선반");
  assert.equal(shelf.held, 3);
  shelf.drop("a");
  assert.equal(shelf.held, 1);
  assert.equal(shelf.peek("a"), undefined);
  assert.equal(await b.page(0), b0);
  // 같은 번호에 다른 원본(다시 연 문서)이 오면 앞 선반과 그 쪽을 놓고 새로 만든다
  const b2 = await shelf.of("b", await opened([PAGE]));
  assert.notEqual(b2, b);
  assert.equal(shelf.held, 0);
  await b2.page(0);
  shelf.clear();
  assert.equal(shelf.held, 0);
  assert.equal(shelf.peek("b"), undefined);
});

test("쪽 보기: 회전(상속)·주석 상자(정규화, 깨진 것은 건너뜀)·쪽 상자", async () => {
  const doc = await lineDoc([PAGE], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const ctx = doc.context;
  const { PDFName, PDFNumber } = await import("@cantoo/pdf-lib");
  const leaf = doc.getPage(0).node;
  leaf.set(PDFName.of("Rotate"), PDFNumber.of(-90));
  leaf.set(PDFName.of("CropBox"), ctx.obj([10, 20, 300, 400]));
  leaf.set(PDFName.of("Annots"), ctx.obj([
    ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [200, 300, 100, 250] })),
    ctx.obj({ Type: "Annot", Rect: [1, 2, 3] }),
    ctx.obj({ Type: "Annot", Rect: [1, 2, 3, "x"] }),
    ctx.obj({ Type: "Annot" }),
    PDFNumber.of(5),
  ]));
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(await doc.save({ useObjectStreams: false })));
  const v = await lines.page(0);
  assert.equal(v.rotation, 270);
  assert.deepEqual(v.annots, [[100, 250, 200, 300]]);
  assert.deepEqual(v.model!.deps.bounds, [10, 20, 300, 400]);
  assert.equal(v.model!.deps.rotate, 270);
});

test("선반의 문서는 요청을 몇 번 해도 고치지 않는다(save 바이트가 처음과 같다)", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const lines = await shelf.of("a", await opened([PAGE, PAGE]));
  const before = await lines.doc.save({ useObjectStreams: false });
  const view = await lines.page(0);
  const print = view.model!.lines[0]!.print;
  await lines.builder.finish();
  for (const text of ["ACA", "AWWA", "", "A"]) {
    const { result } = await computeLines(lines, 0, [{ line: 0, print, text }, { line: 2, print: view.model!.lines[2]!.print, text: "C" }]);
    assert.ok(result !== null);
  }
  await lines.page(1);
  const after = await lines.doc.save({ useObjectStreams: false });
  assert.deepEqual(after, before);
});

test("집합과 쪽 읽기는 같은 리더 하나다(찍힌 글자가 인정된다)", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const lines = await shelf.of("a", await opened([PAGE]));
  const view = await lines.page(0);
  await lines.builder.finish();
  const g = view.model!.read.glyphs[0]!;
  assert.equal(lines.builder.set.holds(g.font, g.unit), true);
  assert.equal(view.model!.deps.set, lines.builder.set);
});

test("duplicate(i) 는 page(i).duplicate 와 같고 쪽 모형을 들지 않는다(스펙 9.2 성능 후속)", async () => {
  const doc = await lineDoc([PAGE, PAGE, PAGE], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
  kids.set(2, kids.get(1));
  for (const [name, d, want] of [["dup", doc, [false, true, true]]] as const) {
    const shelf = new LineShelf(nodeCMaps);
    const lines = await shelf.of(name, await openDocument(await d.save({ useObjectStreams: false })));
    assert.deepEqual(want.map((_, i) => lines.duplicate(i)), want, name);
    assert.equal(shelf.held, 0, name);
    for (let i = 0; i < want.length; i++) assert.equal((await lines.page(i)).duplicate, lines.duplicate(i), `${name} ${i}`);
    assert.throws(() => lines.duplicate(want.length), RangeError);
    assert.throws(() => lines.duplicate(-1), RangeError);
  }
});
