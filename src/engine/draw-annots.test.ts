// 글자 표시(형광펜·밑줄·취소선)·메모 주석 써넣기(3단계 과제 8, 스펙 5.1·5.2): 모양 스트림을 직접 만들어 /Annots 에 덧붙인다.
// 되읽기는 PDF.js(getAnnotations·그림)와 poppler(pdftoppm·pdftotext) 둘 다로 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRawStream } from "@cantoo/pdf-lib";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import { setOwn } from "../core/own-record.ts";
import { movePages, rotatePages, subsetState } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { HIGHLIGHT_ALPHA, MARK_FLAGS, NOTE_FLAGS, markAppearance, noteAppearanceOps } from "./draw-annots.ts";
import { loadPdf } from "./load.ts";
import { axisQuad, countBytes, latin1, lum, mark, note, pdfjsAnnots, popplerRaster, textDoc, utf16be, WORD_QUAD } from "./test-support/annot-docs.ts";
import type { ExistingAnnots } from "./test-support/annot-docs.ts";
import { session } from "./test-support/build-check.ts";
import { pdftotext, readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere, inflatedStreams } from "./test-support/leak-search.ts";
import { drawPage } from "./test-support/preview-docs.ts";
import { oddTreeDoc } from "./test-support/prune-gaps.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const N = (s: string): PDFName => PDFName.of(s);
const OPEN_PASSWORD = "test1234"; // spike/fixtures/pdf/ko-nanumgothic-open.pdf (test-support/adversarial-encrypt.ts 와 같은 값)

/** 쪽 하나에 개체를 차례대로(번호를 주지 않으면 obj-1, obj-2, …) */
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

async function build(bytes: Uint8Array, objs: readonly PageObject[], opts: { page?: number; password?: string; edit?: (s: DocState) => DocState } = {}) {
  const { sources, state } = await session([["a", bytes, ...(opts.password !== undefined ? [opts.password] : [])] as [string, Uint8Array, string?]]);
  const s = onPage((opts.edit ?? ((x) => x))(state), `a:${opts.page ?? 0}`, objs);
  return { out: await buildDocument(sources, s, { now: NOW }), sources, state: s };
}

/** 결과 쪽 i(0부터)의 /Annots 항목을 사전으로 */
function annotsOf(doc: PDFDocument, i: number): PDFDict[] {
  const arr = doc.context.lookup(doc.getPages()[i]!.node.get(N("Annots")));
  if (!(arr instanceof PDFArray)) return [];
  return arr.asArray().map((x) => doc.context.lookup(x) as PDFDict);
}

const subtypeOf = (d: PDFDict): string => (d.get(N("Subtype")) as PDFName).decodeText();
const ours = (d: PDFDict): boolean => ["Highlight", "Underline", "StrikeOut", "Text"].includes(subtypeOf(d)) && d.has(N("NM"));

/** 모양 스트림(/AP /N)의 사전과 풀린 연산 */
function appearanceOf(doc: PDFDocument, d: PDFDict): { dict: PDFDict; ops: string } {
  const ap = doc.context.lookup(d.get(N("AP"))) as PDFDict;
  const s = doc.context.lookup(ap.get(N("N"))) as PDFStream;
  const raw = s as PDFRawStream;
  return { dict: s.dict, ops: new TextDecoder("latin1").decode(decodePDFRawStream(raw).decode()) };
}

const nums = (o: PDFObject | undefined): number[] => (o as PDFArray).asArray().map((x) => (x as PDFNumber).asNumber());

// ── 모양 연산(순수 함수) ────────────────────────────────

test("markAppearance: 형광펜 — /MPAg0 gs, 색, 사각 영역마다 UL m UR l LR l LL l h f. Rect 는 QuadPoints 를 덮는 상자, offset 은 box 원점", () => {
  const two = [...axisQuad(10, 20, 50, 30), ...axisQuad(10, 5, 40, 15)];
  const a = markAppearance(mark("highlight", two, "#ffff00"), { x: 0, y: 0 });
  assert.deepEqual(a.rect, [10, 5, 50, 30]);
  assert.equal(a.ops, "/MPAg0 gs 1 1 0 rg 10 30 m 50 30 l 50 20 l 10 20 l h f 10 15 m 40 15 l 40 5 l 10 5 l h f");
  const b = markAppearance(mark("highlight", axisQuad(10, 20, 50, 30), "#ffff00"), { x: 100, y: -7 });
  assert.deepEqual(b.rect, [110, 13, 150, 23]);
  assert.equal(b.ops, "/MPAg0 gs 1 1 0 rg 110 23 m 150 23 l 150 13 l 110 13 l h f");
});

