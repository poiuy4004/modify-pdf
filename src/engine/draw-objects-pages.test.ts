// 개체 써넣기(3단계 과제 5) — 쪽의 모양: 회전·보이는 영역(CropBox)·userUnit, 원래 내용이 남긴 그래픽 상태, 짝 없는 Q,
// 내용 스트림·자원 사전을 나눠 쓰는 쪽, 감쌀 수 없는 쪽, 스트림 경계가 토큰 한가운데인 쪽(덧붙임 A1 S3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, PDFNumber, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { Rotation } from "../core/coords.ts";
import { writePageObjects } from "./draw-objects.ts";
import { isEngineError } from "./errors.ts";
import { diffPixels, near, rasterPage } from "./test-support/pdfjs-raster.ts";
import type { Raster } from "./test-support/pdfjs-raster.ts";
import { BLUE, NOW, RED, WHITE, contentsOf, image, jpegOf, noAssets, open, pagesBytes, rawOf, rect, resourceNames, save, targetOf, writeOne } from "./test-support/object-docs.ts";

const N = (s: string) => PDFName.of(s);

/** 쪽 공간 사각형(x0,y0,x1,y1) 둘레 margin 화소를 뺀 나머지가 같은 화소 수 */
function outsideDiff(a: Raster, b: Raster, box: readonly [number, number, number, number], margin = 2): number {
  const p = [a.pixelOf(box[0], box[1]), a.pixelOf(box[2], box[3])];
  const [x0, x1] = [Math.min(p[0]![0], p[1]![0]) - margin, Math.max(p[0]![0], p[1]![0]) + margin];
  const [y0, y1] = [Math.min(p[0]![1], p[1]![1]) - margin, Math.max(p[0]![1], p[1]![1]) + margin];
  return diffPixels(a, b, (px, py) => px >= x0 && px <= x1 && py >= y0 && py <= y1);
}

test("보이는 영역이 원점에서 시작하지 않는 쪽: box [50 50 662 842] 에 {cx:10,cy:10} → PDF (60,60) 에 그려진다", async () => {
  const prepare = (doc: PDFDocument) => {
    const leaf = doc.getPages()[0]!.node;
    leaf.set(N("MediaBox"), doc.context.obj([0, 0, 700, 900]));
    leaf.set(N("CropBox"), doc.context.obj([50, 50, 662, 842]));
  };
  const { bytes } = await writeOne(await pagesBytes([""]), [rect({ cx: 10, cy: 10, w: 10, h: 10 })], noAssets, { box: [50, 50, 662, 842] }, prepare);
  const r = await rasterPage(bytes);
  assert.equal(r.width, 612);
  assert.ok(near(r.at(60, 60), RED), String(r.at(60, 60)));
  assert.ok(near(r.at(60, 70), WHITE));
  assert.ok(near(r.at(70, 60), WHITE));
});

for (const rotation of [90, 180, 270] as const) {
  test(`돌린 쪽(/Rotate ${rotation}): 개체는 돌리기 전 쪽 공간 그대로 — 화면에서 쪽과 함께 돈다`, async () => {
    const obj = rect({ cx: 50, cy: 150, w: 30, h: 10 });
    const prepare = (doc: PDFDocument) => doc.getPages()[0]!.node.set(N("Rotate"), PDFNumber.of(rotation));
    const { bytes } = await writeOne(await pagesBytes([""]), [obj], noAssets, { rotation: rotation as Rotation }, prepare);
    const r = await rasterPage(bytes);
    assert.ok(near(r.at(50, 150), RED));
    assert.ok(near(r.at(60, 150), RED), "긴 변은 쪽 공간 x 방향");
    assert.ok(near(r.at(50, 158), WHITE));
    assert.ok(near(r.at(150, 50), WHITE));
  });
}

