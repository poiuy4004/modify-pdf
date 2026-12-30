// 줄의 잉크 상자(4단계 B 과제 12b): 줄 상자(box — 전진폭으로 셈)에 글자마다의 글리프 윤곽 경계를 더한 것. 윤곽은 내장 폰트 프로그램
// (TrueType·CFF — fontkit)·Type 3 의 d1 에서 읽고, 읽지 못하면 box 그대로 + inkKnown false. PDF.js 가 따로 그린 잉크가 ink 안에 드는지도 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { groupLines, type Line, type PageRotation } from "./line-group.ts";
import { fontReaderWork } from "./line-font.ts";
import { lineDoc, readPage, simpleFont, type0Font } from "./test-support/line-docs.ts";
import { boxPixels, inkDoc, inkPixels, pixelsInside, withUnitsPerEm } from "./test-support/ink-docs.ts";
import { rasterPage } from "./test-support/pdfjs-raster.ts";

const SCALE = 4;
const DOT = "̇";

async function linesOf(bytes: Uint8Array, rotate: PageRotation = 0): Promise<Line[]> {
  return groupLines((await readPage(await PDFDocument.load(bytes, { updateMetadata: false })))!, rotate);
}

/** PDF.js 가 그린 잉크가 줄 ink 안(1화소 여유)에 들고, 줄 box 는 그 잉크를 다 덮지 못하는가 */
async function pdfjsInk(bytes: Uint8Array, line: Line): Promise<{ inside: boolean; boxCovers: boolean }> {
  const r = await rasterPage(bytes, 1, SCALE);
  const drawn = inkPixels(r);
  assert.ok(drawn !== null, "PDF.js 가 아무것도 그리지 않았다");
  return { inside: pixelsInside(drawn, boxPixels(r, line.ink)), boxCovers: pixelsInside(drawn, boxPixels(r, line.box)) };
}

const contains = (outer: readonly number[], inner: readonly number[]): boolean =>
  outer[0]! <= inner[0]! && outer[1]! <= inner[1]! && outer[2]! >= inner[2]! && outer[3]! >= inner[3]!;

test("CFF(본고딕) 결합 점: 전진폭 0 인 점의 잉크가 box 밖이고 ink 는 그것을 덮는다(PDF.js 잉크 ⊆ ink)", async () => {
  const bytes = await inkDoc("sans-400", `가${DOT}`, (h, f) => `BT ${f} 20 Tf 100 700 Td ${h(`가${DOT}`)} Tj ET`);
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(contains(l!.ink, l!.box), "ink ⊇ box");
  // 점은 원점(가 끝 = 100 + 18.4)에서 +4.1~+7.9pt·기준선 위 13.2~16.9pt — 줄 상자 오른쪽(118.4)을 넘는다
  assert.ok(l!.ink[2] > l!.box[2] + 3, JSON.stringify([l!.box, l!.ink]));
  const p = await pdfjsInk(bytes, l!);
  assert.equal(p.inside, true);
  assert.equal(p.boxCovers, false, "box 는 점을 덮지 못한다(고치기 전의 결함)");
});