test("markAppearance: 밑줄·취소선 — 중심선 LL + 0.1·u / 0.5·u, 두께 max(0.5, 0.07·|u|), b 방향 길이 |b|", () => {
  const u = markAppearance(mark("underline", axisQuad(10, 20, 50, 30), "#ff0000"), { x: 0, y: 0 });
  assert.equal(u.ops, "/MPAg0 gs 1 0 0 rg 10 20.65 m 50 20.65 l 50 21.35 l 10 21.35 l h f");
  assert.deepEqual(u.rect, [10, 20, 50, 30]);
  const s = markAppearance(mark("strike", axisQuad(10, 20, 50, 30), "#ff0000"), { x: 0, y: 0 });
  assert.equal(s.ops, "/MPAg0 gs 1 0 0 rg 10 24.65 m 50 24.65 l 50 25.35 l 10 25.35 l h f");
  // 아주 낮은 줄(|u| = 2): 두께는 0.5 로 물리고, 막대가 아래 변 밖으로 나가면 Rect 가 그것까지 덮는다
  const low = markAppearance(mark("underline", axisQuad(0, 0, 10, 2), "#000000"), { x: 0, y: 0 });
  assert.equal(low.ops, "/MPAg0 gs 0 0 0 rg 0 -0.05 m 10 -0.05 l 10 0.45 l 0 0.45 l h f");
  assert.deepEqual(low.rect, [0, -0.05, 10, 2]);
});

test("markAppearance: 기울어진 줄(30°) — 막대가 u 방향으로 두께를 갖고 b 를 따라 간다", () => {
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  // LL (0,0), b = 40·(c, s), u = 10·(−s, c)
  const LL = [0, 0], LR = [40 * c, 40 * s], UL = [-10 * s, 10 * c], UR = [40 * c - 10 * s, 40 * s + 10 * c];
  const q = [...UL, ...UR, ...LL, ...LR];
  const a = markAppearance(mark("strike", q, "#000000"), { x: 0, y: 0 });
  const t = 0.7, mid = [0.5 * UL[0]!, 0.5 * UL[1]!], n = [-s, c];
  const P = (x: number, y: number) => `${+x.toFixed(4)} ${+y.toFixed(4)}`;
  const p1 = [mid[0]! - n[0]! * t / 2, mid[1]! - n[1]! * t / 2];
  assert.ok(a.ops.startsWith(`/MPAg0 gs 0 0 0 rg ${P(p1[0]!, p1[1]!)} m ${P(p1[0]! + LR[0]!, p1[1]! + LR[1]!)} l`), a.ops);
  // Rect 는 /QuadPoints 에 적는 값(1e-4 반올림)의 모든 꼭짓점을 덮는다
  const [x0, y0, x1, y1] = a.rect;
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  for (let i = 0; i < 8; i += 2) assert.ok(r4(q[i]!) >= x0 && r4(q[i]!) <= x1 && r4(q[i + 1]!) >= y0 && r4(q[i + 1]!) <= y1, `꼭짓점 ${i / 2}`);
});

test("markAppearance: 길이 0 인 사각 영역은 그리지 않는다(밑줄) — 유한하지 않은 값은 object-unwritable", () => {
  const z = markAppearance(mark("underline", [5, 5, 5, 5, 5, 5, 5, 5], "#000000"), { x: 0, y: 0 });
  assert.equal(z.ops, "/MPAg0 gs 0 0 0 rg");
  assert.throws(() => markAppearance(mark("highlight", [0, 0, 1, 1, Number.NaN, 0, 1, 0], "#000000"), { x: 0, y: 0 }));
});

