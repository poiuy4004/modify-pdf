// 쪽 미리보기(3단계 과제 6, 계획 설계 결정 9, 덧붙임 A1 S1): 미리보기의 한 쪽 그림 = 같은 상태의 저장 결과 그 쪽 그림(화소까지).
// 미리보기 쪽은 더한 회전을 그대로 둔다(덧붙임 A6) — 미리보기 PDF 의 쪽 /Rotate 가 저장 결과와 같고, 시험도 화면처럼 그 PDF 자체의 회전으로 그린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { insertBlank, insertSource, movePages, rotatePages } from "../core/page-ops.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { isEngineError } from "./errors.ts";
import { openDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview, previewByCopy } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { session } from "./test-support/build-check.ts";
import { encryptFixture } from "./test-support/fixtures.ts";
import { jpegOf, pngOf } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { baseDoc, drawPage, insertDoc, ocgOffDoc, sampleObjects, sampleTexts, widgetNeedDoc, withObjects } from "./test-support/preview-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { pdftotext } from "./test-support/fixtures.ts";
import { putLineEdit, type LineEdit } from "../core/line-edits.ts";
import { resetRegistry } from "./font-registry.ts";
import { resetGlyphSubsets } from "./line-glyph-subset.ts";
import { readPageContent } from "./page-content.ts";
import { choice, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { ganaBytes, pageFonts, unreachedObjects } from "./test-support/glyph-write-docs.ts";
import { lineDoc, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { built, contentOf, lineSession } from "./test-support/line-session.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { bytesOf, drawsIn, imageSession } from "./test-support/image-session.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const ASSETS: AssetPayload = { images: { "img-1": jpegOf("#3060c0", 16, 12), "img-2": pngOf("#20a040", 8, 8) }, fonts: {} };
const code = (c: string) => (e: unknown) => isEngineError(e) && e.code === c;

function heldOf(sources: Map<SourceId, OpenedDocument>, base: SourceId): Held {
  return { sources, base, normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) };
}

/** 저장 결과의 그 쪽과 미리보기를 둘 다 쪽 /Rotate 그대로 그려 다른 화소 수 */
async function previewVsSave(held: Held, state: DocState, page: PageId, opts: { password?: string; preview?: Uint8Array; assets?: AssetPayload } = {}): Promise<number> {
  const assets = opts.assets ?? ASSETS;
  const saved = await buildDocument(held.sources, state, { now: NOW, assets });
  const index = state.order.indexOf(page) + 1;
  const preview = opts.preview ?? new Uint8Array((await buildPreview(held, previewState(state, page), assets)).bytes);
  const a = await drawPage(saved.bytes, index, opts.password !== undefined ? { password: opts.password } : {});
  const b = await drawPage(preview, 1);
  return diffPixels(a, b);
}

async function baseSession() {
  const { sources, state } = await session([["a", await baseDoc()], ["b", await insertDoc()]]);
  const b = sources.get("b")!;
  const s = insertSource(state, { id: "b", name: "b.pdf", byteLength: b.original.length, pageCount: b.pages.length }, 2);
  return { held: heldOf(sources, "a"), state: s };
}

/** 모든 쪽에 개체 묶음(쪽 크기는 보이는 영역 기준 어림 — 밖으로 조금 나가도 된다) */
function everywhere(state: DocState): DocState {
  const per: Record<PageId, ReturnType<typeof sampleObjects>> = {};
  state.order.forEach((id, k) => (per[id] = sampleObjects(240, 180, k % 2 === 0 ? "img-1" : "img-2")));
  return withObjects(state, per);
}

test("미리보기 = 저장(화소): 보통 쪽, /Rotate 90·270 에 더한 회전, CropBox 쪽, 부모에서 상속받는 쪽, 끼워 넣은 쪽, 빈 쪽", async () => {
  const { held, state } = await baseSession();
  let s = rotatePages(state, ["a:1", "b:0"], 90);
  s = rotatePages(s, ["a:2"], -90);
  s = insertBlank(s, "a:4", { width: 320, height: 240 }, "blank-1");
  s = rotatePages(s, ["blank-1"], 90);
  s = everywhere(s);
  for (const page of ["a:0", "a:1", "a:2", "a:3", "a:4", "b:0", "b:1", "blank-1"]) assert.equal(await previewVsSave(held, s, page), 0, page);
  // 헛 비교가 아니다: 개체를 넣은 미리보기는 개체 없는 미리보기와 다르다
  for (const page of ["a:1", "b:0", "blank-1"]) {
    const bare = { ...s, objects: {}, layers: {} };
    const a = await drawPage(new Uint8Array((await buildPreview(held, previewState(s, page), ASSETS)).bytes), 1);
    const b = await drawPage(new Uint8Array((await buildPreview(held, previewState(bare, page), ASSETS)).bytes), 1);
    assert.ok(diffPixels(a, b) > 500, `${page}: 개체가 보인다(${diffPixels(a, b)})`);
  }
});

test("미리보기 = 저장(화소): 텍스트 — 미리보기의 부분 글꼴은 그 쪽 글자만, 저장은 문서 전체 글자를 담아도 그림이 같다(copy·빈 쪽·subset 길)", async () => {
  const TEXT_ASSETS: AssetPayload = { images: {}, fonts: fontPayload("sans-400", "serif-700", "pen-400") };
  const { held, state } = await baseSession();
  let s = insertBlank(state, "a:4", { width: 320, height: 240 }, "blank-1");
  s = rotatePages(s, ["a:1"], 90);
  const per: Record<PageId, ReturnType<typeof sampleTexts>> = {};
  s.order.forEach((id, k) => (per[id] = sampleTexts(240, 180, k)));
  s = withObjects(s, per);
  for (const page of ["a:0", "a:1", "b:0", "blank-1"]) assert.equal(await previewVsSave(held, s, page, { assets: TEXT_ASSETS }), 0, page);
  // 글자 집합이 정말 다르다: 미리보기에는 다른 쪽의 글자가 없고, 저장에는 모든 쪽의 글자가 있다
  const k = s.order.indexOf("a:0");
  const other = sampleTexts(240, 180, s.order.indexOf("b:1"))[0]!.text.split(" ")[2]!;
  const preview = pdftotext(new Uint8Array((await buildPreview(held, previewState(s, "a:0"), TEXT_ASSETS)).bytes));
  assert.ok(preview.includes(sampleTexts(240, 180, k)[0]!.text.split(" ")[2]!) && !preview.includes(other));
  const saved = pdftotext((await buildDocument(held.sources, s, { now: NOW, assets: TEXT_ASSETS })).bytes);
  assert.ok(saved.includes(other));
  // subset 길(카탈로그에 /OCProperties)
  const c = await session([["c", await ocgOffDoc()]]);
  const cs = withObjects(c.state, { "c:0": sampleTexts(200, 200, 7) });
  assert.equal(await previewVsSave(heldOf(c.sources, "c"), cs, "c:0", { assets: TEXT_ASSETS }), 0, "subset 길");
});

test("미리보기 = 저장(화소): 쪽을 옮긴 뒤", async () => {
  const { held, state } = await baseSession();
  const s = movePages(everywhere(state), ["a:0", "b:1"], null);
  assert.equal(await previewVsSave(held, s, "a:0"), 0);
  assert.equal(await previewVsSave(held, s, "b:1"), 0);
});

test("미리보기 = 저장(화소): 암호로 연 문서(미리보기는 암호 없이 열린다)", async () => {
  const src = await encryptFixture("en-times.pdf", { userPassword: "pw", ownerPassword: "owner", algorithm: "AES-128" });
  const { sources, state } = await session([["e", src, "pw"]]);
  const held = heldOf(sources, "e");
  const s = withObjects(rotatePages(state, ["e:0"], 90), { "e:0": sampleObjects(500, 700, "img-1") });
  const out = new Uint8Array((await buildPreview(held, previewState(s, "e:0"), ASSETS)).bytes);
  await openDocument(out); // 암호 없이 열린다
  assert.equal(await previewVsSave(held, s, "e:0", { password: "pw", preview: out }), 0);
});

for (const [name, make] of [["꺼진 층", ocgOffDoc], ["/AP 없는 위젯 + NeedAppearances", widgetNeedDoc]] as const) {
  test(`미리보기 = 저장(화소): ${name} 합성 문서는 subset 길로 같다 — copy 길로 강제하면 다르다(대조군)`, async () => {
    const { sources, state } = await session([["c", await make()]]);
    const held = heldOf(sources, "c");
    const s = withObjects(state, { "c:0": [sampleObjects(200, 200, null)[0]!] });
    assert.equal(await previewVsSave(held, s, "c:0"), 0, "subset 길");
    const norm = await held.normalized.get("c", sources.get("c")!);
    assert.equal(norm.path, "subset", "카탈로그 조건");
    const forced = (await previewByCopy(await held.normalized.parse(sources.get("c")!), previewState(s, "c:0"), ASSETS))!;
    const diff = await previewVsSave(held, s, "c:0", { preview: new Uint8Array(forced.bytes) });
    assert.ok(diff > 0, `copy 길로 강제하면 달라야 한다(다른 화소 ${diff})`);
  });
}

test("같은 입력 두 번 → 같은 바이트(copy 길·빈 쪽·subset 길)", async () => {
  const { held, state } = await baseSession();
  const s = everywhere(insertBlank(state, "a:0", { width: 200, height: 100 }, "blank-1"));
  for (const page of ["a:0", "b:0", "blank-1"]) {
    const one = await buildPreview(held, previewState(s, page), ASSETS);
    const two = await buildPreview(held, previewState(s, page), ASSETS);
    assert.deepEqual(new Uint8Array(two.bytes), new Uint8Array(one.bytes), page);
  }
  const { sources, state: c } = await session([["c", await ocgOffDoc()]]);
  const h = heldOf(sources, "c");
  const cs = withObjects(c, { "c:0": sampleObjects(200, 200, null) });
  const x = await buildPreview(h, previewState(cs, "c:0"), ASSETS);
  const y = await buildPreview(h, previewState(cs, "c:0"), ASSETS);
  assert.deepEqual(new Uint8Array(y.bytes), new Uint8Array(x.bytes));
});

test("미리보기 결과는 한 쪽, 암호 없음, /ModDate 는 고정 값(시간에 따라 바뀌지 않는다)", async () => {
  const { held, state } = await baseSession();
  const s = everywhere(state);
  const out = await PDFDocument.load(new Uint8Array((await buildPreview(held, previewState(s, "a:1"), ASSETS)).bytes), { updateMetadata: false });
  assert.equal(out.getPageCount(), 1);
  const mod = out.getModificationDate();
  assert.ok(mod === undefined || mod.getTime() === 0, String(mod));
});

test("개체가 없는 쪽의 미리보기도 만든다(저장과 같다), 글자 수는 0", async () => {
  const { held, state } = await baseSession();
  const out = await buildPreview(held, previewState(state, "a:3"), ASSETS);
  assert.equal(out.fallbackChars, 0);
  assert.equal(out.missingChars, 0);
  assert.equal(await previewVsSave(held, state, "a:3", { preview: new Uint8Array(out.bytes) }), 0);
});

test("없는 자산 번호 → object-unwritable, 쪽이 하나가 아닌 상태 → internal", async () => {
  const { held, state } = await baseSession();
  const s = withObjects(state, { "a:0": [{ kind: "image", frame: { cx: 50, cy: 50, w: 20, h: 20, angle: 0 }, opacity: 1, asset: "img-none" }] });
  await assert.rejects(buildPreview(held, previewState(s, "a:0"), ASSETS), code("object-unwritable"));
  await assert.rejects(buildPreview(held, s, ASSETS), code("internal"));
});

test("NormalizedShelf(재검토 M-E): 파싱본과 바이트는 원본마다 한 칸 — 파싱본 둘 뒤에 정규화 바이트 둘을 남겨도 든 원본은 합쳐 둘", async () => {
  const docs = await Promise.all((await Promise.all([baseDoc(), insertDoc()])).map((b) => openDocument(b)));
  const shelf = new NormalizedShelf();
  await shelf.get("s0", docs[0]!);
  await shelf.get("s1", docs[1]!);
  shelf.keep("s2", await normalizeDocument(docs[0]!));
  shelf.keep("s3", await normalizeDocument(docs[1]!));
  assert.deepEqual(new Set([...shelf.held(), ...shelf.heldBytes()]), new Set(["s2", "s3"]));
  assert.deepEqual(shelf.held(), [], "밀려난 원본의 파싱본도 놓는다");
  await shelf.get("s2", docs[0]!); // 남긴 바이트를 파싱해 같은 칸에
  assert.deepEqual(shelf.held(), ["s2"]);
  assert.deepEqual(shelf.heldBytes(), ["s3", "s2"]);
  shelf.keep("s2", await normalizeDocument(docs[0]!)); // 이미 파싱본이 든 칸은 바꾸지 않는다(최근으로만)
  assert.deepEqual(shelf.held(), ["s2"]);
});

test("NormalizedShelf: 파싱본은 최근 둘까지만 들고, drop·clear 로 놓는다. subset 표시는 파싱본을 들지 않는다", async () => {
  const docs = await Promise.all((await Promise.all([baseDoc(), insertDoc(), baseDoc(), ocgOffDoc()])).map((b) => openDocument(b)));
  const shelf = new NormalizedShelf();
  await shelf.get("a", docs[0]!);
  await shelf.get("b", docs[1]!);
  await shelf.get("a", docs[0]!); // a 가 가장 최근
  await shelf.get("c", docs[2]!);
  assert.deepEqual(shelf.held(), ["a", "c"]);
  const sub = await shelf.get("d", docs[3]!);
  assert.equal(sub.path, "subset");
  assert.deepEqual(shelf.held(), ["a", "c"], "subset 원본은 파싱본을 들지 않는다");
  shelf.drop("a");
  assert.deepEqual(shelf.held(), ["c"]);
  shelf.clear();
  assert.deepEqual(shelf.held(), []);
  assert.equal((await shelf.get("d", docs[3]!)).path, "subset", "clear 뒤에는 다시 판정한다");
});

// ── 글 편집(4단계 A 과제 10): copy 길·subset 길이 같은 쓰기 모듈로 같은 바이트·같은 줄 정보를 낸다 ──

const LW = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const LP0 = "q 1 0 0 1 0 0 cm BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET Q BT /F1 10 Tf 50 50 Td (CW) Tj ET";
const LP1 = "BT /F1 10 Tf 100 700 Td (BBB) Tj ET";

async function lineBytes(pages: readonly string[], tweak?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: LW, embedded: true }) }));
  tweak?.(doc);
  return doc.save({ useObjectStreams: false });
}
type PreviewOut = { ok: boolean; result: { bytes: ArrayBuffer; lines?: unknown } };

