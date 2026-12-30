// 저장 경로의 개체 써넣기(3단계 과제 6, 계획 설계 결정 10): rewritePipeline 이 discardRemoved 뒤·/ModDate 앞에서 writePageObjects 를 부른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { deletePages, movePages, rotatePages } from "../core/page-ops.ts";
import { buildDocument, rewritePipeline } from "./build.ts";
import { isEngineError } from "./errors.ts";
import { openDocument } from "./open.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { AssetPayload } from "./protocol.ts";
import { session } from "./test-support/build-check.ts";
import { encryptFixture } from "./test-support/fixtures.ts";
import { countObjects, image, isImage, jpegOf, pagesBytes, pngOf, rect } from "./test-support/object-docs.ts";
import { near } from "./test-support/pdfjs-raster.ts";
import { drawPage, withObjects } from "./test-support/preview-docs.ts";
import { oddTreeDoc } from "./test-support/prune-gaps.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 1, 2, 3));
const RED: [number, number, number] = [255, 0, 0];
const ASSETS: AssetPayload = { images: { "img-1": jpegOf("#0000ff", 8, 8), "img-2": pngOf("#00ff00", 8, 8) }, fonts: {} };
const code = (c: string) => (e: unknown) => isEngineError(e) && e.code === c;
const N = (s: string): PDFName => PDFName.of(s);

/** 쪽 i 의 /Contents 항목 수(배열이 아니면 1) */
function contentCount(doc: PDFDocument, i: number): number {
  const v = doc.context.lookup(doc.getPages()[i]!.node.get(N("Contents")));
  return v instanceof PDFArray ? v.size() : v === undefined ? 0 : 1;
}

/** 모든 쪽의 자원 이름(범주 cat) */
function allResourceNames(doc: PDFDocument, cat: string): string[] {
  return doc.getPages().flatMap((p) => {
    const res = p.node.lookup(N("Resources"));
    const sub = res instanceof PDFDict ? doc.context.lookup(res.get(N(cat))) : undefined;
    return sub instanceof PDFDict ? sub.keys().map((k) => k.decodeText()) : [];
  });
}

async function threePages() {
  const bytes = await pagesBytes(["0 0 0 rg 10 10 20 20 re f", "0 0 0 rg 10 10 20 20 re f", "0 0 0 rg 10 10 20 20 re f"]);
  return session([["a", bytes]]);
}

test("개체 없는 상태: 짐(assets)이 있든 없든 결과 바이트가 같고(같은 now) report.objects 는 null", async () => {
  const { sources, state } = await threePages();
  const edited = rotatePages(state, ["a:1"], 90);
  const plain = await buildDocument(sources, edited, { now: NOW });
  const withAssets = await buildDocument(sources, edited, { now: NOW, assets: ASSETS });
  assert.deepEqual(withAssets.bytes, plain.bytes);
  const { report } = await rewritePipeline(sources, edited, NOW, ASSETS);
  assert.equal(report.objects, null);
  const forced = await buildDocument(sources, state, { now: NOW, forceRewrite: true });
  const forcedAgain = await buildDocument(sources, state, { now: NOW, forceRewrite: true, assets: EMPTY_ASSETS });
  assert.deepEqual(forcedAgain.bytes, forced.bytes);
});

test("개체 하나 → 그 쪽에만 꼬리 스트림, 다른 쪽 /Contents 는 그대로. report.objects 가 센다", async () => {
  const { sources, state } = await threePages();
  const before = await PDFDocument.load((await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW })).bytes);
  const s = withObjects(rotatePages(state, ["a:0"], 90), { "a:1": [rect({})] });
  const out = await buildDocument(sources, s, { now: NOW });
  assert.equal(out.identity, false);
  const doc = await PDFDocument.load(out.bytes);
  assert.equal(contentCount(doc, 0), contentCount(before, 0));
  assert.equal(contentCount(doc, 1), contentCount(before, 1) + 2, "[q, …원래, 꼬리]");
  assert.equal(contentCount(doc, 2), contentCount(before, 2));
  const { report } = await rewritePipeline(sources, s, NOW);
  assert.deepEqual(report.objects, { pages: 1, objects: 1, fallbackChars: 0, missingChars: 0 });
  const r = await drawPage(out.bytes, 2);
  assert.ok(near(r.at(100, 100), RED), String(r.at(100, 100)));
});