test("noteAppearanceOps: 쪽지 아이콘(20×20) 그대로", () => {
  assert.equal(
    noteAppearanceOps("#ffd54f"),
    "1 0.8353 0.3098 rg 0.5 0.5 19 19 re f 0 0 0 RG 0.75 w 0.5 0.5 19 19 re S 4 14 m 16 14 l 4 10 m 16 10 l 4 6 m 12 6 l S",
  );
});

test("상수: HIGHLIGHT_ALPHA 0.5(덧붙임 A1 S4), 깃발 메모 28·글자 표시 4", () => {
  assert.equal(HIGHLIGHT_ALPHA, 0.5);
  assert.equal(NOTE_FLAGS, 28);
  assert.equal(MARK_FLAGS, 4);
});

// ── 저장 결과의 사전 ─────────────────────────────────

test("형광펜 하나 → PDF.js 가 Highlight·QuadPoints·색·깃발 4 로 읽고, /T(글쓴이)는 우리가 더하지 않는다", async () => {
  const src = await textDoc({ annots: "direct" });
  const { out } = await build(src, [mark("highlight", WORD_QUAD, "#ffeb3b")]);
  const list = await pdfjsAnnots(out.bytes);
  const h = list.find((a) => a.subtype === "Highlight");
  assert.ok(h !== undefined, JSON.stringify(list));
  assert.deepEqual(h.quadPoints, WORD_QUAD);
  assert.deepEqual(h.color, [255, 235, 59]);
  assert.equal(h.flags, MARK_FLAGS);
  assert.equal(h.modificationDate, "D:20261213040506Z");
  // /T: 바이트에서 "/T (" "/T <" 수가 원본보다 늘지 않고(원본의 /Square 에 하나 있다), 우리 사전에는 키가 없다
  for (const pat of ["/T (", "/T <"]) assert.ok(countBytes(out.bytes, latin1(pat)) <= countBytes(src, latin1(pat)), pat);
  const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
  const mine = annotsOf(doc, 0).filter(ours);
  assert.equal(mine.length, 1);
  for (const d of mine) assert.equal(d.has(N("T")), false);
});

test("사전 모양: /Type /Annot, /F 4·28, /NM (modifypdf-obj-1), /P 는 그 쪽, /M 은 주입한 시각, 메모 /Name /Comment /Open false, /Popup 없음", async () => {
  const { out } = await build(await textDoc(), [mark("underline", WORD_QUAD, "#e53935"), note(200, 180, "안녕")]);
  const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
  const page = doc.getPages()[0]!;
  const [u, t] = annotsOf(doc, 0);
  assert.equal(subtypeOf(u!), "Underline");
  assert.equal(subtypeOf(t!), "Text");
  for (const [d, f, nm] of [[u!, 4, "modifypdf-obj-1"], [t!, 28, "modifypdf-obj-2"]] as const) {
    assert.equal(d.get(N("Type")), N("Annot"));
    assert.equal((d.get(N("F")) as PDFNumber).asNumber(), f);
    assert.equal((d.get(N("NM")) as PDFString).decodeText(), nm);
    assert.equal(d.get(N("P")), page.ref);
    assert.equal((d.get(N("M")) as PDFString).decodeText(), "D:20261213040506Z");
    assert.equal(d.has(N("Popup")), false);
    assert.equal(d.has(N("T")), false);
  }
  assert.deepEqual(nums(u!.get(N("C"))), [0.898, 0.2235, 0.2078]);
  assert.deepEqual(nums(t!.get(N("Rect"))), [200, 160, 220, 180]);
  assert.equal(t!.get(N("Name")), N("Comment"));
  assert.equal(String(t!.get(N("Open"))), "false");
  assert.ok(t!.get(N("Contents")) instanceof PDFHexString);
  assert.equal((t!.get(N("Contents")) as PDFHexString).decodeText(), "안녕");
});

