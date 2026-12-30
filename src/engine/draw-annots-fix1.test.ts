// 과제 8 수정 1회차: /NM 겹침(I1), 적는 /QuadPoints 차례(I2), 짝 없는 서로게이트(M1), 그릴 것 없는 글자 표시(M2), 사전 /CA(M3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import type { MarkObject, ObjectId, PageObject } from "../core/objects.ts";
import { setOwn } from "../core/own-record.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { Held } from "./session.ts";
import { axisQuad, hasPdftoppm, mark, note, pdfjsAnnots, popplerRaster, textDoc, withoutAppearances, WORD_QUAD } from "./test-support/annot-docs.ts";
import { session } from "./test-support/build-check.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { drawPage } from "./test-support/preview-docs.ts";
import { structDoc } from "./test-support/struct-docs.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const N = (s: string): PDFName => PDFName.of(s);
const POPPLER = hasPdftoppm();
const NO_POPPLER = POPPLER ? false : "pdftoppm(poppler) 이 없어 건너뜀";

function onPage(state: DocState, page: PageId, objs: readonly PageObject[], ids?: readonly ObjectId[]): DocState {
  const objects: Record<ObjectId, PageObject> = { ...state.objects };
  const list = objs.map((o, k) => {
    const id = ids?.[k] ?? `obj-${k + 1}`;
    setOwn(objects, id, o);
    return id;
  });
  const layers: Record<PageId, readonly ObjectId[]> = { ...state.layers };
  setOwn(layers, page, [...(layers[page] ?? []), ...list]);
  return { ...state, objects, layers };
}

async function build(bytes: Uint8Array, objs: readonly PageObject[], ids?: readonly ObjectId[]) {
  const { sources, state } = await session([["a", bytes]]);
  const s = onPage(state, "a:0", objs, ids);
  return { out: await buildDocument(sources, s, { now: NOW }), sources, state: s };
}

function annotsOf(doc: PDFDocument, i: number): PDFDict[] {
  const arr = doc.context.lookup(doc.getPages()[i]!.node.get(N("Annots")));
  return arr instanceof PDFArray ? arr.asArray().map((x) => doc.context.lookup(x) as PDFDict) : [];
}
const nmOf = (doc: PDFDocument, d: PDFDict): string | null => {
  const v = doc.context.lookup(d.get(N("NM")));
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : null;
};
const nums = (doc: PDFDocument, d: PDFDict, key: string): number[] =>
  (doc.context.lookup(d.get(N(key))) as PDFArray).asArray().map((x) => (x as PDFNumber).asNumber());
const open = (b: Uint8Array) => PDFDocument.load(b, { updateMetadata: false });
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** (ox, oy) 에서 θ 만큼 기운 길이 a·높이 h 의 사각 영역(UL UR LL LR) */
function tilted(ox: number, oy: number, a: number, h: number, deg: number): number[] {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const at = (x: number, u: number) => [ox + x * c - u * s, oy + x * s + u * c];
  return [...at(0, h), ...at(a, h), ...at(0, 0), ...at(a, 0)];
}

// ── I1 /NM 겹침 ───────────────────────────────────

test("I1: 저장한 파일을 다시 열어 같은 쪽에 같은 개체 번호(obj-1)를 넣으면 /NM 이 겹치지 않는다(-2)", async () => {
  const first = (await build(await textDoc(), [mark("highlight", WORD_QUAD)])).out.bytes;
  const second = (await build(first, [note(10, 190, "다시 열어 넣음")])).out.bytes;
  const doc = await open(second);
  assert.deepEqual(annotsOf(doc, 0).map((d) => nmOf(doc, d)), ["modifypdf-obj-1", "modifypdf-obj-1-2"]);
  // 같은 입력 → 같은 이름
  assert.deepEqual((await build(first, [note(10, 190, "다시 열어 넣음")])).out.bytes, second);
});

test("I1: 기존 /NM 이 16진 문자열·간접 문자열이어도 모아서 피하고, 같은 저장 안의 우리 주석끼리도 겹치지 않는다", async () => {
  const src = await open(await textDoc({ annots: "direct" }));
  const c = src.context;
  const arr = c.lookup(src.getPages()[0]!.node.get(N("Annots"))) as PDFArray;
  (c.lookup(arr.get(0)) as PDFDict).set(N("NM"), PDFHexString.fromText("modifypdf-obj-1"));
  arr.push(c.register(c.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 5, 5], NM: c.register(PDFString.of("modifypdf-obj-1-2")) })));
  const bytes = await src.save({ useObjectStreams: false });
  const objs = [mark("highlight", WORD_QUAD), note(10, 190, "a"), note(40, 190, "b")];
  const doc = await open((await build(bytes, objs, ["obj-1", "obj-1-2", "obj-1-3"])).out.bytes);
  const names = annotsOf(doc, 0).map((d) => nmOf(doc, d));
  assert.deepEqual(names, ["modifypdf-obj-1", "modifypdf-obj-1-2", "modifypdf-obj-1-3", "modifypdf-obj-1-2-2", "modifypdf-obj-1-3-2"]);
  assert.equal(new Set(names).size, names.length);
});