/** 첫 쪽 줄 0 을 text 로 고친 상태의 저장 내용과 미리보기(내용·줄 정보) */
async function linePreview(bytes: Uint8Array, text: string, normalized = new NormalizedShelf()) {
  const t = await lineSession(bytes, { normalized });
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, text));
  const saved = await contentOf(built(await t.build(state)).bytes, 0);
  const p = (await t.preview(state, "a:0")) as unknown as PreviewOut;
  assert.equal(p.ok, true, JSON.stringify(p));
  const plain = (await t.preview(t.state, "a:0")) as unknown as PreviewOut; // 편집 없는 미리보기 — 선반의 문서가 그대로인가
  return { saved, content: await contentOf(p.result.bytes, 0), lines: p.result.lines, plain: await contentOf(plain.result.bytes, 0), normalized };
}

test("글 편집 미리보기: copy 길과 subset 길(/AcroForm)이 같은 쪽 내용 바이트와 같은 줄 정보를 내고, 저장의 그 쪽과 같다", async () => {
  const copy = await linePreview(await lineBytes([LP0, LP1]), "AWWA");
  const subset = await linePreview(await lineBytes([LP0, LP1], (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: [] }))), "AWWA");
  assert.deepEqual(copy.normalized.held(), ["a"], "copy 길을 탔다");
  assert.deepEqual(subset.normalized.held(), [], "subset 길을 탔다");
  assert.equal(copy.content, copy.saved);
  assert.equal(subset.content, subset.saved);
  assert.equal(copy.content, subset.content);
  assert.ok(copy.lines !== undefined);
  assert.deepEqual(copy.lines, subset.lines);
  assert.equal(copy.plain, `${LP0}\n`, "미리보기 뒤에도 정규화본 선반의 쪽은 원본 그대로");
  assert.equal(subset.plain, `${LP0}\n`);
});