test("모양 스트림: Form XObject, /BBox = /Rect, /Matrix 없음, 형광펜 그래픽 상태 /BM /Multiply /ca 0.5, 밑줄 /ca 1, 메모 /BBox [0 0 20 20]", async () => {
  const objs = [mark("highlight", WORD_QUAD, "#ffeb3b"), mark("strike", WORD_QUAD, "#e53935"), note(10, 190, "")];
  const { out } = await build(await textDoc(), objs);
  const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
  const [h, s, t] = annotsOf(doc, 0);
  for (const d of [h!, s!]) {
    const { dict } = appearanceOf(doc, d);
    assert.equal(dict.get(N("Subtype")), N("Form"));
    assert.deepEqual(nums(dict.get(N("BBox"))), nums(d.get(N("Rect"))));
    assert.equal(dict.has(N("Matrix")), false);
  }
  const gsOf = (d: PDFDict) => {
    const res = doc.context.lookup(appearanceOf(doc, d).dict.get(N("Resources"))) as PDFDict;
    return doc.context.lookup((doc.context.lookup(res.get(N("ExtGState"))) as PDFDict).get(N("MPAg0"))) as PDFDict;
  };
  assert.equal(gsOf(h!).get(N("BM")), N("Multiply"));
  assert.equal((gsOf(h!).get(N("ca")) as PDFNumber).asNumber(), 0.5);
  assert.equal((gsOf(s!).get(N("ca")) as PDFNumber).asNumber(), 1);
  assert.equal(gsOf(s!).has(N("BM")), false);
  const tn = appearanceOf(doc, t!);
  assert.deepEqual(nums(tn.dict.get(N("BBox"))), [0, 0, 20, 20]);
  assert.equal(tn.ops, noteAppearanceOps("#ffd54f"));
});

test("보이는 영역 원점이 0 이 아닌 쪽: 좌표는 쪽 공간 + box 원점", async () => {
  const { out } = await build(await textDoc({ box: [50, 70, 350, 270] }), [mark("highlight", WORD_QUAD), note(100, 150, "x")]);
  const list = await pdfjsAnnots(out.bytes);
  assert.deepEqual(list.find((a) => a.subtype === "Highlight")!.quadPoints, axisQuad(86, 164, 222, 194));
  assert.deepEqual(list.find((a) => a.subtype === "Text")!.rect, [150, 200, 170, 220]);
  // 그림: 글자(box 원점만큼 옮겨 찍었다) 위에 노랑
  const r = await drawPage(out.bytes, 1);
  const bg = r.at(50 + 165, 70 + 120);
  assert.ok(bg[0] > 240 && bg[2] < 190, String(bg));
});

// ── 그림(PDF.js·poppler) ──────────────────────────────

/** 글자 "HIGHLIGHT" 영역 안의 글자 화소·바탕 화소를 표시 없는 그림에서 골라, 표시 있는 그림에서 밝기·색을 본다 */
function judge(bare: (x: number, y: number) => number[], marked: (x: number, y: number) => number[]) {
  const ink: number[] = [], paper: number[][] = [];
  for (let y = 95; y < 123; y += 0.5) {
    for (let x = 37; x < 171; x += 0.5) {
      const b = bare(x, y);
      if (lum(b) < 64) ink.push(lum(marked(x, y)));
      else if (lum(b) >= 250) paper.push(marked(x, y));
    }
  }
  return { ink, paper };
}