test("I1: 이름을 피한 쪽도 미리보기 = 저장(화소), 두 길의 이름도 같다(그 쪽 주석만으로 정해진다)", async () => {
  const first = (await build(await textDoc(), [mark("highlight", WORD_QUAD)])).out.bytes;
  const { sources, state } = await session([["a", first]]);
  const s = onPage(state, "a:0", [note(10, 190, "x"), mark("strike", axisQuad(20, 20, 120, 40), "#0000ff")]);
  const held: Held = { sources: sources as Map<SourceId, OpenedDocument>, base: "a", normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) };
  const saved = (await buildDocument(sources, s, { now: NOW })).bytes;
  const preview = new Uint8Array((await buildPreview(held, previewState(s, "a:0"), { images: {}, fonts: {} })).bytes);
  assert.equal(diffPixels(await drawPage(saved, 1), await drawPage(preview, 1)), 0);
  const a = await open(saved), b = await open(preview);
  assert.deepEqual(annotsOf(a, 0).map((d) => nmOf(a, d)), ["modifypdf-obj-1", "modifypdf-obj-1-2", "modifypdf-obj-2"]);
  assert.deepEqual(annotsOf(b, 0).map((d) => nmOf(b, d)), annotsOf(a, 0).map((d) => nmOf(a, d)));
});

// ── I2 적는 /QuadPoints 차례 ─────────────────────────

test("I2: 결과 사전의 날 /QuadPoints 가 UL UR LL LR 차례 그대로(축 정렬·30° 기울임·여러 줄)", async () => {
  const t30 = tilted(160, 5, 100, 20, 30);
  const two = [...tilted(140, 40, 100, 20, 30), ...t30];
  const objs: MarkObject[] = [mark("highlight", WORD_QUAD), mark("underline", t30), mark("strike", two)];
  const doc = await open((await build(await textDoc(), objs)).out.bytes);
  const [h, u, s] = annotsOf(doc, 0);
  assert.deepEqual(nums(doc, h!, "QuadPoints"), [36, 124, 172, 124, 36, 94, 172, 94]);
  assert.deepEqual(nums(doc, u!, "QuadPoints"), t30.map(r4));
  assert.deepEqual(nums(doc, s!, "QuadPoints"), two.map(r4));
});

test("I2: /AP 를 지운 사본을 poppler 가 스스로 그려도 사각 안쪽(좌우 변 가운데 안쪽·한가운데)이 칠해진다 — 저장 차례가 poppler 해석과 맞다", { skip: NO_POPPLER }, async () => {
  const quads = { axis: axisQuad(20, 20, 120, 40), t30: tilted(170, 10, 100, 20, 30) };
  const { out } = await build(await textDoc(), [mark("highlight", [...quads.axis, ...quads.t30], "#0000ff")]);
  const bare = await withoutAppearances(out.bytes);
  const pp = popplerRaster(bare, 1, 288);
  const at = (x: number, y: number) => pp.at(Math.floor(x * 4), Math.floor((200 - y) * 4));
  const tinted = (p: readonly number[]) => p[2]! > 200 && p[0]! < 230;
  const inner = (q: number[]) => {
    const P = (i: number) => [q[i]!, q[i + 1]!];
    const [UL, UR, LL, LR] = [P(0), P(2), P(4), P(6)];
    const mix = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
    const leftMid = mix(LL, UL, 0.5), rightMid = mix(LR, UR, 0.5), center = mix(leftMid, rightMid, 0.5);
    return { left: mix(leftMid, rightMid, 0.04), right: mix(leftMid, rightMid, 0.96), center };
  };
  for (const [name, q] of Object.entries(quads)) {
    for (const [where, p] of Object.entries(inner(q))) assert.ok(tinted(at(p[0]!, p[1]!)), `${name} ${where} ${at(p[0]!, p[1]!)}`);
  }
});

// ── M1 짝 없는 서로게이트 ─────────────────────────────

