// 폼 호출 나무 읽기(5단계 B2 과제 7 — 계획 D12·D13·D14·D16, 개정 1 I7~I10) 시험. redactDoc 문서에 폼을 손으로 붙여 쪽 읽기·훑기와 함께 readFormCalls 를 부른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFContext, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import { REDACT_FORM_CALLS_PER_PAGE } from "../core/redact-limits.ts";
import { pageResources } from "./build-resource-graph.ts";
import { createFontReader } from "./line-font.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { readGlyphs, type Glyph, type PageRead } from "./line-glyphs.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { checkRunMatch, readFormCalls, type FormCall, type FormLimits, type FormTree } from "./redact-form-read.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { redactDoc, reopen } from "./test-support/redact-docs.ts";

interface FormSpec {
  readonly bbox?: readonly number[];
  readonly matrix?: readonly number[];
  /** 자원 사전 값(없으면 쪽 글꼴만 담은 자원, null 이면 /Resources 없음) */
  readonly res?: Record<string, unknown> | null;
  /** false 면 /Subtype 을 두지 않는다 */
  readonly subtype?: boolean;
  readonly filter?: string;
}

/** 쪽 글꼴 사전(F1)을 그대로 담은 폼 자원 */
const pageFonts = (doc: PDFDocument): PDFDict => doc.context.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("Font"))) as PDFDict;

function form(doc: PDFDocument, content: string, spec: FormSpec = {}): PDFRef {
  const ctx = doc.context;
  const dict: Record<string, unknown> = { Type: "XObject", BBox: [...(spec.bbox ?? [0, 0, 200, 200])] };
  if (spec.subtype !== false) dict.Subtype = "Form";
  if (spec.matrix !== undefined) dict.Matrix = [...spec.matrix];
  if (spec.filter !== undefined) dict.Filter = spec.filter;
  const s = ctx.stream(content, dict as never);
  if (spec.res !== null) s.dict.set(PDFName.of("Resources"), ctx.obj({ Font: pageFonts(doc), ...(spec.res ?? {}) } as never));
  return ctx.register(s);
}

/** 폼 스트림의 자원 사전(없으면 만든다) */
function resOf(ctx: PDFContext, ref: PDFRef): PDFDict {
  const s = ctx.lookup(ref) as PDFStream;
  let d = ctx.lookup(s.dict.get(PDFName.of("Resources")));
  if (!(d instanceof PDFDict)) s.dict.set(PDFName.of("Resources"), (d = ctx.obj({})));
  return d as PDFDict;
}

const setXObjects = (doc: PDFDocument, entries: Record<string, PDFRef>): void => {
  doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), doc.context.obj(entries));
};

/** 쪽 하나짜리 문서를 만들고 쪽 읽기·훑기·폼 나무를 함께 낸다(limits 를 주면 상한을 바꾼다) */
async function treeOf(page: string, tweak: (doc: PDFDocument) => void, limits?: FormLimits) {
  const doc = await reopen(await redactDoc([page], (d) => tweak(d)));
  const ctx = doc.context;
  const leaf = doc.getPage(0).node;
  const resources = pageResources(ctx, leaf);
  const content = readPageContent(ctx, leaf)!.bytes;
  const res = await resourceView(ctx, resources, createFontReader(ctx, nodeCMaps));
  const items = scanPage(ctx, content, resources);
  assert.notEqual(items, "unreadable");
  const tree = readFormCalls(ctx, content, resources, res, items as readonly ScanItem[], limits);
  return { tree, pageRead: readGlyphs(content, res)!, items: items as readonly ScanItem[] };
}