test("userUnit 2 인 쪽: 쪽 공간 단위 그대로 쓴다(뷰어가 배율을 건다)", async () => {
  const prepare = (doc: PDFDocument) => doc.getPages()[0]!.node.set(N("UserUnit"), PDFNumber.of(2));
  const { bytes } = await writeOne(await pagesBytes([""]), [rect({ cx: 50, cy: 50, w: 20, h: 20 })], noAssets, { userUnit: 2 }, prepare);
  const r = await rasterPage(bytes);
  assert.ok(near(r.at(50, 50), RED));
  assert.ok(near(r.at(65, 50), WHITE));
});

test("원래 내용이 cm·잘라내기·색을 남기고 끝나는 쪽 → 개체는 제자리·제 색, 영역 밖은 원본과 같다", async () => {
  const content = "2 0 0 2 0 0 cm 0 0 50 50 re W n 0 0 1 rg 0 0 40 40 re f 0 1 0 RG 9 w";
  const src = await pagesBytes([content]);
  const box = [140, 140, 180, 160] as const;
  const { bytes } = await writeOne(src, [rect({ cx: 160, cy: 150 }, { stroke: null })]);
  const [a, b] = [await rasterPage(src), await rasterPage(bytes)];
  assert.ok(near(a.at(160, 150), WHITE));
  assert.ok(near(b.at(160, 150), RED), String(b.at(160, 150)));
  assert.ok(near(b.at(50, 50), BLUE));
  assert.equal(outsideDiff(a, b, box), 0);
});

test("짝 없는 Q 가 있는 쪽 → 그 스트림만 사본, 그림은 원래 내용 + 사각형", async () => {
  const src = await pagesBytes([["0 0 1 rg 0 0 50 50 re f", "Q 0 1 0 rg 0 60 40 40 re f Q"]]);
  const orig = await open(src);
  const before = contentsOf(orig, 0);
  const { bytes } = await writeOne(src, [rect({ cx: 150, cy: 150 })]);
  const doc = await open(bytes);
  const after = contentsOf(doc, 0);
  assert.equal(after.length, 4);
  assert.deepEqual(after[1], before[0]);
  assert.notDeepEqual(after[2], before[1]);
  const [a, b] = [await rasterPage(src), await rasterPage(bytes)];
  assert.ok(near(b.at(150, 150), RED));
  assert.equal(outsideDiff(a, b, [130, 140, 170, 160]), 0);
});

test("원래 내용 스트림 객체(번호·바이트)는 그대로이고 /Contents 는 [q, …원래, 꼬리]", async () => {
  const src = await pagesBytes([["0 0 1 rg 0 0 50 50 re f", "1 0 0 rg 60 60 10 10 re f"]]);
  const orig = await open(src);
  const before = contentsOf(orig, 0);
  const raws = before.map((r) => rawOf(orig, r));
  const { bytes } = await writeOne(src, [rect({ cx: 150, cy: 30 })], noAssets, { box: [0, 0, 200, 200] });
  const doc = await open(bytes);
  const after = contentsOf(doc, 0);
  assert.equal(after.length, 4);
  assert.deepEqual(after.slice(1, 3), before);
  assert.deepEqual(after.slice(1, 3).map((r) => rawOf(doc, r)), raws);
  const tail = Buffer.from((doc.context.lookup(after[3] as never) as PDFRawStream).contents).toString("latin1");
  assert.match(tail, /^\nQ\nq 1 0 0 1 150 30 cm 1 0 0 rg -20 -10 40 20 re f Q\n$/);
});

test("box 가 원점이 아니면 꼬리 본문 첫 줄에 쪽 공간 → PDF 옮김", async () => {
  const prepare = (doc: PDFDocument) => doc.getPages()[0]!.node.set(N("CropBox"), doc.context.obj([10.5, 20, 200, 200]));
  const { bytes } = await writeOne(await pagesBytes([""]), [rect({})], noAssets, { box: [10.5, 20, 200, 200] }, prepare);
  const doc = await open(bytes);
  const after = contentsOf(doc, 0);
  const tail = Buffer.from((doc.context.lookup(after[after.length - 1] as never) as PDFRawStream).contents).toString("latin1");
  assert.ok(tail.startsWith("\nQ\n1 0 0 1 10.5 20 cm\nq "), JSON.stringify(tail));
});

