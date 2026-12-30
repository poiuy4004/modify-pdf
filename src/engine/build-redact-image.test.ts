// 그림 일부 가리기의 저장 끝까지(5단계 B2 과제 6b — 계획 D3·D4·D7·D8·D9·D23·D34, 개정 1 I5·M4·M8): 쪽 훑기 → 풀기 → 계획 → XObject 사본 쓰기.
// 합성 문서(Flate 8비트 회색 8×8 표본 x+8y, 과제 1a 의 JPX·CCITT·DCT 픽스처)로 buildDocument 를 세션 저장 요청으로 끝까지 돌린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import { codecCalls, setCodecImporterForTest } from "./image-codecs.ts";
import { appearsAnywhere, inflatedStreams } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { textOf } from "./test-support/line-docs.ts";
import { readPageContent } from "./page-content.ts";
import { boxOps } from "./redact-write.ts";
import { diffPixels, near, rasterPage } from "./test-support/pdfjs-raster.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { AREA_A, TEXT, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import {
  AREA_LEFT, GRAY8, IMG_DRAW, addFlateImage, addImage, contentAt, dictValue, figureTree, type ImagePage, hexOf, imagePdf, inlineDraw, inlineGray8, inlineIn, pageImages, rewrittenOn,
} from "./test-support/redact-image-docs.ts";
import { facts, planOf, saved } from "./test-support/redact-image-session.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { BROKEN_JPEG, CCITT_G4_16X8, CCITT_G4_16X8_SAMPLES, GRAY_JPEG_16PX, JPX_GRAY_16PX } from "./test-support/image-codec-fixtures.ts";

const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;
const WASM = NODE_DECODER_ENV.wasmUrl;

/** 쪽 하나의 왼쪽 절반을 가린 결과 */
const leftHalf = (bytes: Uint8Array) => saved(bytes, [["a:0", AREA_LEFT]]);

/** 표본 열 c(0~7)가 행마다 채움 값인지, 나머지가 원래 값인지 */
function assertLeftFilled(samples: Uint8Array, original: Uint8Array, width: number, cols: number, fill: number): void {
  for (let i = 0; i < samples.length; i++) {
    const want = i % width < cols ? fill : original[i];
    assert.equal(samples[i], want, `표본 ${i}`);
  }
}

const gray8Doc = () => imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, GRAY) } }]);

test("(1) Flate 그림의 왼쪽 절반: 새 이름 그림의 영역 칸만 채움 값, 원래 스트림은 결과에 없고, 화소는 영역 안 검정·그림 상자 밖 불변", async () => {
  const bytes = await gray8Doc();
  assert.ok(await appearsAnywhere(bytes, GRAY8), "양성 대조: 원본에는 원래 표본이 있다");
  const r = await leftHalf(bytes);
  const rw = await rewrittenOn(r.bytes, 0);
  assertLeftFilled(rw.samples, GRAY8, 8, 4, 0);
  assert.equal(dictValue(rw.doc, rw.stream, "Filter"), PDFName.of("FlateDecode"));
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 표본이 결과에 남았다");
  assert.ok(textOf(readPageContent(rw.doc.context, rw.doc.getPage(0).node)!.bytes).includes(`/${rw.name} Do`));
  assert.ok(!(await pageImages(r.bytes, 0)).images.has("Im0"), "원래 이름은 쪽 자원에서 빠진다");
  assert.deepEqual([r.reports[0]!.areas[0]!.counts.imagesPartial, r.reports[0]!.rewrite.images], [1, 1]);
  const before = await rasterPage(bytes), after = await rasterPage(r.bytes);
  assert.ok(near(after.at(30, 60), [0, 0, 0]), "영역 안은 검정");
  const [x0, y1] = before.pixelOf(20, 20), [x1, y0] = before.pixelOf(100, 100);
  assert.equal(diffPixels(before, after, (px, py) => px >= x0 - 1 && px <= x1 + 1 && py >= y0 - 1 && py <= y1 + 1), 0);
});

test("(2) 다른 쪽도 같은 그림을 그리면 그 쪽은 원래 이름·원래 그림 그대로, 원래 스트림이 남고 imageObjectsKept 1", async () => {
  const bytes = await imagePdf((ctx) => {
    const im = addFlateImage(ctx, GRAY8, GRAY);
    return [{ content: IMG_DRAW, xobjects: { Im0: im } }, { content: IMG_DRAW, xobjects: { Im0: im } }];
  });
  const r = await leftHalf(bytes);
  assert.ok((await pageImages(r.bytes, 1)).images.has("Im0"));
  assert.ok(await appearsAnywhere(r.bytes, GRAY8));
  assert.equal(r.detail.redactions!.imageObjectsKept, 1);
  assert.equal(diffPixels(await rasterPage(bytes, 2), await rasterPage(r.bytes, 2)), 0);
});