test("M1: 짝 없는 서로게이트가 든 메모 글은 그 글자만 U+FFFD 로 적는다(글 전체가 깨지지 않는다), 입력 상태는 그대로", async () => {
  const texts = ["lone\ud800x", "\udc00앞", "끝\ud83d", "정상 😀"];
  const { out, state } = await build(await textDoc(), texts.map((t, k) => note(10 + k * 30, 190, t)));
  const got = (await pdfjsAnnots(out.bytes)).filter((a) => a.subtype === "Text").map((a) => a.contents);
  assert.deepEqual(got, ["lone�x", "�앞", "끝�", "정상 😀"]);
  assert.equal((state.objects["obj-1"] as { text: string }).text, "lone\ud800x");
});

// ── M2 그릴 것 없는 글자 표시 ──────────────────────────

test("M2: 넓이 0 사각만 있는 형광펜·길이도 높이도 0 인 밑줄은 주석을 쓰지 않는다 — 섞여 있으면 그리는 사각만 /QuadPoints 에", async () => {
  const dot = [5, 5, 5, 5, 5, 5, 5, 5];
  const flat = axisQuad(10, 50, 100, 50); // 넓이 0 — 형광펜은 빼고, 밑줄은 두께 0.5 막대로 남는다
  const { out } = await build(await textDoc(), [mark("highlight", dot), mark("underline", dot), mark("highlight", flat), mark("underline", flat), mark("strike", [...dot, ...WORD_QUAD])]);
  const doc = await open(out.bytes);
  const list = annotsOf(doc, 0);
  assert.deepEqual(list.map((d) => (d.get(N("Subtype")) as PDFName).decodeText()), ["Underline", "StrikeOut"]);
  assert.deepEqual(nums(doc, list[0]!, "Rect"), [10, 49.75, 100, 50.25]);
  assert.deepEqual(nums(doc, list[1]!, "QuadPoints"), WORD_QUAD);
  assert.deepEqual(nums(doc, list[1]!, "Rect"), [36, 94, 172, 124]);
});

test("M2: 그릴 것 없는 글자 표시만 넣은 태그 문서 → 넣은 것이 없으므로 untagged-additions 없음, 쪽에 /Annots 도 생기지 않는다", async () => {
  const { sources, state } = await session([["a", await structDoc(1)]]);
  const out = await buildDocument(sources, onPage(state, "a:0", [mark("highlight", [5, 5, 5, 5, 5, 5, 5, 5])]), { now: NOW });
  assert.equal(out.notices.includes("untagged-additions"), false);
  const doc = await open(out.bytes);
  assert.equal(doc.getPages()[0]!.node.has(N("Annots")), false);
});

// ── M3 사전 /CA ──────────────────────────────────

test("M3: 사전 /CA — 형광펜 0.5, 밑줄·취소선·메모 1. /AP 가 있으면 PDF.js 그림은 그대로(사전 /CA 를 겹쳐 걸지 않는다 — poppler 는 다음 시험)", async () => {
  const objs = [mark("highlight", WORD_QUAD), mark("underline", axisQuad(20, 20, 120, 40)), mark("strike", axisQuad(150, 20, 250, 40)), note(250, 190, "x")];
  const { out } = await build(await textDoc(), objs);
  const doc = await open(out.bytes);
  assert.deepEqual(annotsOf(doc, 0).map((d) => (d.get(N("CA")) as PDFNumber).asNumber()), [0.5, 1, 1, 1]);
  const p = (await drawPage(out.bytes, 1, { scale: 4 })).at(165, 120);
  assert.deepEqual(p.slice(0, 3), [255, 245, 157]);
});

test("M3: /AP 를 지운 사본(poppler 가 모양을 스스로 만듦)의 형광펜 바탕색이 우리 모양 색(255, 245, 157)에 가깝다", { skip: NO_POPPLER }, async () => {
  const { out } = await build(await textDoc(), [mark("highlight", WORD_QUAD, "#ffeb3b")]);
  const ours = popplerRaster(out.bytes, 1, 288).at(165 * 4, 80 * 4);
  const bare = popplerRaster(await withoutAppearances(out.bytes), 1, 288).at(165 * 4, 80 * 4);
  const pj = (await drawPage(await withoutAppearances(out.bytes), 1, { scale: 4 })).at(165, 120);
  for (const [name, px] of [["우리 모양", ours], ["poppler 스스로", bare], ["PDF.js 스스로", pj.slice(0, 3)]] as const) {
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(px[k]! - [255, 245, 157][k]!) <= 8, `${name} ${px}`);
  }
});