test("글자 위 형광펜(PDF.js·poppler): 글자 화소는 검정에 가깝게(밝기 ≤ 96), 바탕은 노랑 계열 — pdftotext 는 아래 글을 그대로 읽는다", async () => {
  const src = await textDoc();
  const bare = (await build(src, [], { edit: (s) => rotatePages(rotatePages(s, ["a:0"], 90), ["a:0"], -90) })).out.bytes;
  const { out } = await build(src, [mark("highlight", WORD_QUAD, "#ffeb3b")]);
  // PDF.js 4배
  const pa = await drawPage(bare, 1, { scale: 4 }), pb = await drawPage(out.bytes, 1, { scale: 4 });
  const j = judge((x, y) => pa.at(x, y), (x, y) => pb.at(x, y));
  assert.ok(j.ink.length > 200 && j.paper.length > 1000, `표본 ${j.ink.length}/${j.paper.length}`);
  assert.ok(Math.max(...j.ink) <= 96, `PDF.js 글자 밝기 최대 ${Math.max(...j.ink)}`);
  for (const p of j.paper) assert.ok(p[0]! >= 245 && p[1]! >= 230 && p[2]! >= 130 && p[2]! <= 180, `PDF.js 바탕 ${p}`);
  // poppler 288dpi(4배) — 쪽 공간 → 화소: (x·4, (200 − y)·4)
  const qa = popplerRaster(bare, 1, 288), qb = popplerRaster(out.bytes, 1, 288);
  const at = (p: typeof qa) => (x: number, y: number) => p.at(Math.floor(x * 4), Math.floor((200 - y) * 4));
  const k = judge(at(qa), at(qb));
  assert.ok(k.ink.length > 200 && k.paper.length > 1000, `poppler 표본 ${k.ink.length}/${k.paper.length}`);
  assert.ok(Math.max(...k.ink) <= 96, `poppler 글자 밝기 최대 ${Math.max(...k.ink)}`);
  for (const p of k.paper) assert.ok(p[0]! >= 245 && p[1]! >= 230 && p[2]! >= 125 && p[2]! <= 180, `poppler 바탕 ${p}`);
  // 영역 밖은 그대로
  assert.deepEqual(pb.at(250, 170).slice(0, 3), [255, 255, 255]);
  assert.deepEqual(qb.at(250 * 4, 30 * 4), [255, 255, 255]);
  assert.ok(pdftotext(out.bytes).includes("HIGHLIGHT"));
});

test("밑줄·취소선·메모 그림: PDF.js 와 poppler 가 같은 자리에 색을 칠한다", async () => {
  const objs = [mark("underline", axisQuad(20, 20, 120, 40), "#ff0000"), mark("strike", axisQuad(150, 20, 250, 40), "#0000ff"), note(200, 190, "메모", "#00c000")];
  const { out } = await build(await textDoc(), objs);
  const pj = await drawPage(out.bytes, 1, { scale: 4 });
  const pp = popplerRaster(out.bytes, 1, 288);
  const pop = (x: number, y: number) => pp.at(Math.floor(x * 4), Math.floor((200 - y) * 4));
  const red = (p: readonly number[]) => p[0]! > 200 && p[1]! < 60 && p[2]! < 60;
  const blue = (p: readonly number[]) => p[2]! > 200 && p[0]! < 60 && p[1]! < 60;
  const white = (p: readonly number[]) => p[0]! > 245 && p[1]! > 245 && p[2]! > 245;
  for (const draw of [(x: number, y: number) => pj.at(x, y), pop]) {
    assert.ok(red(draw(70, 22)), `밑줄 중심선 y=22: ${draw(70, 22)}`);
    assert.ok(white(draw(70, 30)), `밑줄 위는 비었다: ${draw(70, 30)}`);
    assert.ok(blue(draw(200, 30)), `취소선 중심선 y=30: ${draw(200, 30)}`);
    assert.ok(white(draw(200, 22)), `취소선 아래는 비었다: ${draw(200, 22)}`);
    const icon = draw(205, 185);
    assert.ok(icon[1]! > 150 && icon[0]! < 60 && icon[2]! < 60, `메모 아이콘 바탕(초록) ${icon}`);
    assert.ok(white(draw(225, 185)), "메모 아이콘 오른쪽 밖");
  }
});