test("(3) 같은 쪽에서 같은 그림을 두 번 그리고 하나만 일부 걸치면 다른 하나는 원래 이름, 원래 그림 남음", async () => {
  const bytes = await imagePdf((ctx) => [{ content: `${IMG_DRAW} q 40 0 0 40 150 150 cm /Im0 Do Q`, xobjects: { Im0: addFlateImage(ctx, GRAY8, GRAY) } }]);
  const r = await leftHalf(bytes);
  const rw = await rewrittenOn(r.bytes, 0);
  const content = textOf(readPageContent(rw.doc.context, rw.doc.getPage(0).node)!.bytes);
  assert.ok(content.includes(`/${rw.name} Do`) && content.includes("/Im0 Do"), content);
  assert.ok(await appearsAnywhere(r.bytes, GRAY8));
});

/** JPX·CCITT·DCT 세 쪽의 문서와 그 원래 날바이트 */
const codecDoc = () => imagePdf((ctx) => [
  { content: IMG_DRAW, xobjects: { Im0: addImage(ctx, JPX_GRAY_16PX, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }) } },
  { content: IMG_DRAW, xobjects: { Im0: addImage(ctx, CCITT_G4_16X8, { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: { K: -1, Columns: 16, Rows: 8 } }) } },
  { content: IMG_DRAW, xobjects: { Im0: addImage(ctx, GRAY_JPEG_16PX, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }) } },
]);
const codecAreas: [PageId, readonly number[]][] = [["a:0", AREA_LEFT], ["a:1", AREA_LEFT], ["a:2", AREA_LEFT]];

test("(4) JPX·CCITT·DCT 의 일부 → Flate 8비트(CCITT 1비트) 사본, 영역 칸 채움, 보고의 손실·깊이·바이트 합이 실제 스트림", async () => {
  const r = await saved(await codecDoc(), codecAreas);
  const raws = [JPX_GRAY_16PX, CCITT_G4_16X8, GRAY_JPEG_16PX];
  for (const [i, raw] of raws.entries()) {
    const rw = await rewrittenOn(r.bytes, i);
    const bpc = dictValue(rw.doc, rw.stream, "BitsPerComponent") as PDFNumber;
    assert.equal(bpc.asNumber(), i === 1 ? 1 : 8);
    assert.equal(dictValue(rw.doc, rw.stream, "Filter"), PDFName.of("FlateDecode"));
    if (i === 1) {
      // 16×8 1비트: 행마다 2바이트, 왼쪽 8열(첫 바이트)이 검정(0)
      for (let row = 0; row < 8; row++) assert.deepEqual([rw.samples[row * 2], rw.samples[row * 2 + 1]], [0, CCITT_G4_16X8_SAMPLES[row * 2 + 1]]);
    } else {
      for (let k = 0; k < 256; k++) if (k % 16 < 8) assert.equal(rw.samples[k], 0, `표본 ${k}`);
    }
    const f = r.reports[i]!.rewrite;
    assert.deepEqual([f.images, f.lossy, f.depthChanged, f.bytesBefore, f.bytesAfter], [1, i === 2 ? 1 : 0, 0, raw.length, rw.stream.getContents().length], `쪽 ${i}`);
    assert.equal(await appearsAnywhere(r.bytes, raw), false, `쪽 ${i} 의 원래 날바이트가 남았다`);
  }
});

test("(5) /SMask(16×16 — 그림의 두 배) 도 마스크 크기로 셈해 채운 새 객체, 원래 SMask 는 결과에 없다(I5)", async () => {
  const smaskSamples = Uint8Array.from({ length: 256 }, (_, i) => 1 + (i % 200));
  const bytes = await imagePdf((ctx) => {
    const smask = addFlateImage(ctx, smaskSamples, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray" });
    return [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: smask }) } }];
  });
  const r = await leftHalf(bytes);
  const rw = await rewrittenOn(r.bytes, 0);
  const ref = rw.stream.dict.get(PDFName.of("SMask"));
  assert.ok(ref instanceof PDFRef);
  const sm = rw.doc.context.lookup(ref) as PDFStream;
  const { decodePDFRawStream } = await import("@cantoo/pdf-lib");
  assertLeftFilled(decodePDFRawStream(sm as never).decode(), smaskSamples, 16, 8, 255);
  assert.equal(await appearsAnywhere(r.bytes, smaskSamples), false);
});

test("(6) 깨진 DCT 의 일부 → 그리기를 통째로 지움(decode-failed), 원래 스트림이 결과에 없다", async () => {
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addImage(ctx, BROKEN_JPEG, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }) } }]);
  const r = await leftHalf(bytes);
  const p = r.reports[0]!;
  assert.deepEqual([p.areas[0]!.counts.imagesWhole, p.areas[0]!.counts.imagesPartial, p.whole["decode-failed"], p.rewrite.images], [1, 0, 1, 0]);
  const { doc } = await pageImages(r.bytes, 0);
  assert.ok(!textOf(readPageContent(doc.context, doc.getPage(0).node)!.bytes).includes(" Do"));
  assert.equal(await appearsAnywhere(r.bytes, BROKEN_JPEG), false);
});