test("글 편집 미리보기: 정규화본의 쪽 내용이 원본과 다르면 copy 길을 버리고 subset 길로 간다", async () => {
  const bytes = await lineBytes([LP0, LP1]);
  // 정규화본이 그 쪽 내용을 바꾼 경우를 흉내 낸다(내용에 명령 하나를 더한 문서를 정규화본으로 준다)
  const altered = await lineBytes([`${LP0} 0 g`, LP1]);
  const normalized = new NormalizedShelf({ normalize: async () => altered });
  const r = await linePreview(bytes, "ACA", normalized);
  assert.deepEqual(normalized.held(), ["a"], "copy 길을 먼저 판정했다");
  assert.equal(r.content, r.saved, "결과는 원본에 고친 저장과 같다(바뀐 정규화본의 내용이 아니다)");
  assert.equal(r.content, `${LP0.replace("(ABA)", "(ACA)")}\n`);
  assert.equal((r.lines as { lines: { text: string }[] }).lines[0]!.text, "ACA");
});

// 요약은 이 쪽을 "정규화가 내용을 고치는 문서"로 들었지만 설치본의 정규화(개체 없는 다시 쓰기)는 짝 없는 Q 를 고치지 않는다(감싸기
// page-append.ts 만 고친다) — 그래서 이 쪽은 copy 길로 쓴다. 바꾼 정규화본은 바로 위 시험이 흉내 낸다
test("글 편집 미리보기: 짝 없는 Q 가 남는 쪽도 저장과 같다", async () => {
  const page = "BT /F1 10 Tf 100 700 Td (ABA) Tj ET Q";
  const r = await linePreview(await lineBytes([page]), "BAB");
  assert.equal(r.content, r.saved);
  assert.equal(r.content, `${page.replace("(ABA)", "(BAB)")}\n`);
});

