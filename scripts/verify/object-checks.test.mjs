// 3단계 검증(과제 19)의 검사 함수 자체 시험: 같은 것에는 통과, 다른 것에는 실패하는지 작은 합성 자료로 본다.
// (검사가 실제 결과의 망가짐을 잡는지는 대조 변이 object-mutations.mjs 가 따로 본다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import {
  boxToPixels, centroid, colorNear, compareOriginalStreams, diffOutside, findLeftovers, hexTokens, objectExtent, parseToUnicode, textMissing, withoutChars,
} from "./object-checks.mjs";

const raster = (w, h, fill = 255) => ({ width: w, height: h, channels: 4, data: new Uint8Array(w * h * 4).fill(fill) });
const paint = (r, x, y, rgb) => {
  const i = (y * r.width + x) * 4;
  r.data.set([...rgb, 255], i);
};
const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

test("diffOutside: 같은 그림은 0, 건너뛸 상자 안의 차이는 세지 않고 밖의 차이는 센다, 크기가 다르면 sizeMismatch", () => {
  const a = raster(20, 10);
  const b = raster(20, 10);
  assert.equal(diffOutside(a, b).count, 0);
  paint(b, 5, 5, [0, 0, 0]);
  assert.equal(diffOutside(a, b).count, 1);
  assert.deepEqual(diffOutside(a, b).bbox, [5, 5, 5, 5]);
  assert.equal(diffOutside(a, b, [[4, 4, 6, 6]]).count, 0);
  paint(b, 15, 2, [10, 0, 0]);
  assert.equal(diffOutside(a, b, [[4, 4, 6, 6]]).count, 1);
  assert.equal(diffOutside(a, raster(10, 10)).sizeMismatch, true);
});

test("diffOutside: 센 화소의 채널 차 최대(max — 0~255)", () => {
  const a = raster(20, 10), b = raster(20, 10);
  assert.equal(diffOutside(a, b).max, 0);
  paint(b, 3, 3, [254, 255, 255]);
  assert.equal(diffOutside(a, b).max, 1);
  paint(b, 9, 3, [200, 255, 255]);
  assert.equal(diffOutside(a, b).max, 55);
  assert.equal(diffOutside(a, b, [[8, 2, 10, 4]]).max, 1);
});

test("boxToPixels: 쪽 공간 상자를 화면과 같은 행렬로 화소 상자로(회전 0·90, 보이는 영역 원점 이동)", () => {
  const g0 = { box: [0, 0, 200, 100], rotation: 0, userUnit: 1 };
  assert.deepEqual(boxToPixels(g0, 1, [10, 20, 30, 40]), [10, 60, 30, 80]);
  const g90 = { box: [0, 0, 200, 100], rotation: 90, userUnit: 1 };
  // 90° 돌린 쪽: 화면 너비 100, 높이 200. 쪽 공간 (x, y) → 화면 (y, x)
  assert.deepEqual(boxToPixels(g90, 1, [10, 20, 30, 40]), [20, 10, 40, 30]);
  const crop = { box: [50, 70, 250, 170], rotation: 0, userUnit: 1 };
  assert.deepEqual(boxToPixels(crop, 2, [0, 0, 10, 10]), [0, 180, 20, 200]);
});