test("기울어진 형광펜(30°)·여러 줄: 사각형이 뒤틀리지 않는다(나비 모양이 아니다) — 네 변 안쪽 가까이와 가운데가 칠해지고, 줄 사이는 비었다", async () => {
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const at = (o: [number, number], along: number, up: number): [number, number] => [o[0] + along * c - up * s, o[1] + along * s + up * c];
  const quad = (o: [number, number]) => [...at(o, 0, 20), ...at(o, 100, 20), ...at(o, 0, 0), ...at(o, 100, 0)];
  // 두 줄: 둘째 줄은 첫째 줄에서 u 방향으로 40 위(줄 사이 20 이 빈다)
  const o1: [number, number] = [160, 5]; // 글자 "HIGHLIGHT"(y 100 위)와 겹치지 않는 자리
  const o0 = at(o1, 0, 40);
  const { out } = await build(await textDoc({ annots: "none" }), [mark("highlight", [...quad(o0), ...quad(o1)], "#0000ff")]);
  const pj = await drawPage(out.bytes, 1, { scale: 4 });
  const pp = popplerRaster(out.bytes, 1, 288);
  const pop = (x: number, y: number) => pp.at(Math.floor(x * 4), Math.floor((200 - y) * 4));
  const tinted = (p: readonly number[]) => p[0]! < 200 && p[2]! > 200; // 파랑을 곱하기 0.5 로: (127, 127, 255)
  const white = (p: readonly number[]) => p[0]! > 245 && p[1]! > 245 && p[2]! > 245;
  for (const [name, draw] of [["PDF.js", (x: number, y: number) => pj.at(x, y)], ["poppler", pop]] as const) {
    for (const o of [o0, o1]) {
      // 왼쪽·오른쪽 변의 가운데 바로 안쪽(나비 모양이면 비는 자리), 위·아래 변 가운데 안쪽, 가운데
      for (const [a, u] of [[2, 10], [98, 10], [50, 2], [50, 18], [50, 10]]) {
        const p = draw(...at(o, a!, u!));
        assert.ok(tinted(p), `${name} (${a}, ${u}) of ${o}: ${p}`);
      }
      for (const [a, u] of [[-3, 10], [103, 10], [50, 23], [50, -3]]) assert.ok(white(draw(...at(o, a!, u!))), `${name} 밖 (${a}, ${u}) of ${o}`);
    }
    // 두 줄 사이(o1 줄 위 20~40 사이)
    assert.ok(white(draw(...at(o1, 50, 30))), `${name} 줄 사이`);
    assert.ok(tinted(draw(...at(o1, 50, 45))), `${name} 둘째 줄`);
  }
  // PDF.js 는 기울어진 사각 영역을 축 정렬 상자로 바꿔 읽는다(getQuadPoints) — Rect 안이라 null 이 아니다
  const h = (await pdfjsAnnots(out.bytes)).find((a) => a.subtype === "Highlight")!;
  assert.equal(h.quadPoints?.length, 16);
});

// ── 기존 주석과 함께 ──────────────────────────────────

for (const kind of ["none", "direct", "indirect"] as ExistingAnnots[]) {
  test(`기존 /Annots(${kind}): 새 배열 = 기존 항목 + 새 주석(개체 차례), 기존 주석 객체는 바이트까지 그대로`, async () => {
    const src = await textDoc({ annots: kind });
    const { sources, state } = await session([["a", src]]);
    const plain = await PDFDocument.load((await buildDocument(sources, state, { now: NOW, forceRewrite: true })).bytes, { updateMetadata: false });
    const s = onPage(state, "a:0", [note(10, 190, "첫째"), mark("highlight", WORD_QUAD), mark("strike", WORD_QUAD)]);
    const doc = await PDFDocument.load((await buildDocument(sources, s, { now: NOW })).bytes, { updateMetadata: false });
    const before = annotsOf(plain, 0), after = annotsOf(doc, 0);
    assert.equal(after.length, before.length + 3);
    before.forEach((d, k) => assert.equal(after[k]!.toString(), d.toString(), `기존 ${k}`));
    assert.deepEqual(after.slice(before.length).map(subtypeOf), ["Text", "Highlight", "StrikeOut"]);
    // 새 배열은 쪽 사전에 직접(간접 배열 객체를 고치지 않는다)
    assert.ok(doc.getPages()[0]!.node.get(N("Annots")) instanceof PDFArray);
    if (kind === "indirect") {
      const oldRef = plain.getPages()[0]!.node.get(N("Annots")) as PDFRef;
      const old = doc.context.lookup(oldRef);
      assert.ok(old === undefined || (old instanceof PDFArray && old.size() === 1), "옛 간접 배열은 그대로이거나 닿지 않아 버려졌다");
    }
  });
}

test("나눠 쓰는 /Annots 배열(두 쪽): 1쪽에만 주석 → 2쪽 /Annots 항목 수 그대로", async () => {
  const { out } = await build(await textDoc({ pages: 2, annots: "shared" }), [mark("highlight", WORD_QUAD)]);
  const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
  assert.equal(annotsOf(doc, 0).length, 2);
  assert.equal(annotsOf(doc, 1).length, 1);
  assert.equal(subtypeOf(annotsOf(doc, 1)[0]!), "Square");
});