test("(7) 확인 창 셈 = 내려받기 셈(1·4·6 의 상태)", async () => {
  const docs: [Uint8Array, [PageId, readonly number[]][]][] = [
    [await gray8Doc(), [["a:0", AREA_LEFT]]],
    [await codecDoc(), codecAreas],
    [await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addImage(ctx, BROKEN_JPEG, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }) } }]), [["a:0", AREA_LEFT]]],
  ];
  for (const [bytes, areas] of docs) {
    const r = await saved(bytes, areas);
    const plan = await planOf(r.t, r.t.state, areas);
    assert.deepEqual(plan.pages.map(facts), r.reports.map(facts));
  }
});

test("(12) 그림과 무관한 쪽은 B1 과 같은 길: 내용은 글자 뺀 것 + 검은 상자, 자원에 새 그림 이름이 없다(GC16-③)", async () => {
  const one = await saved(await redactDoc([TEXT]), [["a:0", AREA_A]]);
  const content = await contentAt(one.bytes, 0);
  // B1 의 기대 그대로: A 를 뺀 찍기(TJ 로 다시 씀) + 감싼 뒤 검은 상자
  assert.equal(content, `q\n\nBT /F1 20 Tf 100 600 Td [<58> -500 <42>] TJ ET\n\nQ\n${boxOps([AREA_A])}\n\n`);
  // 다른 쪽이 있어도 글 쪽의 내용·자원은 한 쪽짜리 결과와 같다
  const two = await saved(await redactDoc([TEXT, TEXT]), [["a:0", AREA_A]]);
  assert.equal(await contentAt(two.bytes, 0), content);
  for (const r of [one, two]) {
    const { doc, images } = await pageImages(r.bytes, 0);
    assert.equal(images.size, 0);
    assert.deepEqual(doc.getPage(0).node.Resources()!.keys().map((k) => k.decodeText()).sort(), ["Font"]);
  }
});

test("(13) 같은 세션의 두 번째 계획과 저장은 풀개를 부르지 않는다(세션 기억)", async () => {
  const r = await saved(await codecDoc(), codecAreas);
  await planOf(r.t, r.t.state, codecAreas);
  const before = codecCalls();
  await planOf(r.t, r.t.state, codecAreas);
  built(await r.t.build(r.state));
  assert.equal(codecCalls(), before);
});

test("(14) /Decode [1 0] 회색 → 사본에 /Decode [1 0], 영역 칸은 255, 영역 밖 화소가 가리기 없는 저장과 같다", async () => {
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, Decode: [1, 0] }) } }]);
  const r = await leftHalf(bytes);
  const rw = await rewrittenOn(r.bytes, 0);
  const decode = dictValue(rw.doc, rw.stream, "Decode") as PDFArray;
  assert.deepEqual(decode.asArray().map((n) => (n as PDFNumber).asNumber()), [1, 0]);
  assertLeftFilled(rw.samples, GRAY8, 8, 4, 255);
  const before = await rasterPage(bytes), after = await rasterPage(r.bytes);
  const [x0, y1] = before.pixelOf(AREA_LEFT[0], AREA_LEFT[1]), [x1, y0] = before.pixelOf(AREA_LEFT[2], AREA_LEFT[3]);
  assert.equal(diffPixels(before, after, (px, py) => px >= x0 - 1 && px <= x1 + 1 && py >= y0 - 1 && py <= y1 + 1), 0);
});

test("(15) 16비트 Flate RGB 의 일부 → 8비트(위 바이트) 사본, depthChanged 1", async () => {
  const s16 = Uint8Array.from({ length: 8 * 8 * 3 * 2 }, (_, i) => (i * 37) & 255);
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, s16, { Width: 8, Height: 8, BitsPerComponent: 16, ColorSpace: "DeviceRGB" }) } }]);
  const r = await leftHalf(bytes);
  const rw = await rewrittenOn(r.bytes, 0);
  assert.equal((dictValue(rw.doc, rw.stream, "BitsPerComponent") as PDFNumber).asNumber(), 8);
  const high = Uint8Array.from({ length: 192 }, (_, i) => s16[i * 2]!);
  assertLeftFilled(rw.samples, high, 24, 12, 0);
  assert.equal(r.reports[0]!.rewrite.depthChanged, 1);
});