function callsOf(tree: FormTree): readonly FormCall[] {
  assert.ok("calls" in tree, `호출 나무가 막혔다: ${JSON.stringify("blocked" in tree ? tree.blocked : null)}`);
  return tree.calls;
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("(1) 폼 안 글자: 부른 자리의 CTM 으로 사용자 공간 원점, 쪽 수준 글자처럼 찍기 기록·판정 행렬이 있다", async () => {
  const { tree } = await treeOf("q 2 0 0 2 50 50 cm /Fm0 Do Q", (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf 0 0 Td (AB) Tj ET") }));
  const calls = callsOf(tree);
  assert.equal(calls.length, 1);
  const c = calls[0]!;
  assert.deepEqual([c.id, c.parent, c.name, c.ownResources], [1, 0, "Fm0", true]);
  const [a, b] = c.read.glyphs;
  assert.deepEqual([a!.x, a!.y, b!.x, b!.y], [50, 50, 60, 50]);
  assert.ok(a!.show >= 0 && !a!.inForm);
  assert.notEqual(new GlyphFrames(c.read).inkFrame(a!), null);
  assert.equal(new TextDecoder("latin1").decode(c.content), "BT /F1 10 Tf 0 0 Td (AB) Tj ET");
  assert.deepEqual(c.box, [50, 50, 450, 450]);
});

test("(2) 폼은 부른 자리의 글자 상태(Tf 크기·Tc)를 물려받는다", async () => {
  const { tree, pageRead } = await treeOf("BT /F1 12 Tf 3 Tc ET q /Fm0 Do Q", (d) => setXObjects(d, { Fm0: form(d, "BT 0 0 Td (A) Tj ET", { res: null }) }));
  const g = callsOf(tree)[0]!.read.glyphs[0]!;
  assert.deepEqual([g.state.size, g.state.tc], [12, 3]);
  const inPage = pageRead.glyphs.find((x) => x.inForm)!;
  assert.deepEqual([g.x, g.y, g.ax], [inPage.x, inPage.y, inPage.ax]);
});

test("(3) 같은 폼을 두 번 부르면 호출 둘, 시작 CTM 이 다르다", async () => {
  const { tree } = await treeOf("q 1 0 0 1 10 0 cm /Fm0 Do Q q 1 0 0 1 50 0 cm /Fm0 Do Q", (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET") }));
  const calls = callsOf(tree);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.read.glyphs[0]!.x), [10, 50]);
  assert.equal(calls[0]!.stream, calls[1]!.stream);
  assert.ok(calls[0]!.doStart < calls[1]!.doStart);
});

test("(4) 폼 안 폼: 부모 관계가 있고 안쪽 글자 원점은 두 행렬의 곱", async () => {
  const { tree } = await treeOf("q 1 0 0 1 100 100 cm /Fm0 Do Q", (d) => {
    const inner = form(d, "BT /F1 10 Tf 5 5 Td (A) Tj ET");
    setXObjects(d, { Fm0: form(d, "q 2 0 0 2 0 0 cm /Fm1 Do Q", { matrix: [1, 0, 0, 1, 10, 0], res: { XObject: { Fm1: inner } } }) });
  });
  const [outer, inner] = callsOf(tree);
  assert.deepEqual([outer!.id, outer!.parent, inner!.id, inner!.parent, inner!.name], [1, 0, 2, 1, "Fm1"]);
  // (5,5) × 2 → (10,10), Fm0 행렬로 (20,10), 쪽 cm 으로 (120,110)
  assert.deepEqual([inner!.read.glyphs[0]!.x, inner!.read.glyphs[0]!.y], [120, 110]);
  // 안쪽 호출의 바이트 자리는 부른 폼 내용 기준
  assert.equal(new TextDecoder("latin1").decode(outer!.content.subarray(inner!.doStart, inner!.doEnd)), "/Fm1 Do");
  assert.equal(new TextDecoder("latin1").decode(outer!.content.subarray(inner!.nameAt[0], inner!.nameAt[1])), "/Fm1");
});

test("(5) 자기 /Resources 없는 폼은 쪽 자원(글꼴)을 쓴다", async () => {
  const { tree } = await treeOf("/Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf 7 8 Td (A) Tj ET", { res: null }) }));
  const c = callsOf(tree)[0]!;
  assert.equal(c.ownResources, false);
  assert.equal(c.read.glyphs.length, 1);
  assert.equal(c.read.glyphs[0]!.text, "A");
  assert.ok(c.resources instanceof PDFDict && c.resources.has(PDFName.of("Font")));
});

