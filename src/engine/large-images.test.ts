import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFNumber, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { largeImagePages } from "./large-images.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import type { SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const XOBJECT = PDFName.of("XObject");
const RESOURCES = PDFName.of("Resources");

/** 쪽 pageIndex 의 /Resources 에서 이름 사슬(폼 → 폼 → … → 대상)을 따라간 XObject 스트림 */
function xobjectAt(pdf: PDFDocument, pageIndex: number, path: readonly string[]): PDFStream {
  let resources = pdf.getPage(pageIndex).node.lookup(RESOURCES);
  let found: PDFObject | undefined;
  for (const name of path) {
    assert.ok(resources instanceof PDFDict);
    const xobjects = resources.lookup(XOBJECT);
    assert.ok(xobjects instanceof PDFDict);
    found = xobjects.lookup(PDFName.of(name));
    assert.ok(found instanceof PDFStream);
    resources = found.dict.lookup(RESOURCES);
  }
  assert.ok(found instanceof PDFStream);
  return found;
}

/** 합성 문서를 만들고 그림 하나의 /Width·/Height 를 바꿔 저장한 뒤 엔진으로 연다 */
async function openWith(
  spec: SyntheticSpec,
  target: { page: number; path: readonly string[] },
  width: PDFObject,
  height: PDFObject,
): Promise<OpenedDocument> {
  const pdf = await buildSynthetic(spec);
  const image = xobjectAt(pdf, target.page, target.path);
  image.dict.set(PDFName.of("Width"), width);
  image.dict.set(PDFName.of("Height"), height);
  return openDocument(await pdf.save({ useObjectStreams: false }));
}

const BIG_W = PDFNumber.of(5000);
const BIG_H = PDFNumber.of(4000); // 2,000만 화소
const LIMIT_16M = 16_000_000;
const LIMIT_25M = 25_000_000;

test("largeImagePages: 큰 그림을 쓰는 쪽만(쪽 번호 0부터) 고르고, 한도 아래면 빈 배열", async () => {
  const doc = await openWith(
    {
      pages: [{ content: "q /Small Do Q", uses: ["Small"] }, { content: "q /Big Do Q", uses: ["Big"] }, { content: "" }],
      xobjects: { Small: { kind: "image" }, Big: { kind: "image" } },
    },
    { page: 1, path: ["Big"] },
    BIG_W,
    BIG_H,
  );
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), [1]);
  assert.deepEqual(largeImagePages(doc, LIMIT_25M), []);
});

test("largeImagePages: 큰 그림이 있어도 어느 쪽도 쓰지 않으면 빈 배열", async () => {
  const pdf = await buildSynthetic({ pages: [{ content: "" }], xobjects: { Big: { kind: "image" } } });
  // 쪽에 걸지 않은 그림을 크게 만든다(간접 객체로는 남는다)
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream && obj.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image")) {
      obj.dict.set(PDFName.of("Width"), BIG_W);
      obj.dict.set(PDFName.of("Height"), BIG_H);
    }
  }
  const doc = await openDocument(await pdf.save({ useObjectStreams: false }));
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), []);
});

test("largeImagePages: 양식 XObject 안(깊이 2)에서 쓰는 쪽도 포함한다", async () => {
  const doc = await openWith(
    {
      pages: [{ content: "", uses: ["F1"] }, { content: "" }],
      xobjects: {
        F1: { kind: "form", content: "/F2 Do", uses: ["F2"] },
        F2: { kind: "form", content: "/Big Do", uses: ["Big"] },
        Big: { kind: "image" },
      },
    },
    { page: 0, path: ["F1", "F2", "Big"] },
    BIG_W,
    BIG_H,
  );
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), [0]);
});

test("largeImagePages: 깊이 3 의 양식까지는 보고, 그보다 깊어 다 보지 못하면 null", async () => {
  const depth3 = await openWith(
    {
      pages: [{ content: "", uses: ["F1"] }],
      xobjects: {
        F1: { kind: "form", content: "", uses: ["F2"] },
        F2: { kind: "form", content: "", uses: ["F3"] },
        F3: { kind: "form", content: "", uses: ["Big"] },
        Big: { kind: "image" },
      },
    },
    { page: 0, path: ["F1", "F2", "F3", "Big"] },
    BIG_W,
    BIG_H,
  );
  assert.deepEqual(largeImagePages(depth3, LIMIT_16M), [0]);

  const depth4 = await openWith(
    {
      pages: [{ content: "", uses: ["F1"] }],
      xobjects: {
        F1: { kind: "form", content: "", uses: ["F2"] },
        F2: { kind: "form", content: "", uses: ["F3"] },
        F3: { kind: "form", content: "", uses: ["F4"] },
        F4: { kind: "form", content: "", uses: ["Big"] },
        Big: { kind: "image" },
      },
    },
    { page: 0, path: ["F1", "F2", "F3", "F4", "Big"] },
    BIG_W,
    BIG_H,
  );
  assert.equal(largeImagePages(depth4, LIMIT_16M), null);
});