test("(16) 같은 날바이트 그림 둘이 서로 다른 SMask(하나는 깨짐) → 하나는 다시 씀, 하나는 통째로(결과 열쇠에 마스크 — I5)", async () => {
  const good = Uint8Array.from({ length: 64 }, () => 200);
  const bytes = await imagePdf((ctx) => {
    const sGood = addFlateImage(ctx, good, GRAY);
    const sBad = addImage(ctx, Uint8Array.of(1, 2, 3, 4, 5), { ...GRAY, Filter: "FlateDecode" });
    return [{
      content: `${IMG_DRAW} q 80 0 0 80 20 110 cm /Im1 Do Q`,
      xobjects: { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: sGood }), Im1: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: sBad }) },
    }];
  });
  const r = await saved(bytes, [["a:0", [20, 20, 59, 190]]]);
  const c = r.reports[0]!.areas[0]!.counts;
  assert.deepEqual([c.imagesPartial, c.imagesWhole, r.reports[0]!.whole["decode-failed"]], [1, 1, 1]);
});

test("(M8) 풀개를 불러오지 못하면 그 쪽은 loaderFailed·decode-failed, 기억하지 않아 다음 요청은 다시 쓴다", async () => {
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addImage(ctx, JPX_GRAY_16PX, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }) } }]);
  setCodecImporterForTest(() => Promise.reject(new Error("불러오기 실패(시험)")));
  let first;
  try {
    first = await leftHalf(bytes);
  } finally {
    setCodecImporterForTest(null);
  }
  assert.deepEqual([first.reports[0]!.loaderFailed, first.reports[0]!.whole["decode-failed"]], [true, 1]);
  const again = built(await first.t.build(first.state));
  const p = again.detail.redactionReports![0]!;
  assert.deepEqual([p.loaderFailed, p.rewrite.images], [false, 1]);
  assert.ok(await rasterPage(new Uint8Array(again.bytes), 1, 1, WASM));
});

test("(고침 1 I1) 쓰기 때 사본을 못 만들면(결과 기억은 ok·표본 없음·풀개 불러오기 실패) Do 를 지우고 셈을 decode-failed 로, loaderFailed", async () => {
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addImage(ctx, JPX_GRAY_16PX, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }) } }]);
  const t = await redactSession(bytes);
  // 다른 칸으로 먼저 저장해 결과 기억만 채운다 — 이번 칸의 다시 쓴 결과 기억은 없어 쓰기 걸음이 다시 풀어야 한다
  built(await t.build(withArea(t.state, "a:0", [20, 20, 40, 100])));
  setCodecImporterForTest(() => Promise.reject(new Error("불러오기 실패(시험)")));
  let second;
  try {
    second = built(await t.build(withArea(t.state, "a:0", AREA_LEFT)));
  } finally {
    setCodecImporterForTest(null);
  }
  const out = new Uint8Array(second.bytes);
  const p = second.detail.redactionReports![0]!;
  assert.deepEqual([p.areas[0]!.counts.imagesPartial, p.areas[0]!.counts.imagesWhole, p.whole["decode-failed"], p.rewrite.images, p.loaderFailed], [0, 1, 1, 0, true]);
  assert.ok(!(await contentAt(out, 0)).includes(" Do"));
  assert.equal(await appearsAnywhere(out, JPX_GRAY_16PX), false);
});

test("(고침 1 Minor 1) 암호 문서: 다시 쓴 그림 사본도 같은 암호로 잠긴다(평문 Flate 로 실리지 않음), 원래 표본 없음(약속 16-④)", async () => {
  const plain = await PDFDocument.load(await gray8Doc(), { updateMetadata: false });
  plain.encrypt({ userPassword: "pw-1234", ownerPassword: "owner-9" });
  const t = await redactSession(await plain.save({ rewrite: true, useObjectStreams: false }), "pw-1234");
  const out = new Uint8Array(built(await t.build(withArea(t.state, "a:0", AREA_LEFT))).bytes);
  await assert.rejects(reopen(out), "암호 없이 열리면 안 된다");
  const doc = await reopen(out, "pw-1234");
  const xo = doc.context.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("XObject")), PDFDict);
  assert.ok(xo.keys().some((k) => k.decodeText().startsWith("RdI")));
  assert.equal(await appearsAnywhere(out, GRAY8, "pw-1234"), false);
  // 사본의 오른쪽 절반 행(4·5·6·7)이 암호를 풀지 않은 inflate 에 보이면 사본이 평문으로 실린 것
  assert.equal(inflatedStreams(out).some((b) => b.includes(Buffer.from([4, 5, 6, 7]))), false);
});

// ── 과제 6c: 인라인 그림 다시 쓰기·OBJR·암호·쪽마다 다른 인라인 열쇠 ──

const inlineDoc = () => imagePdf(() => [{ content: inlineDraw(), xobjects: {} }]);
/** 내용 글의 연산자 이름들 */
const opsOf = (content: string): string[] => [...iterateContentOps(Buffer.from(content, "latin1"))].map((o) => o.op);