test("(6) 자기를 부르는 폼은 한 번만 펼친다", async () => {
  const { tree } = await treeOf("/Fm0 Do", (d) => {
    const ref = form(d, "BT /F1 10 Tf (A) Tj ET /Fm0 Do");
    resOf(d.context, ref).set(PDFName.of("XObject"), d.context.obj({ Fm0: ref }));
    setXObjects(d, { Fm0: ref });
  });
  const calls = callsOf(tree);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.read.glyphs.filter((g) => !g.inForm).length, 1);
});

test("(7) 폼 안 그림·인라인·칠하기가 그 호출 items 에 사용자 공간 꼴로", async () => {
  const { tree } = await treeOf("q 2 0 0 2 0 0 cm /Fm0 Do Q", (d) => {
    const img = d.context.register(d.context.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
    setXObjects(d, { Fm0: form(d, "/Im0 Do BI /W 1 /H 1 /CS /G /BPC 8 ID \x00 EI 10 10 20 20 re f", { res: { XObject: { Im0: img } } }) });
  });
  const items = callsOf(tree)[0]!.items;
  const image = items.find((i) => i.kind === "image");
  const inline = items.find((i) => i.kind === "inline");
  const paint = items.find((i) => i.kind === "paint");
  assert.ok(image?.kind === "image" && inline?.kind === "inline" && paint?.kind === "paint");
  assert.deepEqual(image.ctm, [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(inline.ctm, [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(paint.box, [20, 20, 60, 60]);
});

test("(8) 바깥 클립 아래 폼: 그 호출 sh 의 클립은 바깥 클립 ∩ 폼 상자", async () => {
  const { tree, items } = await treeOf("q 0 0 100 100 re W n /Fm0 Do Q", (d) => setXObjects(d, { Fm0: form(d, "/Sh0 sh", { bbox: [50, 50, 200, 200] }) }));
  const sh = callsOf(tree)[0]!.items.find((i) => i.kind === "shading");
  assert.ok(sh?.kind === "shading");
  assert.deepEqual(sh.clip, [50, 50, 100, 100]);
  const f = items.find((i) => i.kind === "form");
  assert.ok(f?.kind === "form");
  assert.deepEqual(f.entry.clip, [50, 50, 100, 100]);
  assert.deepEqual(f.ctm, [1, 0, 0, 1, 0, 0]);
});

test("(8b) 기운 폼 행렬이면 시작 클립은 복잡(sh 클립 null)", async () => {
  const { tree } = await treeOf("/Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "/Sh0 sh", { matrix: [1, 1, -1, 1, 0, 0] }) }));
  const sh = callsOf(tree)[0]!.items.find((i) => i.kind === "shading");
  assert.ok(sh?.kind === "shading");
  assert.equal(sh.clip, null);
});

test("(9) 호출이 상한보다 많으면 form-limit(폼 상자를 싣는다)", async () => {
  const page = "q 1 0 0 1 300 0 cm /Fm0 Do Q ".repeat(REDACT_FORM_CALLS_PER_PAGE + 1);
  const { tree } = await treeOf(page, (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET", { bbox: [0, 0, 10, 10] }) }));
  assert.ok("blocked" in tree && tree.blocked === "form-limit");
  assert.ok(tree.boxes.some((b) => b[0] === 300 && b[2] === 310), "폼 상자");
  // 폼 안 글자의 대체 판정 상자도 든다(원점 (300,0), 크기 10)
  assert.ok(tree.boxes.some((b) => b[0] <= 300 && b[1] <= -2.5 && b[3] >= 10 && b[2] >= 305 && b[2] < 330), "글자 대체 상자");
  const exact = await treeOf("/Fm0 Do ".repeat(REDACT_FORM_CALLS_PER_PAGE), (d) => setXObjects(d, { Fm0: form(d, "0 0 1 1 re f") }));
  assert.equal(callsOf(exact.tree).length, REDACT_FORM_CALLS_PER_PAGE);
});

test("(10) 폼 스트림을 풀지 못하면 쪽 전체 form(box null)", async () => {
  const { tree } = await treeOf("/Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "not flate", { filter: "FlateDecode" }) }));
  assert.deepEqual(tree, { blocked: "form", box: null });
});

/** 견줄 글자 하나를 바꾼 사본 */
const tweakGlyph = (gs: readonly Glyph[], i: number, patch: Partial<Glyph>): Glyph[] => gs.map((g, k) => (k === i ? { ...g, ...patch } : g));

test("(11) checkRunMatch: 수·코드·원점·전진이 모두 같아야 참", async () => {
  const { pageRead } = await treeOf("BT /F1 10 Tf 100 100 Td (ABC) Tj ET", () => {});
  const gs = pageRead.glyphs;
  assert.equal(checkRunMatch(gs, gs), true);
  assert.equal(checkRunMatch(gs, gs.slice(1)), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 1, { x: gs[1]!.x + 0.01 })), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 1, { y: gs[1]!.y + 0.01 })), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 2, { unit: { ...gs[2]!.unit, code: gs[2]!.unit.code + 1 } })), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 0, { ax: gs[0]!.ax + 1 })), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 0, { ay: 1 })), false);
  // 고침 1(I1): 믿을 수 없음(bad 가 null 인지)·표시 내용(marked)도 같아야 한다
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 1, { bad: "after-unknown" })), false);
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 1, { marked: true })), false);
  assert.equal(checkRunMatch(tweakGlyph(gs, 1, { bad: "width-unknown" }), tweakGlyph(gs, 1, { bad: "after-unknown" })), true);
  // 원점 허용 오차 1e-6·max(1, |값|) 안이면 참
  assert.equal(checkRunMatch(gs, tweakGlyph(gs, 1, { x: gs[1]!.x * (1 + 5e-7) })), true);
});