test("개체가 있는 쪽을 지운 상태 → 결과에 MPGs·MPIm 이름도, 그 그림 객체도 없다", async () => {
  const { sources, state } = await threePages();
  const s = withObjects(state, { "a:1": [rect({}, { opacity: 0.5 }), image("img-1")] });
  const deleted = deletePages(s, ["a:1"]);
  assert.deepEqual(deleted.objects, {}, "전제: 쪽 지우기가 개체도 뺀다");
  const out = await buildDocument(sources, deleted, { now: NOW, assets: ASSETS });
  const doc = await PDFDocument.load(out.bytes);
  assert.deepEqual(allResourceNames(doc, "ExtGState").filter((n) => n.startsWith("MPGs")), []);
  assert.deepEqual(allResourceNames(doc, "XObject").filter((n) => n.startsWith("MPIm")), []);
  assert.equal(countObjects(doc, isImage), 0);
});

test("쪽 순서를 바꾼 상태 → 개체가 옮긴 쪽을 따라간다(그림으로)", async () => {
  const { sources, state } = await threePages();
  const s = movePages(withObjects(state, { "a:0": [rect({ cx: 150, cy: 150 })] }), ["a:0"], null);
  assert.deepEqual(s.order, ["a:1", "a:2", "a:0"]);
  const out = await buildDocument(sources, s, { now: NOW });
  assert.ok(near((await drawPage(out.bytes, 3)).at(150, 150), RED));
  for (const p of [1, 2]) assert.ok(near((await drawPage(out.bytes, p)).at(150, 150), [255, 255, 255]), `쪽 ${p}`);
});

test("암호 문서에 이미지 개체 → 같은 암호로 열리고 그림이 있다", async () => {
  const src = await encryptFixture("en-times.pdf", { userPassword: "pw", ownerPassword: "owner", algorithm: "AES-128" });
  const { sources, state } = await session([["e", src, "pw"]]);
  const doc = sources.get("e")!;
  const s = withObjects(state, { "e:0": [image("img-1", { cx: 100, cy: 100, w: 60, h: 60 })] });
  const out = await buildDocument(sources, s, { now: NOW, assets: ASSETS });
  assert.ok(out.notices.includes("entered-password-applied"));
  await assert.rejects(openDocument(out.bytes), code("password-required"));
  const reopened = await openDocument(out.bytes, "pw");
  assert.equal(reopened.pages.length, doc.pages.length);
  const r = await drawPage(out.bytes, 1, { password: "pw" });
  assert.ok(near(r.at(100, 100), [0, 0, 255], 12), String(r.at(100, 100)));
});

test("없는 자산 번호 → object-unwritable(저장 실패)", async () => {
  const { sources, state } = await threePages();
  const s = withObjects(state, { "a:0": [image("img-none")] });
  await assert.rejects(buildDocument(sources, s, { now: NOW, assets: ASSETS }), code("object-unwritable"));
});

test("A4 같은 쪽 객체가 트리에 두 자리 + 셋째 자리에만 개체 → 첫째 자리 쪽에는 그려지지 않는다(쪽 잎이 따로)", async () => {
  const { sources, state } = await session([["a", await oddTreeDoc("dup")]]);
  assert.deepEqual(state.order, ["a:0", "a:1", "a:2"]);
  const s = withObjects(state, { "a:2": [rect({ cx: 100, cy: 250, w: 60, h: 30 })] });
  const out = await buildDocument(sources, s, { now: NOW });
  assert.ok(near((await drawPage(out.bytes, 3)).at(100, 250), RED));
  assert.ok(near((await drawPage(out.bytes, 1)).at(100, 250), [255, 255, 255]), "같은 원본 잎의 다른 자리");
  const doc = await PDFDocument.load(out.bytes);
  const refs = doc.getPages().map((p) => p.ref.tag);
  assert.equal(new Set(refs).size, 3, refs.join(" "));
});

test("서명 표시(과제 17 수정 1회차 — signature: true)는 결과 PDF 에 쓰지 않는다: 표시가 있든 없든 결과 바이트가 같다", async () => {
  const { sources, state } = await threePages();
  const inkObj = { kind: "ink" as const, frame: { cx: 100, cy: 100, w: 60, h: 20, angle: 0 }, opacity: 1, strokes: [[0, 0, 0.5, 1, 1, 0]], color: "#000000", width: 2 };
  const plain = await buildDocument(sources, withObjects(state, { "a:0": [inkObj, image("img-1")] }), { now: NOW, assets: ASSETS });
  const marked = await buildDocument(sources, withObjects(state, { "a:0": [{ ...inkObj, signature: true }, { ...image("img-1"), signature: true }] }), { now: NOW, assets: ASSETS });
  assert.deepEqual(marked.bytes, plain.bytes);
  assert.equal(Buffer.from(marked.bytes).includes("signature"), false);
});