test("(6c-8) 인라인 그림 일부 → 같은 자리에 AHx 인라인(영역 칸 채움, 연산자 차례 그대로), 다 덮음 → BI~EI 없음(변이 R26·R27)", async () => {
  const bytes = await inlineDoc();
  assert.ok(await appearsAnywhere(bytes, hexOf(GRAY8)), "양성 대조: 원본 내용에 원래 16진 표본이 있다");
  const r = await leftHalf(bytes);
  const content = await contentAt(r.bytes, 0);
  const got = inlineIn(content);
  assert.ok(got !== null, content);
  assert.equal(got.header, "/W 8 /H 8 /BPC 8 /CS /G /F /AHx", "허용 열쇠만 옮기고 깊이 자리에 출력 깊이, 끝에 AHx");
  assertLeftFilled(got.samples, GRAY8, 8, 4, 0);
  assert.deepEqual(opsOf(content).slice(0, 6), ["q", "q", "cm", "BI", "Q", "Q"], content);
  assert.equal(await appearsAnywhere(r.bytes, hexOf(GRAY8)), false, "원래 인라인 표본이 결과에 남았다");
  assert.deepEqual([r.reports[0]!.areas[0]!.counts.imagesPartial, r.reports[0]!.rewrite.images], [1, 1]);
  const before = await rasterPage(bytes), after = await rasterPage(r.bytes);
  assert.ok(near(after.at(30, 60), [0, 0, 0]), "영역 안은 검정");
  const [x0, y1] = before.pixelOf(AREA_LEFT[0], AREA_LEFT[1]), [x1, y0] = before.pixelOf(AREA_LEFT[2], AREA_LEFT[3]);
  assert.equal(diffPixels(before, after, (px, py) => px >= x0 - 1 && px <= x1 + 1 && py >= y0 - 1 && py <= y1 + 1), 0, "영역 밖 화소가 바뀌었다");
  const all = await saved(bytes, [["a:0", [10, 10, 110, 110]]]);
  const whole = await contentAt(all.bytes, 0);
  assert.ok(!whole.includes("BI") && !whole.includes(" ID "), whole);
  assert.equal(all.reports[0]!.areas[0]!.counts.images, 1);
});

test("(과제 9 — 6c 걱정 3) 인라인 다시 쓰기의 bytesBefore·bytesAfter 는 같은 자리(ID 뒤 공백 하나 다음 ~ EI 앞)를 잰다 — 헤더는 들지 않는다(XObject 의 스트림 데이터와 같은 뜻)", async () => {
  const bytes = await inlineDoc();
  const dataOf = (content: string): string => /\sID\s([0-9A-Fa-f\s]*>\s*)EI/su.exec(content)![1]!;
  const before = dataOf(textOf(bytes));
  assert.equal(before, `${hexOf(GRAY8)}> `, "양성 대조: 원래 데이터 자리(쪽 내용 훑기의 데이터 자리 — EI 앞 공백 포함)");
  const r = await leftHalf(bytes);
  const after = dataOf(await contentAt(r.bytes, 0));
  const f = r.reports[0]!.rewrite;
  assert.deepEqual([f.images, f.bytesBefore, f.bytesAfter], [1, before.length, after.length]);
  assert.ok(f.bytesAfter < (await contentAt(r.bytes, 0)).length, "헤더(BI …)는 셈에 들지 않는다");
});

test("(6c-9) 인라인 그림을 감싼 /Figure <</Alt (비밀)>> BDC … EMC → 다시 쓴 그리기의 대체 글이 빠진다(altTexts 1)", async () => {
  const secret = "<FEFFBE44BC00>"; // UTF-16BE "비밀"
  const bytes = await imagePdf(() => [{ content: `/Figure <</Alt ${secret}>> BDC ${inlineDraw()} EMC`, xobjects: {} }]);
  const r = await leftHalf(bytes);
  const content = await contentAt(r.bytes, 0);
  assert.ok(inlineIn(content) !== null, "다시 쓴 인라인이 있다");
  assert.ok(!content.toUpperCase().includes("BE44BC00"), content);
  assert.equal(r.reports[0]!.areas[0]!.counts.altTexts, 1);
});