test("두 쪽이 한 /Resources·한 내용 스트림을 나눠 쓸 때 1쪽에만 개체 → 2쪽은 그대로(자원 이름·내용·그림)", async () => {
  const src = await pagesBytes(["0 0 1 rg 0 0 50 50 re f", ""], { sharedResources: true });
  const shared = await open(src);
  shared.getPages()[1]!.node.set(N("Contents"), shared.getPages()[0]!.node.get(N("Contents"))!);
  const base = await save(shared);
  const doc = await open(base);
  const before2 = contentsOf(doc, 1);
  const images = new Map([["img-1", jpegOf("#ff0000")]]);
  await writePageObjects(doc, [targetOf(doc, 0, [rect({}, { opacity: 0.5 }), image("img-1", { cx: 150, cy: 150 })])], { ...noAssets, images }, NOW);
  assert.deepEqual(resourceNames(doc, 0, "ExtGState"), ["MPGs0"]);
  assert.deepEqual(resourceNames(doc, 0, "XObject"), ["MPIm0"]);
  assert.deepEqual(resourceNames(doc, 1, "ExtGState"), []);
  assert.deepEqual(resourceNames(doc, 1, "XObject"), []);
  assert.deepEqual(contentsOf(doc, 1), before2);
  const out = await save(doc);
  assert.equal(diffPixels(await rasterPage(base, 2), await rasterPage(out, 2)), 0);
  assert.ok(near((await rasterPage(out, 1)).at(150, 150), RED, 24));
});

test("감쌀 수 없는 쪽(풀 수 없는 필터의 내용) → content-unwrappable", async () => {
  const prepare = (doc: PDFDocument) => {
    const [ref] = contentsOf(doc, 0);
    (doc.context.lookup(ref as never) as PDFRawStream).dict.set(N("Filter"), N("NoSuchDecode"));
  };
  await assert.rejects(writeOne(await pagesBytes(["0 0 1 rg"]), [rect({})], noAssets, {}, prepare), (e) => isEngineError(e) && e.code === "content-unwrappable");
});

test("스트림 경계가 토큰 한가운데인 쪽 → 이어 붙여 세어 감싼다, 영역 밖은 원본과 같다", async () => {
  const src = await pagesBytes([["/Span <</MCID ", "0 >>BDC 0 0 1 rg 0 0 50 50 re f EMC"]]);
  const { bytes } = await writeOne(src, [rect({ cx: 150, cy: 150 })]);
  const [a, b] = [await rasterPage(src), await rasterPage(bytes)];
  assert.ok(near(b.at(150, 150), RED));
  assert.ok(near(b.at(25, 25), BLUE));
  assert.equal(outsideDiff(a, b, [130, 140, 170, 160]), 0);
});

test("여러 쪽: 개체가 있는 쪽만 센다", async () => {
  const doc = await open(await pagesBytes(["", "", ""]));
  const report = await writePageObjects(doc, [targetOf(doc, 0, [rect({})]), targetOf(doc, 1, []), targetOf(doc, 2, [rect({}), rect({ cx: 20 })])], noAssets, NOW);
  assert.deepEqual(report, { pages: 2, objects: 3, fallbackChars: 0, missingChars: 0 });
  assert.equal(contentsOf(doc, 1).length, 1);
});

// ── 수정 1회차 C1: 원래 내용이 열어 둔 채 끝나는 쪽 — 넣은 사각형이 보이고 영역 밖 화소는 원본과 같다 ──

/** 꺼진 층(/OCProperties /D /OFF) oc1 과 켜진 층 on1 을 가진 한 쪽 문서 */
async function layeredBytes(content: string): Promise<Uint8Array> {
  const doc = await open(await pagesBytes([content]));
  const c = doc.context;
  const off = c.register(c.obj({ Type: "OCG", Name: "off" }));
  const on = c.register(c.obj({ Type: "OCG", Name: "on" }));
  doc.catalog.set(N("OCProperties"), c.obj({ OCGs: [off, on], D: { OFF: [off], Order: [off, on] } }));
  doc.getPages()[0]!.node.set(N("Resources"), c.obj({ Properties: { oc1: off, on1: on } }));
  return save(doc);
}