// ── 새 글자(4단계 C 과제 8): copy 길·subset 길 모두 저장과 같은 조각·같은 자원 이름·같은 내용 바이트 ──

/** 줄 0 을 "가나라"(보유 sans-400 에서 새 글자)로 고친 상태의 저장과 미리보기 */
async function glyphPreview(bytes: Uint8Array) {
  const normalized = new NormalizedShelf();
  resetRegistry();
  resetGlyphSubsets();
  await registerOwned("sans-400");
  const t = await lineSession(bytes, { normalized });
  const info = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
  const input = { line: 0, print: info.result.lines[0]!.print, text: "가나라", font: choice("sans-400") };
  const j = (await t.ask({ type: "line-judge", sourceId: "a", index: 0, edit: input, others: [] })) as unknown as { result: { ok: true; verdict: LineEdit["verdict"] } };
  const state = putLineEdit(t.state, "a:0", { ...input, verdict: j.result.verdict });
  const saved = await PDFDocument.load(new Uint8Array(built(await t.build(state)).bytes), { updateMetadata: false });
  const p = (await t.preview(state, "a:0")) as unknown as PreviewOut;
  assert.equal(p.ok, true, JSON.stringify(p));
  const preview = await PDFDocument.load(new Uint8Array(p.result.bytes), { updateMetadata: false });
  const withEdits = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [input] })) as unknown as { result: unknown };
  return { saved, preview, lines: p.result.lines, info: withEdits.result, normalized };
}