test("쪽을 돌린 뒤: 주석은 쪽 공간 그대로(쪽 /Rotate 만 바뀐다)", async () => {
  const { out } = await build(await textDoc({ rotate: 90 }), [mark("highlight", WORD_QUAD), note(20, 180, "x")], { edit: (s) => rotatePages(s, ["a:0"], 90) });
  const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
  assert.equal(doc.getPages()[0]!.getRotation().angle, 180);
  const list = await pdfjsAnnots(out.bytes);
  assert.deepEqual(list.find((a) => a.subtype === "Highlight")!.quadPoints, WORD_QUAD);
  assert.deepEqual(list.find((a) => a.subtype === "Text")!.rect, [20, 160, 40, 180]);
});

// ── 메모 글 ─────────────────────────────────────────

test("메모 글: 줄바꿈·한글·이모지·아주 긴 글·빈 글이 PDF.js 에서 그대로", async () => {
  const long = "가나다라마바사 ".repeat(1500);
  const texts = ["첫 줄\n둘째 줄\r\n셋째", "한글과 English 😀", long, ""];
  const { out } = await build(await textDoc(), texts.map((t, k) => note(10 + k * 30, 190, t)));
  const got = (await pdfjsAnnots(out.bytes)).filter((a) => a.subtype === "Text").map((a) => a.contents);
  assert.equal(got.length, 4);
  assert.equal(got[1], texts[1]);
  assert.equal(got[2], long);
  assert.equal(got[3], "");
  assert.equal(got[0]!.replace(/\r\n|\r/g, "\n"), texts[0]!.replace(/\r\n/g, "\n"));
});

test("암호 문서(열기 암호)에 메모 \"비밀 메모\": 결과 바이트·풀린 스트림 어디에도 평문(UTF-16BE·16진 글자)이 없고, 같은 암호로 연 PDF.js·pdf-lib 가 그대로 읽는다", async () => {
  const src = readFixture("ko-nanumgothic-open.pdf");
  const secret = "비밀 메모";
  const { out } = await build(src, [note(30, 100, secret), mark("highlight", axisQuad(30, 300, 200, 320))], { password: OPEN_PASSWORD });
  const hex = Array.from(utf16be(`﻿${secret}`), (b) => b.toString(16).padStart(2, "0")).join("");
  const needles = [utf16be(secret), latin1(hex), latin1(hex.toUpperCase()), latin1("modifypdf-obj-1"), latin1("D:20261213040506Z")];
  for (const n of needles) {
    assert.equal(countBytes(out.bytes, n), 0, `날바이트 ${Buffer.from(n).toString("latin1")}`);
    for (const part of inflatedStreams(out.bytes)) assert.equal(part.includes(Buffer.from(n)), false, `풀린 스트림 ${Buffer.from(n).toString("latin1")}`);
  }
  const list = await pdfjsAnnots(out.bytes, 1, OPEN_PASSWORD);
  const t = list.find((a) => a.subtype === "Text");
  assert.equal(t?.contents, secret);
  assert.equal(t?.modificationDate, "D:20261213040506Z");
  // pdf-lib 로 같은 암호로 풀어 /NM·/M·모양 스트림까지
  const doc = await loadPdf(out.bytes, OPEN_PASSWORD);
  const [n1, h] = annotsOf(doc, 0).filter(ours);
  assert.equal((n1!.get(N("NM")) as PDFString).decodeText(), "modifypdf-obj-1");
  assert.equal((n1!.get(N("Contents")) as PDFHexString).decodeText(), secret);
  assert.equal(appearanceOf(doc, n1!).ops, noteAppearanceOps("#ffd54f"));
  assert.ok(appearanceOf(doc, h!).ops.startsWith("/MPAg0 gs 1 0.9216 0.2314 rg"));
  // 그림: 같은 암호로 poppler·PDF.js 가 아이콘을 그린다
  const pj = await drawPage(out.bytes, 1, { password: OPEN_PASSWORD });
  const icon = pj.at(36, 97); // 아이콘 안 (6, 17) — 글줄(y 14·10·6) 밖
  assert.ok(icon[0] > 240 && icon[1] > 190 && icon[2] < 120, `PDF.js 아이콘 ${icon}`);
  // 대조: 암호 없는 문서에서는 같은 찾기로 16진 글이 보인다(찾기가 헛돌지 않는다)
  const plain = await build(await textDoc(), [note(30, 100, secret)]);
  assert.ok(await appearsAnywhere(plain.out.bytes, latin1(hex.toUpperCase())) || await appearsAnywhere(plain.out.bytes, latin1(hex)));
});