const GREEN: [number, number, number] = [0, 255, 0];

for (const [label, content, hidden] of [
  ["꺼진 층 BDC 가 열린 채", "0 0 1 rg 0 0 40 40 re f /OC /oc1 BDC 0 1 0 rg 0 50 40 40 re f", true],
  ["켜진 층 BDC 안에 꺼진 층 BDC", "0 0 1 rg 0 0 40 40 re f /OC /on1 BDC /OC /oc1 BDC 0 1 0 rg 0 50 40 40 re f", true],
  ["구조 요소 MCID BDC 두 겹이 열린 채", "/P <</MCID 0>> BDC /Span <</MCID 1>> BDC 0 0 1 rg 0 0 40 40 re f 0 1 0 rg 0 50 40 40 re f", false],
  ["q 와 꺼진 층 BDC 가 엇갈림(q BDC Q)", "q 0 0 1 rg 0 0 40 40 re f /OC /oc1 BDC Q 0 1 0 rg 0 50 40 40 re f", true],
  ["꺼진 층 BDC 안 열린 q", "0 0 1 rg 0 0 40 40 re f /OC /oc1 BDC q 2 0 0 2 0 0 cm 0 1 0 rg 0 25 20 20 re f", true],
  ["글자 개체가 열린 채(글자 자르기 Tr 7)", "0 0 1 rg 0 0 40 40 re f 0 1 0 rg 0 50 40 40 re f BT 7 Tr", false],
  ["꺼진 층 BMC 가 아닌 /Artifact BMC 와 열린 BX", "0 0 1 rg 0 0 40 40 re f /Artifact BMC BX 0 1 0 rg 0 50 40 40 re f", false],
  ["짝 없는 EMC·ET", "EMC ET 0 0 1 rg 0 0 40 40 re f EMC 0 1 0 rg 0 50 40 40 re f", false],
  // 수정 2회차 M1: 공백 없이 붙은 연산자 — PDF.js 는 BDCq 를 BDC·q 로 읽어 꺼진 층이 열린 채 끝난다
  ["붙은 연산자 BDCq(꺼진 층)", "0 0 1 rg 0 0 40 40 re f /OC /oc1 BDCq 0 1 0 rg 0 50 40 40 re f", true],
  ["붙은 연산자 qBT 와 글자 자르기", "0 0 1 rg 0 0 40 40 re f 0 1 0 rg 0 50 40 40 re f qBT 7 Tr", false],
] as const) {
  test(`C1 ${label} → 넣은 사각형이 보이고 원래 내용은 그대로`, async () => {
    const src = await layeredBytes(content);
    const { bytes } = await writeOne(src, [rect({ cx: 150, cy: 150 })]);
    const [a, b] = [await rasterPage(src), await rasterPage(bytes)];
    assert.ok(near(b.at(150, 150), RED), String(b.at(150, 150)));
    assert.ok(near(b.at(20, 20), BLUE));
    assert.ok(near(b.at(20, 70), hidden ? WHITE : GREEN), String(b.at(20, 70)));
    assert.equal(outsideDiff(a, b, [130, 140, 170, 160]), 0);
  });
}

test("C1 닫을 수 없는 꼴(인라인 그림·문자열 한가운데에서 끝남) → content-unwrappable", async () => {
  for (const content of ["0 0 1 rg BI /W 1 /H 1 /CS /G /BPC 8 ID \u0000", "BT /F1 9 Tf (unclosed"]) {
    await assert.rejects(writeOne(await pagesBytes([content]), [rect({})]), (e) => isEngineError(e) && e.code === "content-unwrappable", JSON.stringify(content));
  }
});