/** 결과의 구조 트리 뿌리와 첫 Figure 요소(없으면 undefined) */
function figureOf(doc: PDFDocument) {
  const ctx = doc.context;
  const root = ctx.lookup(doc.catalog.get(PDFName.of("StructTreeRoot")), PDFDict);
  const k = ctx.lookup(root.get(PDFName.of("K")));
  const first = k instanceof PDFArray ? k.get(0) : k;
  return { root, figure: first === undefined ? undefined : ctx.lookup(first, PDFDict) };
}
/** 결과 쪽 i 의 RdI 이름들 → ref */
function copyRefs(doc: PDFDocument, i: number): PDFRef[] {
  const xo = doc.context.lookup(doc.getPage(i).node.Resources()!.get(PDFName.of("XObject")), PDFDict);
  return xo.entries().filter(([k]) => k.decodeText().startsWith("RdI")).map(([, v]) => v as PDFRef);
}
const structParent = (doc: PDFDocument, ref: PDFRef) => doc.context.lookup(ref, PDFStream).dict.get(PDFName.of("StructParent"));
/** /ParentTree /Nums 의 [열쇠, 값 ref] */
function parentNums(doc: PDFDocument, root: PDFDict): [number, unknown][] {
  const nums = doc.context.lookup(doc.context.lookup(root.get(PDFName.of("ParentTree")), PDFDict).get(PDFName.of("Nums")), PDFArray).asArray();
  return Array.from({ length: nums.length / 2 }, (_, i) => [(nums[i * 2] as PDFNumber).asNumber(), nums[i * 2 + 1]]);
}

test("(6c-10) OBJR 이 원래 그림을 가리키는 구조 트리 → OBJR 의 /Obj 가 새 그림, 원래 그림은 결과에 없다(변이 R29). 사본이 /StructParent 를 잇고 Figure 의 대체 글은 빠진다", async () => {
  let im!: PDFRef;
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: (im = addFlateImage(ctx, GRAY8, GRAY)) } }], (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }]));
  const r = await leftHalf(bytes);
  const doc = await reopen(r.bytes);
  const [copy] = copyRefs(doc, 0);
  const { root, figure } = figureOf(doc);
  assert.ok(figure !== undefined, "Figure 요소가 남는다");
  const objr = doc.context.lookup(figure.get(PDFName.of("K")), PDFDict);
  assert.equal(objr.get(PDFName.of("Obj")), copy, "OBJR 이 사본을 가리킨다");
  assert.equal((structParent(doc, copy!) as PDFNumber).asNumber(), 0);
  assert.deepEqual(parentNums(doc, root).map(([k]) => k), [0]);
  assert.equal(figure.get(PDFName.of("Alt")), undefined, "다시 쓴 그림 요소의 대체 글");
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 그림이 결과에 남았다");
});

test("(6c-10b) 같은 쪽에 그 그림의 사본이 둘이면 OBJR 을 빼고(요소째), 사본들은 /StructParent 를 갖지 않는다", async () => {
  let im!: PDFRef;
  const content = `${IMG_DRAW} q 80 0 0 80 110 20 cm /Im0 Do Q`;
  const bytes = await imagePdf((ctx) => [{ content, xobjects: { Im0: (im = addFlateImage(ctx, GRAY8, GRAY)) } }], (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }]));
  const r = await saved(bytes, [["a:0", [60, 20, 150, 100]]]);
  const doc = await reopen(r.bytes);
  const copies = copyRefs(doc, 0);
  assert.equal(copies.length, 2);
  assert.equal(figureOf(doc).figure, undefined, "OBJR 하나뿐인 Figure 는 빠진다");
  for (const c of copies) assert.equal(structParent(doc, c), undefined);
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false);
});

test("(6c-10c, 과제 5 N2) 원래 그림이 다른 쪽에 남으면 사본은 새 /StructParent 열쇠(→ 같은 Figure)를 받아 열쇠가 겹치지 않는다", async () => {
  let im!: PDFRef;
  const bytes = await imagePdf((ctx) => {
    im = addFlateImage(ctx, GRAY8, GRAY);
    return [{ content: IMG_DRAW, xobjects: { Im0: im } }, { content: IMG_DRAW, xobjects: { Im0: im } }];
  }, (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }]));
  const r = await leftHalf(bytes);
  const doc = await reopen(r.bytes);
  const [copy] = copyRefs(doc, 0);
  const { root, figure } = figureOf(doc);
  const original = (await pageImages(r.bytes, 1)).images.get("Im0")!;
  assert.equal((original.dict.get(PDFName.of("StructParent")) as PDFNumber).asNumber(), 0, "원래 그림은 그대로");
  assert.equal(doc.context.lookup(figure!.get(PDFName.of("K")), PDFDict).get(PDFName.of("Obj")), copy);
  const key = (structParent(doc, copy!) as PDFNumber).asNumber();
  assert.notEqual(key, 0, "사본과 원래 그림이 같은 열쇠를 갖는다");
  const nums = parentNums(doc, root);
  assert.deepEqual(nums.map(([k]) => k), [0, key]);
  assert.equal(doc.context.lookup(nums[1]![1] as PDFRef), figure, "새 열쇠는 같은 Figure 를 가리킨다");
  assert.equal((root.get(PDFName.of("ParentTreeNextKey")) as PDFNumber).asNumber(), key + 1);
});