test("새 글자 미리보기: copy 길·subset 길 모두 저장과 같은 쪽 내용 바이트·같은 자원 이름(MPFg1 = Type0)·같은 줄 정보, 닿지 않는 객체 없음", async () => {
  const copy = await glyphPreview(await ganaBytes({ indirect: true }));
  const subset = await glyphPreview(await ganaBytes({ indirect: true, catalog: (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: [] })) }));
  assert.deepEqual(copy.normalized.held(), ["a"], "copy 길을 탔다");
  assert.deepEqual(subset.normalized.held(), [], "subset 길을 탔다");
  for (const [name, r] of [["copy", copy], ["subset", subset]] as const) {
    const bytesOf = (d: PDFDocument) => readPageContent(d.context, d.getPage(0).node)!.bytes;
    assert.deepEqual(bytesOf(r.preview), bytesOf(r.saved), `${name}: 내용 바이트`);
    assert.match(textOf(bytesOf(r.preview)), /\/MPFg1 /, name);
    const names = (d: PDFDocument) => pageFonts(d, 0).keys().map((k) => k.decodeText()).sort();
    assert.deepEqual(names(r.preview), names(r.saved), `${name}: 자원 이름`);
    assert.equal(pageFonts(r.preview, 0).lookup(PDFName.of("MPFg1"), PDFDict).get(PDFName.of("Subtype")), PDFName.of("Type0"));
    assert.deepEqual(r.lines, r.info, `${name}: 줄 정보 = line-info`);
    assert.deepEqual(unreachedObjects(r.preview.context), [], `${name}: 닿지 않는 객체`);
  }
});