test("같은 입력 두 번 → 같은 바이트(주석 이름·날짜·모양이 결정적)", async () => {
  const src = await textDoc({ annots: "direct" });
  const objs = [mark("highlight", WORD_QUAD), mark("underline", WORD_QUAD), note(10, 190, "메모")];
  const a = (await build(src, objs)).out.bytes;
  const b = (await build(src, objs)).out.bytes;
  assert.deepEqual(b, a);
});

test("개체 번호에 문자열 구분 글자가 있어도 /NM 이 깨지지 않는다", async () => {
  const { sources, state } = await session([["a", await textDoc()]]);
  const s = onPage(state, "a:0", [note(10, 190, "x"), note(40, 190, "y")], ["obj-(1)\\", "obj-한글"]);
  const doc = await PDFDocument.load((await buildDocument(sources, s, { now: NOW })).bytes, { updateMetadata: false });
  const names = annotsOf(doc, 0).map((d) => (d.get(N("NM")) as PDFString | PDFHexString).decodeText());
  assert.deepEqual(names, ["modifypdf-obj-(1)\\", "modifypdf-obj-한글"]);
});

// ── 쪽 편집과 함께 ───────────────────────────────────

test("쪽을 옮긴 뒤·추출(subsetState)한 뒤: 주석이 그 쪽을 따라가고 다른 쪽에는 없다", async () => {
  const src = await textDoc({ pages: 3 });
  const { sources, state } = await session([["a", src]]);
  const s = onPage(state, "a:0", [mark("highlight", WORD_QUAD), note(10, 190, "따라간다")]);
  const moved = await buildDocument(sources, movePages(s, ["a:0"], null), { now: NOW });
  for (const [page, want] of [[1, 0], [2, 0], [3, 2]] as const) assert.equal((await pdfjsAnnots(moved.bytes, page)).length, want, `옮긴 뒤 ${page}쪽`);
  // 추출은 지금 순서대로 남긴다: 옮긴 상태에서 a:2, a:0 → 결과 1쪽 a:2, 2쪽 a:0
  const extracted = await buildDocument(sources, subsetState(movePages(s, ["a:0"], null), ["a:0", "a:2"]), { now: NOW });
  const doc = await PDFDocument.load(extracted.bytes, { updateMetadata: false });
  assert.equal(doc.getPageCount(), 2);
  assert.deepEqual(annotsOf(doc, 1).map(subtypeOf), ["Highlight", "Text"]);
  assert.equal(annotsOf(doc, 1)[0]!.get(N("P")), doc.getPages()[1]!.ref, "/P 는 결과의 그 쪽");
  assert.equal(annotsOf(doc, 0).length, 0);
});

test("A4 같은 쪽 객체가 트리에 두 자리 + 셋째 자리에만 주석 → 같은 원본 잎의 다른 자리에는 주석이 없다", async () => {
  const { sources, state } = await session([["a", await oddTreeDoc("dup")]]);
  assert.deepEqual(state.order, ["a:0", "a:1", "a:2"]);
  const s = onPage(state, "a:2", [mark("highlight", axisQuad(20, 20, 80, 40)), note(10, 190, "x")]);
  const out = await buildDocument(sources, s, { now: NOW });
  const counts = [];
  for (const p of [1, 2, 3]) counts.push((await pdfjsAnnots(out.bytes, p)).filter((a) => a.subtype === "Highlight" || a.subtype === "Text").length);
  assert.equal(counts[2], 2);
  assert.equal(counts[0], 0, `자리별 수 ${counts}`);
});