test("(6c-11) 암호 문서: 같은 암호로 열리고 XObject·인라인 일부가 다시 쓰이며 원래 표본이 없다", async () => {
  const pages = (ctx: Parameters<Parameters<typeof imagePdf>[0]>[0]): ImagePage[] => [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, GRAY) } }, { content: inlineDraw(), xobjects: {} }];
  const plain = await PDFDocument.load(await imagePdf(pages), { updateMetadata: false });
  plain.encrypt({ userPassword: "pw-1234", ownerPassword: "owner-9" });
  const t = await redactSession(await plain.save({ rewrite: true, useObjectStreams: false }), "pw-1234");
  const out = new Uint8Array(built(await t.build(withArea(withArea(t.state, "a:0", AREA_LEFT), "a:1", AREA_LEFT))).bytes);
  await assert.rejects(reopen(out), "암호 없이 열리면 안 된다");
  const doc = await reopen(out, "pw-1234");
  assert.equal(copyRefs(doc, 0).length, 1);
  const inline = inlineIn(textOf(readPageContent(doc.context, doc.getPage(1).node)!.bytes));
  assert.ok(inline !== null);
  assertLeftFilled(inline.samples, GRAY8, 8, 4, 0);
  assert.equal(await appearsAnywhere(out, GRAY8, "pw-1234"), false);
  assert.equal(await appearsAnywhere(out, hexOf(GRAY8), "pw-1234"), false);
  assert.equal(inflatedStreams(out).some((b) => b.includes(Buffer.from("/AHx"))), false, "다시 쓴 쪽 내용이 평문으로 실렸다");
});

test("(6c-12) 두 쪽의 같은 바이트 자리 인라인 — 쪽 2 의 것은 데이터가 짧다 → 쪽 1 은 다시 씀, 쪽 2 는 통째로(열쇠가 쪽마다 다르다 — I4)", async () => {
  const bytes = await imagePdf(() => [{ content: inlineDraw(), xobjects: {} }, { content: inlineDraw(GRAY8.subarray(0, 40)), xobjects: {} }]);
  const r = await saved(bytes, [["a:0", AREA_LEFT], ["a:1", AREA_LEFT]]);
  const [p0, p1] = r.reports;
  assert.deepEqual([p0!.areas[0]!.counts.imagesPartial, p0!.rewrite.images], [1, 1]);
  assert.deepEqual([p1!.areas[0]!.counts.imagesWhole, p1!.whole["decode-failed"], p1!.rewrite.images], [1, 1, 0]);
  assert.ok(inlineIn(await contentAt(r.bytes, 0)) !== null);
  assert.ok(!(await contentAt(r.bytes, 1)).includes("BI"));
});

test("(6c-13) 인라인도 쓰기 때 실패하면 BI~EI 를 지우고 셈을 decode-failed 로: 헤더 값을 옮길 수 없음(RangeError)·풀개 불러오기 실패(loaderFailed)", async () => {
  // ① /Intent 가 문자열 — 읽기·풀기는 되지만 다시 쓴 헤더에 옮기지 않는 값이라 쓰기에서 RangeError
  const odd = await imagePdf(() => [{ content: `q 80 0 0 80 20 20 cm ${inlineGray8().replace("/F /AHx", "/Intent (Perceptual) /F /AHx")} Q`, xobjects: {} }]);
  const a = await leftHalf(odd);
  const pa = a.reports[0]!;
  assert.deepEqual([pa.areas[0]!.counts.imagesPartial, pa.areas[0]!.counts.imagesWhole, pa.whole["decode-failed"], pa.rewrite.images, pa.loaderFailed], [0, 1, 1, 0, false]);
  assert.ok(!(await contentAt(a.bytes, 0)).includes("BI"));
  assert.equal(await appearsAnywhere(a.bytes, hexOf(GRAY8)), false);
  // ② AHx 로 감싼 CCITT 인라인: 결과 기억만 채운 뒤(다른 칸) 풀개 불러오기를 실패시키면 쓰기 걸음이 다시 풀다 실패
  const ccitt = `BI /W 16 /H 8 /BPC 1 /CS /G /F [/AHx /CCF] /DP [null <</K -1 /Columns 16 /Rows 8>>] ID ${hexOf(CCITT_G4_16X8)}> EI`;
  const t = await redactSession(await imagePdf(() => [{ content: `q 80 0 0 80 20 20 cm ${ccitt} Q`, xobjects: {} }]));
  const first = built(await t.build(withArea(t.state, "a:0", [20, 20, 40, 100])));
  assert.equal(first.detail.redactionReports![0]!.rewrite.images, 1, "먼저 다른 칸으로는 다시 쓴다");
  setCodecImporterForTest(() => Promise.reject(new Error("불러오기 실패(시험)")));
  let second;
  try {
    second = built(await t.build(withArea(t.state, "a:0", AREA_LEFT)));
  } finally {
    setCodecImporterForTest(null);
  }
  const pb = second.detail.redactionReports![0]!;
  assert.deepEqual([pb.areas[0]!.counts.imagesPartial, pb.areas[0]!.counts.imagesWhole, pb.whole["decode-failed"], pb.rewrite.images, pb.loaderFailed], [0, 1, 1, 0, true]);
  assert.ok(!(await contentAt(new Uint8Array(second.bytes), 0)).includes("BI"));
});