// ── 기존 그림 편집(5단계 A 과제 4): copy 길·subset 길 모두 저장과 같은 그림 자리(쪽 내용 다시 읽기) ──

test("그림 편집 미리보기: copy 길과 subset 길(/AcroForm)이 저장과 같은 그림 자리·같은 새 그림을 낸다", async () => {
  const imageBytes = async (tweak?: (doc: PDFDocument) => void) => {
    const doc = await buildSynthetic({ pages: [{ content: "q 50 0 0 30 10 20 cm /Im0 Do Q q 20 0 0 20 100 100 cm /Im0 Do Q", uses: ["Im0"] }], xobjects: { Im0: { kind: "image" } } });
    tweak?.(doc);
    return doc.save({ useObjectStreams: false });
  };
  for (const [label, bytes, held] of [
    ["copy", await imageBytes(), ["a"]],
    ["subset", await imageBytes((d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: [] }))), []],
  ] as const) {
    const normalized = new NormalizedShelf();
    const t = await imageSession(bytes, undefined, { normalized });
    let state = putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: [1, 0, 0, 1, 15, -5] }));
    state = putImageEdit(state, "a:0", await t.editOf(0, 1, { replacement: { asset: "new", width: 8, height: 4, fitRotation: 0 } }));
    const assets = { new: jpegOf("#0f0", 8, 4) };
    const saved = await drawsIn(bytesOf(await t.build(state, assets)), 0);
    const shown = await drawsIn(bytesOf(await t.preview(state, "a:0", assets)), 0);
    assert.deepEqual(normalized.held(), held, `${label} 길을 탔다`);
    assert.equal(shown.length, 2);
    shown.forEach((d, i) => {
      assert.deepEqual([d.width, d.height], [saved[i]!.width, saved[i]!.height], label);
      d.ctm.forEach((v, k) => assert.ok(Math.abs(v - saved[i]!.ctm[k]!) <= 1e-9, `${label}: ${JSON.stringify(d.ctm)} vs ${JSON.stringify(saved[i]!.ctm)}`));
    });
  }
});