test("objectExtent: 도형은 선 굵기 절반, 메모는 /Rect 와 화면 아이콘 상자를 함께, 여백을 더한다", () => {
  const shape = { kind: "shape", shape: "rect", frame: { cx: 50, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 4, fill: null };
  assert.deepEqual(objectExtent(shape, 0, 2), [36, 41, 64, 59]);
  const note = { kind: "note", at: { x: 100, y: 100 }, text: "", color: "#ffd54f" };
  // 회전 0 이면 /Rect = 아이콘 상자 [100 80 120 100]
  assert.deepEqual(objectExtent(note, 0, 0), [100, 80, 120, 100]);
  // 회전 90: 화면 아이콘은 at 에서 보이는 오른쪽(+y)·아래(+x) — /Rect 와 합친 상자
  assert.deepEqual(objectExtent(note, 90, 0), [100, 80, 120, 120]);
});

test("compareOriginalStreams: 같으면 PASS, 짝 없는 Q 만 공백으로 바꾼 사본은 PASS 로 두고 수를 세고, 한 바이트라도 다르면 FAIL", () => {
  const before = [bytes("q 1 0 0 RG Q Q"), bytes("BT /F1 12 Tf (a) Tj ET")];
  const wrap = (list) => [bytes("q\n"), ...list, bytes("\nQ\n0 0 1 rg")];
  assert.deepEqual(compareOriginalStreams(before, wrap(before)), { status: "PASS", qCopies: 0, changed: [], reason: null });
  const qCopy = [bytes("q 1 0 0 RG Q  "), before[1]];
  const r = compareOriginalStreams(before, wrap(qCopy));
  assert.equal(r.status, "PASS");
  assert.equal(r.qCopies, 1);
  const spaced = [before[0], bytes("BT /F1 12 Tf (a) Tj ET ")];
  assert.equal(compareOriginalStreams(before, wrap(spaced)).status, "FAIL");
  assert.equal(compareOriginalStreams(before, wrap([before[0]])).status, "FAIL"); // 스트림 수가 다르다
  // q 아닌 바이트가 공백으로 바뀌면 Q 사본이 아니다
  assert.equal(compareOriginalStreams(before, wrap([bytes("q 1 0 0  G Q Q"), before[1]])).status, "FAIL");
});

test("compareOriginalStreams: 짝이 있는 Q·문자열 안의 Q 를 지운 사본은 Q 사본이 아니다 — 넘치는 Q 만(스트림을 이어 센다, 최종 검토 A2.M12)", () => {
  const before = [bytes("q 1 0 0 RG Q Q"), bytes("BT (Q) Tj ET Q")];
  const wrap = (list) => [bytes("q\n"), ...list, bytes("\nQ")];
  // 첫 스트림의 두 번째 Q·둘째 스트림의 끝 Q 가 넘친다(앞의 q 는 첫 Q 가 닫는다)
  const ok = compareOriginalStreams(before, wrap([bytes("q 1 0 0 RG Q  "), bytes("BT (Q) Tj ET  ")]));
  assert.deepEqual([ok.status, ok.qCopies], ["PASS", 2]);
  assert.equal(compareOriginalStreams(before, wrap([bytes("q 1 0 0 RG   Q"), before[1]])).status, "FAIL", "짝이 있는 Q");
  assert.equal(compareOriginalStreams(before, wrap([before[0], bytes("BT ( ) Tj ET Q")])).status, "FAIL", "문자열 안의 Q");
  const glued = [bytes("q 0 g Q Q%Q\nBI /W 1 ID Q EI")]; // 주석·인라인 그림 안의 Q 는 연산자가 아니다
  assert.equal(compareOriginalStreams(glued, wrap([bytes("q 0 g Q  %Q\nBI /W 1 ID Q EI")])).status, "PASS");
  assert.equal(compareOriginalStreams(glued, wrap([bytes("q 0 g Q Q% \nBI /W 1 ID Q EI")])).status, "FAIL", "주석 안의 Q");
  assert.equal(compareOriginalStreams(glued, wrap([bytes("q 0 g Q Q%Q\nBI /W 1 ID   EI")])).status, "FAIL", "인라인 그림 안의 Q");
});

test("textMissing 의 기준 글: 지운 쪽의 기운 글이 다른 쪽 글자와 섞여 남아도, 남은 쪽들의 글을 기준으로 빼면 잡힌다(최종 검토 A2.M12)", () => {
  const kept = "가나다 라마";
  assert.deepEqual(textMissing("가나다 라마", ["바사"], kept), { missing: ["바사"], mixed: [] });
  assert.deepEqual(textMissing("가바나다 라사마", ["바사"], kept), { missing: [], mixed: ["바사"] }, "섞여 남은 기운 글");
  assert.equal(withoutChars("가나다라 가", "가라"), "나다가");
});

test("textMissing: 공백·줄바꿈을 걷고 이어진 글로 찾고, 못 찾은 글은 (결과 글자 − 기준 글자 − 이어서 찾은 글)의 글자를 개수까지 써야 섞여 나온 것으로 본다", () => {
  assert.deepEqual(textMissing("가나 다라\n마바\fHello  world", ["가나다라마바", "Hello world", "없는 글"]), { missing: ["없는 글"], mixed: [] });
  // 기운 글·원래 글과 겹친 글: 다른 줄과 섞이고 차례도 바뀐다
  const out = "원래 글 다\nM\nPT\n01\n넣\nMPT02 반듯\n글은";
  assert.deepEqual(textMissing(out, ["MPT02반듯", "MPT01넣은글"], "원래 글 다"), { missing: [], mixed: ["MPT01넣은글"] });
  // 원래 글자는 쓸 수 없다: "다" 는 기준(원래 글)에만 있다
  assert.deepEqual(textMissing(out, ["MPT01넣은글다"], "원래 글 다"), { missing: ["MPT01넣은글다"], mixed: [] });
  // 이어서 찾은 글의 글자도 두 번 쓸 수 없다
  assert.deepEqual(textMissing(out, ["MPT02반듯", "MPT01반"], "원래 글 다"), { missing: ["MPT01반"], mixed: [] });
});

test("colorNear·centroid: 색 표본은 ±8 안이면 맞고, 가운데는 그 색 화소의 무게 중심(화소 가운데 기준)", () => {
  const r = raster(30, 20);
  for (let y = 4; y <= 7; y++) for (let x = 10; x <= 15; x++) paint(r, x, y, [0, 200, 0]);
  assert.equal(colorNear(r, 12, 5, [5, 195, 3]).ok, true);
  assert.equal(colorNear(r, 1, 1, [0, 200, 0]).ok, false);
  const c = centroid(r, [0, 200, 0], 8);
  assert.equal(c.n, 24);
  assert.deepEqual([c.x, c.y], [13, 6]);
  assert.equal(centroid(r, [255, 0, 0], 8), null);
});

test("hexTokens·parseToUnicode: Tj 의 16진 글리프와 ToUnicode(bfchar·bfrange)를 읽는다", () => {
  assert.deepEqual([...hexTokens("BT /F 1 Tf <0012ab03> Tj <00ff>Tj (x) Tj ET")], ["0012AB03", "00FF"]);
  const cmap = "2 beginbfchar\n<0003> <0041>\n<0004> <D83DDE00>\nendbfchar\n1 beginbfrange\n<0010> <0012> <AC00>\nendbfrange";
  const m = parseToUnicode(cmap);
  assert.equal(m.get("0003"), "A");
  assert.equal(m.get("0004"), "😀");
  assert.equal(m.get("0011"), "각");
});

async function pdfWith(extra) {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  extra(doc);
  return doc.save({ useObjectStreams: false });
}

test("findLeftovers: 어디에도 없으면 빈 목록, 쓰이지 않는 압축 스트림·UTF-16BE 문자열·글리프 16진·스트림 해시·ToUnicode 글자는 찾는다", async () => {
  const marker = "MPDEL-q7Zx";
  const clean = await pdfWith(() => {});
  const needles = { strings: [marker], hexes: ["0A1B0C2D"], hashes: [], chars: ["Ж"] };
  assert.deepEqual(await findLeftovers(clean, needles), []);
  const inStream = await pdfWith((d) => d.context.register(d.context.flateStream(bytes(`BT <0a1b0c2d> Tj ET`))));
  assert.deepEqual((await findLeftovers(inStream, needles)).map((f) => f.kind), ["hex"]);
  const inString = await pdfWith((d) => d.getPages()[0].node.set(PDFName.of("X"), PDFHexString.fromText(marker)));
  assert.deepEqual((await findLeftovers(inString, needles)).map((f) => f.kind), ["string"]);
  const lit = await pdfWith((d) => d.getPages()[0].node.set(PDFName.of("X"), PDFString.of(marker)));
  assert.deepEqual((await findLeftovers(lit, needles)).map((f) => f.kind), ["string"]);
  const payload = bytes("image-bytes-0123456789");
  const withImage = await pdfWith((d) => d.context.register(d.context.stream(deflateSync(payload), { Filter: "FlateDecode" })));
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256").update(payload).digest("hex");
  assert.deepEqual((await findLeftovers(withImage, { ...needles, hashes: [hash] })).map((f) => f.kind), ["hash"]);
  const cmap = await pdfWith((d) => d.context.register(d.context.flateStream(bytes("1 beginbfchar\n<0005> <0416>\nendbfchar"))));
  assert.deepEqual((await findLeftovers(cmap, needles)).map((f) => f.kind), ["char"]);
});

test("popplerPage: CropBox 를 그린다(MediaBox 가 아니라 — 개체 상자가 쪽 공간 = CropBox 기준이라서)", async () => {
  const { PDFDocument, PDFName, rgb } = await import("@cantoo/pdf-lib");
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { popplerPage } = await import("./object-pdf.mjs");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 300]);
  page.drawRectangle({ x: 50, y: 60, width: 72, height: 72, color: rgb(1, 0, 0) });
  page.node.set(PDFName.of("CropBox"), doc.context.obj([50, 60, 194, 204]));
  const dir = mkdtempSync(join(tmpdir(), "mp-crop-"));
  try {
    writeFileSync(join(dir, "c.pdf"), await doc.save());
    const { raster } = popplerPage(join(dir, "c.pdf"), 1, null, join(dir, "c"));
    assert.equal(raster.width, 200); // 144pt × 100/72
    const at = (x, y) => [...raster.data.subarray((y * raster.width + x) * raster.channels, (y * raster.width + x) * raster.channels + 3)];
    assert.deepEqual(at(10, 190), [255, 0, 0]); // CropBox 왼쪽 아래 = 빨간 사각형
    assert.deepEqual(at(150, 50), [255, 255, 255]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