test("(12) /Subtype 없는 XObject 는 짝 맞추기에서 빠지고, 풀지 못한 /Form 이 있으면 쪽 전체 form", async () => {
  const bare = await treeOf("q 1 0 0 1 400 400 cm /X0 Do Q /Fm0 Do", (d) =>
    setXObjects(d, { X0: form(d, "0 0 5 5 re f", { subtype: false, bbox: [0, 0, 5, 5] }), Fm0: form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET") }));
  const calls = callsOf(bare.tree);
  assert.deepEqual(calls.map((c) => c.name), ["Fm0"]);
  // D16 판정 대상(과제 8a)은 쪽 훑기에 form 항목으로 남는다(고침 1 — M4)
  const x0 = bare.items.find((i) => i.kind === "form" && i.name === "X0");
  assert.ok(x0?.kind === "form");
  assert.deepEqual(x0.box, [400, 400, 405, 405]);
  const broken = await treeOf("q 1 0 0 1 400 400 cm /X0 Do Q /Fm0 Do /Fm1 Do", (d) =>
    setXObjects(d, { X0: form(d, "0 0 5 5 re f", { subtype: false }), Fm0: form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET"), Fm1: form(d, "garbage", { filter: "FlateDecode" }) }));
  assert.deepEqual(broken.tree, { blocked: "form", box: null });
});

test("(13) 바깥 선 굵기 20 이 폼 안 획 상자의 여유에 든다", async () => {
  const { tree } = await treeOf("20 w /Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "10 10 m 20 10 l S") }));
  const p = callsOf(tree)[0]!.items.find((i) => i.kind === "paint");
  assert.ok(p?.kind === "paint");
  assert.ok(p.box[1] <= 0 && p.box[3] >= 20 && p.box[0] <= 0 && p.box[2] >= 30, `여유가 모자람: ${p.box.join(" ")}`);
});

test("짝이 안 맞으면(Do 피연산자 둘 — 글자 읽기는 건너뛰고 훑기는 마지막 이름을 씀) content-unreadable", async () => {
  const { tree } = await treeOf("/Fm0 /Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf (A) Tj ET") }));
  assert.deepEqual(tree, { blocked: "content-unreadable", box: null });
});

test("폼 안에서 바깥 표시 내용(/ActualText)의 걸림을 물려받는다", async () => {
  const { tree, pageRead } = await treeOf("/Span <</ActualText (x)>> BDC /Fm0 Do EMC", (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf (A) Tj ET EMC BT /F1 10 Tf (B) Tj ET") }));
  const read: PageRead = callsOf(tree)[0]!.read;
  assert.deepEqual(read.glyphs.map((g) => g.marked), pageRead.glyphs.map((g) => g.marked));
  assert.deepEqual(read.glyphs.map((g) => g.marked), [true, true]);
});

test("고침 1(I1): 앞 폼의 남는 Q 뒤 안쪽 호출은 따로 읽어도 믿을 수 없음(lost 를 물려받음)", async () => {
  const { tree, pageRead } = await treeOf("/Fm0 Do", (d) => {
    const fc = form(d, "Q");
    const fb = form(d, "BT /F1 10 Tf (A) Tj ET");
    setXObjects(d, { Fm0: form(d, "/Fc Do /Fb Do", { res: { XObject: { Fc: fc, Fb: fb } } }) });
  });
  const fbCall = callsOf(tree).find((c) => c.name === "Fb")!;
  assert.equal(pageRead.glyphs[0]!.bad, "after-unknown");
  assert.equal(fbCall.read.glyphs[0]!.bad, "after-unknown");
});

test("고침 1(M2): 상한에 닿아도 닿는 /Form 가운데 풀지 못한 것이 있으면 쪽 전체 form", async () => {
  const page = "/Fm0 Do ".repeat(REDACT_FORM_CALLS_PER_PAGE + 1) + "/Fm1 Do";
  const { tree } = await treeOf(page, (d) => {
    const broken = form(d, "garbage", { filter: "FlateDecode" });
    setXObjects(d, { Fm0: form(d, "0 0 1 1 re f"), Fm1: form(d, "/Fb Do", { res: { XObject: { Fb: broken } } }) });
  });
  assert.deepEqual(tree, { blocked: "form", box: null });
});

test("고침 1(M3): 풀린 바이트 상한 — 같은 스트림은 한 번만 센다(I9)", async () => {
  const body = "0 0 1 1 re f";
  const twice = (bytes: number) => treeOf("/Fm0 Do /Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, body) }), { calls: REDACT_FORM_CALLS_PER_PAGE, bytes });
  assert.equal(callsOf((await twice(body.length)).tree).length, 2);
  const over = (await twice(body.length - 1)).tree;
  assert.ok("blocked" in over && over.blocked === "form-limit");
  // 서로 다른 스트림은 따로 센다
  const two = await treeOf("/Fm0 Do /Fm1 Do", (d) => setXObjects(d, { Fm0: form(d, body), Fm1: form(d, body) }), { calls: REDACT_FORM_CALLS_PER_PAGE, bytes: body.length * 2 - 1 });
  assert.ok("blocked" in two.tree && two.tree.blocked === "form-limit");
});

test("고침 1(M5): 따로 읽은 폼에서 물려받은 글꼴의 fontName 은 null, 폼 안 Tf 면 그 이름", async () => {
  const { tree } = await treeOf("BT /F1 12 Tf ET /Fm0 Do", (d) => setXObjects(d, { Fm0: form(d, "BT 0 0 Td (A) Tj /F1 10 Tf (B) Tj ET", { res: {} }) }));
  assert.deepEqual(callsOf(tree)[0]!.read.glyphs.map((g) => g.fontName), [null, "F1"]);
});