// ── 과제 6c 고침 1: 그림 OBJR 의 대체 글 빼기를 한 길로(I1·M3) ──

/** Figure /K [OBJR(Im0), MCID 5] — 요소가 그림 말고 다른 아이로도 남는 문서. twoParents 면 Figure 를 두 Sect(/Alt SECT-ALT-a·b)가 나눠 가진다 */
async function figureWithMcid(twoParents = false): Promise<Uint8Array> {
  let im!: PDFRef;
  const content = `${IMG_DRAW} /P <</MCID 5>> BDC 0 g 150 150 10 10 re f EMC`;
  return imagePdf((ctx) => [{ content, xobjects: { Im0: (im = addFlateImage(ctx, GRAY8, GRAY)) } }], (doc, pages) => {
    const ctx = doc.context;
    const [e] = figureTree(doc, [{ page: pages[0]!, image: im }]);
    const el = ctx.lookup(e!, PDFDict);
    el.set(PDFName.of("K"), ctx.obj([el.get(PDFName.of("K"))!, 5]));
    doc.getPage(0).node.set(PDFName.of("StructParents"), PDFNumber.of(1));
    if (!twoParents) return;
    const root = ctx.lookup(doc.catalog.get(PDFName.of("StructTreeRoot")), PDFDict);
    const sect = (n: string) => ctx.register(ctx.obj({ Type: "StructElem", S: "Sect", P: doc.catalog.get(PDFName.of("StructTreeRoot"))!, K: [e!], Alt: PDFString.of(`SECT-ALT-${n}`) }));
    root.set(PDFName.of("K"), ctx.obj([sect("a"), sect("b")]));
  });
}

test("(6c 고침 1 I1) 그림 OBJR 의 요소가 다른 아이로 남아도 대체 글은 빠진다 — 다 덮어 지움·일부 다시 씀 두 길이 같다", async () => {
  for (const rect of [AREA_LEFT, [10, 10, 110, 110]] as const) {
    const r = await saved(await figureWithMcid(), [["a:0", rect]]);
    const doc = await reopen(r.bytes);
    const { figure } = figureOf(doc);
    assert.ok(figure !== undefined, "Figure 는 MCID 아이로 남는다");
    assert.equal(figure.get(PDFName.of("Alt")), undefined, `영역 ${rect.join()}`);
    assert.equal(await appearsAnywhere(r.bytes, "FIG-ALT-0"), false);
  }
});

test("(6c 고침 1 M3) 나눠 쓰는 Figure 의 두 부모 모두에서 대체 글이 빠진다(다 덮음·일부 모두)", async () => {
  for (const rect of [AREA_LEFT, [10, 10, 110, 110]] as const) {
    const r = await saved(await figureWithMcid(true), [["a:0", rect]]);
    for (const n of ["a", "b"]) assert.equal(await appearsAnywhere(r.bytes, `SECT-ALT-${n}`), false, `${n} — 영역 ${rect.join()}`);
  }
});

test("(과제 12 앞 고침 — 6b 검토 M3) 45° 돌린 그림의 상자 모서리에만 걸친 영역: 사본이 없고 그리기·원래 이름 그대로, 일부 지움 0, 확인 창 셈 = 내려받기", async () => {
  // 마름모 (100,20)·(140,60)·(100,100)·(60,60). 영역 [55,15,70,30] 은 경계 상자 [60,20,140,100] 의 왼쪽 아래 모서리와만 겹친다(x + y ≤ 100 < 120)
  const bytes = await imagePdf((ctx) => [{ content: "q 40 40 -40 40 100 20 cm /Im0 Do Q", xobjects: { Im0: addFlateImage(ctx, GRAY8, GRAY) } }]);
  const areas: [PageId, readonly number[]][] = [["a:0", [55, 15, 70, 30]]];
  const r = await saved(bytes, areas);
  const { images } = await pageImages(r.bytes, 0);
  assert.deepEqual([...images.keys()].filter((n) => n.startsWith("RdI")), [], "쓸모없는 사본이 생겼다");
  assert.ok(images.has("Im0"));
  assert.ok((await contentAt(r.bytes, 0)).includes("/Im0 Do"), "그리기를 건드렸다");
  assert.deepEqual([r.reports[0]!.areas[0]!.counts.imagesPartial, r.reports[0]!.rewrite.images, r.reports[0]!.areas[0]!.counts.imagesWhole], [0, 0, 0]);
  const plan = await planOf(r.t, r.t.state, areas);
  assert.deepEqual(plan.pages.map(facts), r.reports.map(facts));
});