test("largeImagePages: 같은 그림을 두 쪽이 쓰면 둘 다", async () => {
  const doc = await openWith(
    {
      pages: [{ content: "", uses: ["Big"] }, { content: "", uses: ["Big"] }, { content: "" }],
      xobjects: { Big: { kind: "image" } },
    },
    { page: 0, path: ["Big"] },
    BIG_W,
    BIG_H,
  );
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), [0, 1]);
});

test("largeImagePages: 서로를 가리키는 양식(순환)도 끝난다", async () => {
  const doc = await openWith(
    {
      pages: [{ content: "", uses: ["FA"] }, { content: "", uses: ["Big"] }],
      xobjects: {
        FA: { kind: "form", content: "/FB Do", uses: ["FB"] },
        FB: { kind: "form", content: "/FA Do", uses: ["FA"] },
        Big: { kind: "image" },
      },
    },
    { page: 1, path: ["Big"] },
    BIG_W,
    BIG_H,
  );
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), [1]);
});

test("largeImagePages: /Width 가 수가 아니면 넘지 않은 것으로 본다", async () => {
  const doc = await openWith(
    { pages: [{ content: "", uses: ["Big"] }], xobjects: { Big: { kind: "image" } } },
    { page: 0, path: ["Big"] },
    PDFString.of("5000"),
    BIG_H,
  );
  assert.deepEqual(largeImagePages(doc, LIMIT_16M), []);
});

test("largeImagePages: 시간 한도를 넘기면(한도 0, 시계가 흐름) 큰 그림이 있는 문서는 null", async () => {
  const doc = await openWith(
    { pages: [{ content: "", uses: ["Big"] }], xobjects: { Big: { kind: "image" } } },
    { page: 0, path: ["Big"] },
    BIG_W,
    BIG_H,
  );
  let t = 0;
  assert.equal(largeImagePages(doc, LIMIT_16M, { now: () => t++, timeLimitMs: 0 }), null);
});

/** 그림 하나의 크기 항목을 entries 로 바꾼다(null 이면 지운다) */
async function openWithEntries(entries: Record<string, PDFObject | null>): Promise<OpenedDocument> {
  const pdf = await buildSynthetic({ pages: [{ content: "", uses: ["Big"] }], xobjects: { Big: { kind: "image" } } });
  const image = xobjectAt(pdf, 0, ["Big"]);
  for (const [key, value] of Object.entries(entries)) {
    if (value === null) image.dict.delete(PDFName.of(key));
    else image.dict.set(PDFName.of(key), value);
  }
  return openDocument(await pdf.save({ useObjectStreams: false }));
}

test("largeImagePages: PDF.js 처럼 /W·/H 약어도 읽고, 둘 다 있으면 약어가 먼저다", async () => {
  const abbreviated = await openWithEntries({ Width: null, Height: null, W: BIG_W, H: BIG_H });
  assert.deepEqual(largeImagePages(abbreviated, LIMIT_16M), [0]);
  // PDF.js 의 dict.get("W", "Width") 는 /W 가 있으면 /Width 를 보지 않는다
  const abbreviationWins = await openWithEntries({ Width: BIG_W, Height: BIG_H, W: PDFNumber.of(10), H: PDFNumber.of(10) });
  assert.deepEqual(largeImagePages(abbreviationWins, LIMIT_16M), []);
  const mixed = await openWithEntries({ Width: null, W: BIG_W, Height: BIG_H });
  assert.deepEqual(largeImagePages(mixed, LIMIT_16M), [0]);
});

test("largeImagePages: 너비·높이 부호는 PDF.js 와 같이 곱으로만 본다(둘 다 음수면 넘음, 하나만 음수·0 이면 안 넘음)", async () => {
  const bothNegative = await openWithEntries({ Width: PDFNumber.of(-5000), Height: PDFNumber.of(-4000) });
  assert.deepEqual(largeImagePages(bothNegative, LIMIT_16M), [0]);
  const oneNegative = await openWithEntries({ Width: PDFNumber.of(-5000), Height: BIG_H });
  assert.deepEqual(largeImagePages(oneNegative, LIMIT_16M), []);
  const zero = await openWithEntries({ Width: PDFNumber.of(0), Height: BIG_H });
  assert.deepEqual(largeImagePages(zero, LIMIT_16M), []);
});