test("꼬리가 긴 글자: g 의 아래(0.25em)·j 의 왼쪽(원점 앞)까지 ink 에 든다", async () => {
  const bytes = await inkDoc("sans-400", "jg", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("jg")} Tj ET`);
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(l!.ink[0] < 100 - 0.8, `j 왼쪽 ${l!.ink[0]}`); // j minX −44/1000 × 20 = −0.88
  assert.ok(l!.ink[1] < 700 - 4.9, `g 아래 ${l!.ink[1]}`); // g minY −250/1000 × 20 = −5(box 는 −4.4)
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

test("TrueType(나눔 펜): 전진폭(/W)을 윤곽보다 좁게 적어도 ink 는 윤곽 끝까지", async () => {
  const bytes = await inkDoc("pen-400", "가", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("가")} Tj ET`, { w: [1, [100]] });
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(Math.abs(l!.box[2] - 102) < 1e-6, `box 끝은 폭 100 → ${l!.box[2]}`);
  // 나눔 펜 "가" 윤곽 x 28~656 → 100.56~113.12, y 124~645 → 702.48~712.9
  assert.ok(Math.abs(l!.ink[2] - 113.12) < 1e-6, `ink 끝 ${l!.ink[2]}`);
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

test("Tz·Ts·기울인 글자 행렬: 윤곽을 글자 공간 → 쪽 좌표로 옮긴다(PDF.js 잉크 ⊆ ink)", async () => {
  const tz = await inkDoc("sans-400", `jg${DOT}`, (h, f) => `BT ${f} 20 Tf 50 Tz 3 Ts 100 700 Td ${h(`jg${DOT}`)} Tj ET`);
  const [a] = await linesOf(tz);
  assert.equal(a!.inkKnown, true);
  assert.equal((await pdfjsInk(tz, a!)).inside, true);
  // 점(전진 0)의 원점 = 줄 상자 끝. 점 윤곽 오른쪽 393(1/1000) → 가로는 Tz 50 으로 반: 393 × 20/1000 × 0.5 = 3.93.
  // g 아래 −250 → Ts 3 만큼 올라간 기준선 703 에서 −5 = 698
  assert.ok(Math.abs(a!.ink[2] - a!.box[2] - 3.93) < 1e-6, `Tz: ${a!.ink[2] - a!.box[2]}`);
  assert.ok(Math.abs(a!.ink[1] - 698) < 1e-6, `Ts: ${a!.ink[1]}`);
  const skew = await inkDoc("sans-400", `jg${DOT}`, (h, f) => `BT ${f} 1 Tf 20 0 8 20 100 700 Tm ${h(`jg${DOT}`)} Tj ET`);
  const [b] = await linesOf(skew);
  assert.equal(b!.block, "rotated");
  assert.equal(b!.inkKnown, true);
  assert.equal((await pdfjsInk(skew, b!)).inside, true);
});

test("쪽 /Rotate 90: 바로 선 줄(쪽 좌표 +y 로 찍은 글)의 ink 도 PDF.js 잉크를 덮는다", async () => {
  const bytes = await inkDoc("sans-400", `jg${DOT}`, (h, f) => `BT ${f} 1 Tf 0 20 -20 0 300 100 Tm ${h(`jg${DOT}`)} Tj ET`, { rotate: 90 });
  const [l] = await linesOf(bytes, 90);
  assert.equal(l!.block, null);
  assert.equal(l!.inkKnown, true);
  assert.ok(contains(l!.ink, l!.box));
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

/** Type 3 폰트 하나(코드 65 → /a, 66 → /b)의 문서. procs: 글리프 이름 → 절차 */
async function type3Doc(procs: Record<string, string>, fontBBox = "0 0 1000 1000", fontMatrix = "0.001 0 0 0.001 0 0"): Promise<Uint8Array> {
  const names = Object.keys(procs).map((n) => `/${n}`).join(" ");
  const charProcs = Object.entries(procs).map(([n, body], i) => `/${n} ${10 + i} 0 R`).join(" ");
  const objs = Object.values(procs).map((body, i) => `${10 + i} 0 obj << /Length ${body.length} >> stream\n${body}\nendstream endobj`);
  const content = "BT /T3 20 Tf 100 700 Td (AB) Tj ET";
  const parts = [
    "%PDF-1.7",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /T3 5 0 R >> >> /Contents 4 0 R >> endobj",
    `4 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj`,
    `5 0 obj << /Type /Font /Subtype /Type3 /FontBBox [${fontBBox}] /FontMatrix [${fontMatrix}] /CharProcs << ${charProcs} >> ` +
      `/Encoding << /Type /Encoding /Differences [65 ${names}] >> /FirstChar 65 /LastChar 66 /Widths [500 500] >> endobj`,
    ...objs,
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ];
  const doc = await PDFDocument.load(new TextEncoder().encode(parts.join("\n")), { updateMetadata: false });
  return doc.save({ useObjectStreams: false });
}

test("Type 3: d1 의 bbox 를 FontMatrix 로 옮겨 쓰고, d0 이면 FontBBox", async () => {
  // a: d1 상자가 위로 1.5em(30pt). b: d0 → FontBBox(0~1em)
  const bytes = await type3Doc({ a: "500 0 0 0 500 1500 d1 0 0 500 1500 re f", b: "500 0 d0 0 0 500 1000 re f" });
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(Math.abs(l!.ink[3] - 730) < 1e-6, `ink 위 ${l!.ink[3]}`);
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
  // d0 글자만: FontBBox(위 2em = 40pt)
  const d0 = await type3Doc({ a: "500 0 d0 0 0 500 1000 re f", b: "500 0 d0 0 0 500 1000 re f" }, "0 -100 1000 2000");
  const [m] = await linesOf(d0);
  assert.equal(m!.inkKnown, true);
  assert.deepEqual([m!.ink[1], m!.ink[3]].map((v) => Math.round(v * 1e6) / 1e6), [Math.min(m!.box[1], 698), 740]);
});

test("Type 3: 병적인 bbox(줄 크기의 몇 배)·절차가 없는 글자는 box 로 대신하고 inkKnown false", async () => {
  const huge = await type3Doc({ a: "500 0 0 0 500 99999999 d1 0 0 500 500 re f", b: "500 0 0 0 500 500 d1 0 0 500 500 re f" });
  const [h] = await linesOf(huge);
  assert.equal(h!.inkKnown, false);
  assert.deepEqual(h!.ink, h!.box);
  const missing = await type3Doc({ a: "500 0 0 0 500 500 d1 0 0 500 500 re f" });
  const [m] = await linesOf(missing);
  assert.equal(m!.inkKnown, false);
});

test("내장 안 된 폰트: ink = box, inkKnown false", async () => {
  const simple = await lineDoc(["BT /F1 20 Tf 100 700 Td (Ag) Tj ET"], (c) => ({ F1: simpleFont(c) }));
  const [a] = groupLines((await readPage(simple))!);
  assert.equal(a!.inkKnown, false);
  assert.deepEqual(a!.ink, a!.box);
  // 기술자에 /FontFile2 가 있어도 읽을 수 없는 프로그램(바이트 하나)이면 모름
  const broken = await lineDoc(["BT /F1 20 Tf 100 700 Td <0041> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true }) }));
  const [b] = groupLines((await readPage(broken))!);
  assert.equal(b!.inkKnown, false);
  assert.deepEqual(b!.ink, b!.box);
});

test("선형: 같은 글리프를 2,000번 찍어도 윤곽은 글리프마다 한 번만 읽는다", async () => {
  const text = "가".repeat(2000);
  const bytes = await inkDoc("sans-400", "가j", (h, f) => `BT ${f} 1 Tf 0.01 0 0 0.01 10 700 Tm ${h(text)} Tj ${h("j")} Tj ET`);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const { createFontReader } = await import("./line-font.ts");
  const { nodeCMaps } = await import("./test-support/line-docs.ts");
  const { resourceView } = await import("./line-resources.ts");
  const { readGlyphs } = await import("./line-glyphs.ts");
  const { readPageContent } = await import("./page-content.ts");
  const reader = createFontReader(doc.context, nodeCMaps);
  const leaf = doc.getPage(0).node;
  const read = readGlyphs(readPageContent(doc.context, leaf)!.bytes, await resourceView(doc.context, leaf.Resources(), reader))!;
  const lines = groupLines(read);
  assert.equal(lines.reduce((n, l) => n + l.last - l.first + 1, 0), 2001);
  assert.ok(lines.every((l) => l.inkKnown));
  assert.equal(fontReaderWork(reader)!.outlines, 2);
});

test("Type1C(이름으로 짠 CFF): 인코딩의 글리프 이름 → charset 번호의 윤곽, charset 에 없는 이름은 모름", async () => {
  const { nameKeyedCff } = await import("./test-support/ink-docs.ts");
  const cff = nameKeyedCff([{ sid: 66, rect: [100, -300, 500, 1200] }]); // "a" 만
  const make = async (text: string): Promise<Uint8Array> => {
    const doc = await lineDoc([`BT /F1 20 Tf 100 700 Td (${text}) Tj ET`], (c) => ({ F1: simpleFont(c, { first: 97, last: 98, widths: [500, 500] }) }));
    // 기술자에 /FontFile3 /Type1C 를 단다
    const { PDFName, PDFDict } = await import("@cantoo/pdf-lib");
    for (const [, o] of doc.context.enumerateIndirectObjects()) {
      if (o instanceof PDFDict && o.get(PDFName.of("Type"))?.toString() === "/FontDescriptor") {
        o.set(PDFName.of("FontFile3"), doc.context.register(doc.context.stream(cff, { Subtype: "Type1C" })));
      }
    }
    return doc.save({ useObjectStreams: false });
  };
  const a = await make("a");
  const [l] = await linesOf(a);
  assert.equal(l!.inkKnown, true);
  // y −300~1200 → 694~724(box 위 717.6 을 넘는다), x 100~500 → 102~110
  assert.deepEqual(l!.ink.map((v) => Math.round(v * 1e6) / 1e6), [100, 694, 110, 724]);
  assert.equal((await pdfjsInk(a, l!)).inside, true);
  const [b] = await linesOf(await make("b"));
  assert.equal(b!.inkKnown, false);
});

/** 저장한 문서의 글꼴 사전을 고친다(합성 폰트: top = Type0 사전, kid = CIDFont 사전) */
async function patchFonts(bytes: Uint8Array, change: (doc: PDFDocument, top: import("@cantoo/pdf-lib").PDFDict, kid: import("@cantoo/pdf-lib").PDFDict) => void): Promise<Uint8Array> {
  const { PDFDict, PDFName, PDFArray } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const kids = o instanceof PDFDict ? doc.context.lookup(o.get(PDFName.of("DescendantFonts"))) : undefined;
    if (o instanceof PDFDict && kids instanceof PDFArray) change(doc, o, doc.context.lookup(kids.get(0)) as import("@cantoo/pdf-lib").PDFDict);
  }
  return doc.save({ useObjectStreams: false });
}

test("CIDToGIDMap 스트림(TrueType)은 CID → 글리프 번호 표로 읽고, 표 밖 CID 는 모름", async () => {
  const { PDFName } = await import("@cantoo/pdf-lib");
  const base = await inkDoc("pen-400", "가", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("가")} Tj ET`);
  const [plain] = await linesOf(base);
  // CID 5 → 글리프 1(가). 내용은 <0005>
  const mapped = await patchFonts(base, (doc, _top, kid) => {
    kid.set(PDFName.of("CIDToGIDMap"), doc.context.register(doc.context.stream(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1))));
    const page = doc.getPage(0).node;
    page.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(`BT ${(page.Resources()!.lookup(PDFName.of("Font")) as import("@cantoo/pdf-lib").PDFDict).keys()[0]} 20 Tf 100 700 Td <0005> Tj ET`)));
  });
  const [m] = await linesOf(mapped);
  assert.equal(m!.inkKnown, true);
  assert.deepEqual([m!.ink[1], m!.ink[3]], [plain!.ink[1], plain!.ink[3]]);
  // 표 밖 CID 는 모름
  const outside = await patchFonts(mapped, (doc, _top, kid) => kid.set(PDFName.of("CIDToGIDMap"), doc.context.register(doc.context.stream(Uint8Array.of(0, 0)))));
  assert.equal((await linesOf(outside))[0]!.inkKnown, false);
});

test("type0Ink: CFF 는 /Identity-H·CIDToGIDMap 없음일 때만, CID 폰트는 charset 으로 번호를 찾는다", async () => {
  const { type0Ink } = await import("./line-font-ink.ts");
  const seen: number[] = [];
  const outlines = (cid: boolean) => () => ({
    kind: "cff" as const, cid, box: (gid: number) => (seen.push(gid), [0, 0, gid, 1] as const), gidOfCid: (c: number) => (c === 7 ? 3 : null), gidOfName: () => null, cmap31: () => null,
  });
  const u = { code: 7, bytes: 2 };
  assert.deepEqual(type0Ink(outlines(true), (x) => x.code, null, true)(u), [0, 0, 3, 1]);
  assert.equal(type0Ink(outlines(true), (x) => x.code, null, false)(u), null);
  assert.equal(type0Ink(outlines(true), (x) => x.code, Uint8Array.of(0, 0), true)(u), null);
  assert.deepEqual(type0Ink(outlines(false), (x) => x.code, null, true)(u), [0, 0, 7, 1]);
  assert.equal(type0Ink(outlines(true), (x) => x.code, "bad", true)(u), null);
  assert.deepEqual(seen, [3, 7]);
});

test("cidMatrix: 위 사전이 0.001 꼴이면 FD, FD 가 0.001 꼴이면 위, 둘 다 아니면 곱 — 대각이 아니면 모름", async () => {
  const { cidMatrix } = await import("./line-font-program.ts");
  const d = [0.001, 0, 0, 0.001, 0, 0] as const, k = [1 / 2048, 0, 0, 1 / 2048, 0, 0] as const, one = [1, 0, 0, 1, 0, 0] as const;
  assert.deepEqual(cidMatrix(d, d), d);
  assert.deepEqual(cidMatrix(d, k), k);
  assert.deepEqual(cidMatrix(one, d), one); // 갈 수 없는 경우(위만 적음 / 둘 다 적음)는 더 큰 쪽
  assert.deepEqual(cidMatrix(one, k), [1 / 2048, 0, 0, 1 / 2048, 0, 0]);
  assert.equal(cidMatrix([0.001, 0.0001, 0, 0.001, 0, 0], d), null);
});

test("saneInk: NaN·무한·뒤집힘·INK_MAX_EM(4em) 넘는 값은 모름", async () => {
  const { saneInk } = await import("./line-font-ink.ts");
  assert.deepEqual(saneInk([-4000, -10, 4000, 10]), [-4000, -10, 4000, 10]);
  assert.equal(saneInk([-4001, 0, 0, 1]), null);
  assert.equal(saneInk([0, 0, Number.NaN, 1]), null);
  assert.equal(saneInk([0, 0, Infinity, 1]), null);
  assert.equal(saneInk([5, 0, 4, 1]), null);
  assert.equal(saneInk("empty"), "empty");
});

test("그리는 것이 없는 글리프(빈칸)는 잉크에 더하지 않고 inkKnown 도 그대로 true", async () => {
  const bytes = await inkDoc("sans-400", "a b", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("a b")} Tj ET`);
  const [l] = await linesOf(bytes);
  assert.equal(l!.text, "a b");
  assert.equal(l!.inkKnown, true);
});

test("linePageInfo: 편집 없는 줄 정보는 줄의 잉크 상자·윤곽 앎을 그대로, 고친 줄은 고친 뒤 글자의 잉크(결합 점까지)", async () => {
  const { modelOf } = await import("./test-support/line-docs.ts");
  const { applyLineEdits, linePageInfo } = await import("./line-apply.ts");
  const { noRelayout } = await import("./test-support/line-docs.ts");
  const bytes = await inkDoc("sans-400", `가나${DOT}`, (h, f) => `BT ${f} 20 Tf 100 700 Td ${h(`나가${DOT}`)} Tj ET`);
  const m = await modelOf(await PDFDocument.load(bytes, { updateMetadata: false }));
  const view = { rotation: 0 as const, annots: [] };
  const before = linePageInfo(m, [], null, view).lines[0]!;
  assert.deepEqual([before.ink, before.inkKnown], [m.lines[0]!.ink, true]);
  assert.ok(before.ink[2] > before.box[2] + 3, "끝의 점이 box 밖");
  // "나가̇" → "가가̇"(같은 폭의 글자로 바꾸기 — 원점 유지): 고친 줄의 잉크도 끝의 점까지
  const e = [{ line: 0, print: m.lines[0]!.print, text: `가가${DOT}` }];
  const r = applyLineEdits(m, e, noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  const after = linePageInfo(m, e, r, view).lines[0]!;
  assert.equal(after.inkKnown, true);
  assert.ok(after.ink[2] > after.box[2] + 3, JSON.stringify([after.box, after.ink]));
});

test("linePageInfo: 고친 줄의 잉크는 고친 뒤 글자의 윤곽이다(원래 줄의 잉크를 그대로 쓰지 않는다)", async () => {
  const { modelOf, noRelayout } = await import("./test-support/line-docs.ts");
  const { applyLineEdits, linePageInfo } = await import("./line-apply.ts");
  // 본고딕 i·j 는 전진폭이 같고(275) j 만 원점 앞(−44)으로 잉크가 나간다: "jl" → "il" 은 원점 유지, 잉크 왼쪽은 100 − 0.88 → box 왼쪽
  const bytes = await inkDoc("sans-400", "ijl", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("jl")} Tj ET BT ${f} 20 Tf 100 600 Td ${h("i")} Tj ET`);
  const m = await modelOf(await PDFDocument.load(bytes, { updateMetadata: false }));
  const view = { rotation: 0 as const, annots: [] };
  const before = linePageInfo(m, [], null, view).lines[0]!;
  assert.ok(Math.abs(before.ink[0] - 99.12) < 1e-6, `${before.ink[0]}`);
  const e = [{ line: 0, print: m.lines[0]!.print, text: "il" }];
  const r = applyLineEdits(m, e, noRelayout);
  assert.equal(r.outcomes[0]!.ok, true, JSON.stringify(r.outcomes[0]));
  const after = linePageInfo(m, e, r, view).lines[0]!;
  assert.equal(after.inkKnown, true);
  assert.equal(after.ink[0], after.box[0], JSON.stringify([after.box, after.ink]));
});

// ── 수정 1회차 ──

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

test("Type 3 FontMatrix 0.0005: d1·FontBBox 를 그 배율로 옮긴다(정확값, PDF.js 잉크 ⊆ ink)", async () => {
  // a: d1 [0 0 1000 3000] → 원점 100 에서 오른쪽 1000 × 0.0005 × 20 = 10, 위 3000 × 0.0005 × 20 = 30
  // b: d0 → FontBBox [0 0 1000 1000], 원점 = 100 + 폭 500 × 0.0005 × 20 = 105 → 오른쪽 115
  const bytes = await type3Doc({ a: "1000 0 0 0 1000 3000 d1 0 0 1000 3000 re f", b: "500 0 d0 0 0 1000 1000 re f" }, "0 0 1000 1000", "0.0005 0 0 0.0005 0 0");
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(near(l!.ink[3], 730), `위 ${l!.ink[3]}`);
  assert.ok(near(l!.ink[2], 115), `오른쪽 ${l!.ink[2]}`);
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

test("TrueType unitsPerEm 2000(시험 안에서 고친 나눔 펜 사본): 윤곽을 1/2000 로 옮긴다(정확값, PDF.js 잉크 ⊆ ink)", async () => {
  // "가" 윤곽 x 28~656 → 1/1000 글자 공간 14~328 → 20pt: 100.28~106.56. 폭은 /W 100(→ box 끝 102)
  const bytes = await inkDoc("pen-400", "가", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("가")} Tj ET`, { w: [1, [100]], program: (b) => withUnitsPerEm(b, 2000) });
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, true);
  assert.ok(near(l!.box[2], 102), `box ${l!.box[2]}`);
  assert.ok(near(l!.ink[2], 106.56), `ink 끝 ${l!.ink[2]}`);
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

test("Type 3: 넓이 없는 FontBBox([0 0 0 0])의 d0 글자는 모름", async () => {
  const bytes = await type3Doc({ a: "500 0 d0 0 0 500 1000 re f", b: "500 0 d0 0 0 500 1000 re f" }, "0 0 0 0");
  const [l] = await linesOf(bytes);
  assert.equal(l!.inkKnown, false);
  assert.deepEqual(l!.ink, l!.box);
});

test("TrueType 의 길이 0 글리프(나눔 펜 빈칸): PDF.js 는 그 글자를 그리지 않는다(isInFont false) — 그리는 것 없음, inkKnown true", async () => {
  const bytes = await inkDoc("pen-400", "가 ", (h, f) => `BT ${f} 20 Tf 100 700 Td ${h("가 가")} Tj ET`);
  const [l] = await linesOf(bytes);
  assert.equal(l!.text, "가 가");
  assert.equal(l!.inkKnown, true);
  assert.equal((await pdfjsInk(bytes, l!)).inside, true);
});

/** 획 여유 단위 시험용 글자(쓰는 칸만) */
function fakeGlyph(mode: number, width: string, join: string, hScale = 1, stroke = "DeviceGray|G 0"): import("./line-glyphs.ts").Glyph {
  return {
    unit: { code: 1, bytes: 1 }, x: 100, y: 700,
    font: { vertical: false, ink: () => [0, 0, 500, 700] },
    state: { size: 20, hScale, mode },
    paint: { width, join, stroke },
  } as unknown as import("./line-glyphs.ts").Glyph;
}

test("strokePad: 두 렌더러(PDF 규칙 — CTM 의 w/2, PDF.js — Tz·Tm·CTM 의 w/(2|Tm x|)) 가운데 큰 것", async () => {
  const { strokePad, glyphInk } = await import("./line-ink.ts");
  const I = [1, 0, 0, 1] as const;
  const pad = (g: ReturnType<typeof fakeGlyph>, tm: readonly number[], ctm: readonly number[]) => {
    const frame = [tm[0]! * ctm[0]! + tm[1]! * ctm[2]!, tm[0]! * ctm[1]! + tm[1]! * ctm[3]!, tm[2]! * ctm[0]! + tm[3]! * ctm[2]!, tm[2]! * ctm[1]! + tm[3]! * ctm[3]!] as const;
    return strokePad(g, { frame, tm: tm as never, ctm: ctm as never });
  };
  const round = fakeGlyph(2, "4", "1");
  assert.deepEqual(pad(round, I, I), [2, 2]);
  assert.deepEqual(pad(fakeGlyph(1, "4", "2"), I, [2, 0, 0, 2]), [4, 4]);
  // 세로로 세 배 늘린 Tm: PDF.js 는 획도 세로로 늘린다(2 × 3) — PDF 규칙(2)보다 크다
  assert.deepEqual(pad(round, [1, 0, 0, 3], I), [2, 6]);
  // 가로로 두 배인 Tm: PDF.js 는 세로 획을 반으로(1) — PDF 규칙(2)이 크다
  assert.deepEqual(pad(round, [2, 0, 0, 1], I), [2, 2]);
  // Tz 50 + 가로 두 배 Tm: PDF.js 가로 = 1 × hypot(0.5 × 2, 0) = 1 < 2
  assert.deepEqual(pad(fakeGlyph(2, "4", "1", 0.5), [2, 0, 0, 1], I), [2, 2]);
  // Tz 200: PDF.js 는 획도 가로로 두 배(2 × 2) — PDF 규칙(2)보다 크다
  assert.deepEqual(pad(fakeGlyph(2, "4", "1", 2), I, I), [4, 2]);
  // 채움·안 보임·자르기만: 여유 없음
  for (const mode of [0, 3, 4, 7]) assert.deepEqual(pad(fakeGlyph(mode, "4", "0"), I, I), [0, 0]);
  // 뾰족 이음·굵기 0·모르는 값: 모름
  for (const [w, j] of [["4", "0"], ["0", "1"], ["", "1"], ["4", ""], ["-1", "1"]] as const) assert.equal(pad(fakeGlyph(1, w, j), I, I), null, `${w} ${j}`);
  // 글자 잉크에 더해진다: [0 0 500 700] × 20/1000 = [100 700 110 714] → 사방 2
  assert.deepEqual(glyphInk(round, { frame: I, tm: I, ctm: I }), [98, 698, 112, 716]);
});

/** 본고딕 "가" 를 ops(Tr·w·j 등)·글자 행렬로 찍은 줄 */
async function strokeLine(ops: string, at = "100 700 Td"): Promise<{ line: Line; bytes: Uint8Array }> {
  const bytes = await inkDoc("sans-400", "가", (h, f) => `BT ${f} 20 Tf ${at} ${ops} ${h("가")} Tj ET`);
  const [line] = await linesOf(bytes);
  return { line: line!, bytes };
}

test("획 모드(Tr 2·1, 둥근 이음): PDF.js 가 그린 획 잉크 ⊆ ink — 세로로 늘린 Tm 에서도", async () => {
  for (const [ops, at] of [["2 Tr 1 j 4 w", "100 700 Td"], ["1 Tr 1 j 3 w", "1 0 0 3 100 600 Tm"], ["2 Tr 2 j 4 w 200 Tz", "100 700 Td"], ["1 Tr 1 j 3 w", "2 0 0 1 100 700 Tm"]] as const) {
    const fill = (await strokeLine("", at)).line;
    const { line, bytes } = await strokeLine(ops, at);
    assert.equal(line.inkKnown, true, ops);
    assert.ok(line.ink[3] > fill.ink[3] && line.ink[2] > fill.ink[2], `${fill.ink} → ${line.ink}`);
    assert.equal((await pdfjsInk(bytes, line)).inside, true, ops);
  }
  // 뾰족 이음(기본)은 모름
  assert.equal((await strokeLine("1 Tr 4 w")).line.inkKnown, false);
});

test("strokePad: 패턴 획(획 색 공간 Pattern 또는 SCN 의 이름 피연산자)은 모름 — PDF.js 는 굵기를 패턴 행렬로 다시 맞춘다(수정 2)", async () => {
  const { strokePad } = await import("./line-ink.ts");
  const I = [1, 0, 0, 1] as const;
  const f = { frame: I, tm: I, ctm: I };
  assert.equal(strokePad(fakeGlyph(2, "4", "1", 1, "/Pattern|SCN /P0"), f), null);
  assert.equal(strokePad(fakeGlyph(2, "4", "1", 1, "/CS0|SCN 0.5 /P1"), f), null);
  assert.equal(strokePad(fakeGlyph(1, "4", "1", 1, "/Pattern|CS /Pattern"), f), null);
  assert.deepEqual(strokePad(fakeGlyph(2, "4", "1", 1, "DeviceRGB|RG 1 0 0"), f), [2, 2]);
  assert.deepEqual(strokePad(fakeGlyph(2, "4", "1", 1, "/CS0|SCN 0.2 0.3 0.4"), f), [2, 2]);
  // 채움만이면 획 색은 보지 않는다
  assert.deepEqual(strokePad(fakeGlyph(0, "4", "1", 1, "/Pattern|SCN /P0"), f), [0, 0]);
});
