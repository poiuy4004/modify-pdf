// 글 편집 쓰기(4단계 A 과제 10, 스펙 4·6.3): 저장과 미리보기가 같은 쓰기 모듈로 쪽 다시 짜기 앞에서 쓰고, 저장 때 갈래를 다시 계산한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import { putLineEdit, type LineEdit } from "../core/line-edits.ts";
import { deletePages, insertSource, rotatePages } from "../core/page-ops.ts";
import { decodeContentStream } from "./content-balance.ts";
import { rewritePipeline } from "./build.ts";
import { isEngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { LineShelf } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { readPageContent } from "./page-content.ts";
import { NO_LINE_WRITES, pageEditTargets, requireNoLineEdits } from "./text-edit-write.ts";
import { NO_IMAGE_WRITES, requireNoImageEdits } from "./image-edit-write.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { imageSession } from "./test-support/image-session.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { writeAllPageEdits } from "./page-edit-write.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { createSession } from "./session.ts";
import { lineDoc, nodeCMaps, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { built, contentOf, lineSession } from "./test-support/line-session.ts";
import { rect } from "./test-support/object-docs.ts";
import { withObjects } from "./test-support/preview-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const P0 = "q 1 0 0 1 0 0 cm BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET Q BT /F1 10 Tf 50 50 Td (CW) Tj ET";
const P1 = "BT /F1 10 Tf 100 700 Td (BBB) Tj ET";
const EMPTY = { images: {}, fonts: {} };
const font = (c: Parameters<typeof simpleFont>[0]) => ({ F1: simpleFont(c, { widths: W, embedded: true }) });

async function docBytes(pages: readonly (string | readonly string[])[] = [P0, P1], tweak?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await lineDoc(pages, font);
  tweak?.(doc);
  return doc.save({ useObjectStreams: false });
}
async function setup(pages: readonly (string | readonly string[])[] = [P0, P1]) {
  return lineSession(await docBytes(pages));
}
const errorOf = (r: EngineResponse) => (r.ok ? null : [r.error.code, r.error.line]);

/** 결과 PDF 의 모든 간접 스트림을 풀어 이은 글(내용 스트림은 압축되어 원문 검색으로는 찾을 수 없다) */
async function allStreams(bytes: ArrayBuffer): Promise<string> {
  const pdf = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false });
  const out: string[] = [];
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream) {
      try {
        out.push(textOf(decodeContentStream(obj)));
      } catch {
        // 풀 수 없는 스트림(그림 등)은 건너뛴다
      }
    }
  }
  return out.join("\n");
}

test("저장: 고친 줄의 바이트만 다르고 다른 쪽은 그대로다", async () => {
  const t = await setup();
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  const out = built(await t.build(state));
  assert.equal(out.identity, false);
  assert.equal(await contentOf(out.bytes, 0), `${P0.replace("(ABA)", "(ACA)")}\n`);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
});

test("저장: 갈래별 곳 수와 안내", async () => {
  const t = await setup();
  let state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  state = putLineEdit(state, "a:0", await t.edit(0, 1, "A"));
  state = putLineEdit(state, "a:0", await t.edit(0, 2, "WW"));
  state = putLineEdit(state, "a:1", await t.edit(1, 0, "BB"));
  const out = built(await t.build(state));
  // 비대칭(지움 2 · 자리 달라짐 1) — erased·shifted 를 뒤바꾸면 잡힌다
  assert.deepEqual(out.detail.lineEdits, { total: 4, erased: 2, shifted: 1, bold: 0, imported: 0, sameName: 0, fallback: 0 });
  assert.ok(out.notices.includes("line-edits"));
  assert.ok(out.notices.includes("line-erased-traces"));
  assert.equal(out.notices.includes("line-edits-untagged"), false);
});

test("지운 것이 없으면 흔적 안내가 없다", async () => {
  const t = await setup();
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"))));
  assert.equal(out.notices.includes("line-erased-traces"), false);
  assert.ok(out.notices.includes("line-edits"));
});

test("편집 값의 갈래가 다시 계산한 것과 다르면 line-edit-refused", async () => {
  const t = await setup();
  const real = await t.edit(0, 0, "AWA"); // 자리 달라짐
  assert.deepEqual(real.verdict.tags, ["shifted"]);
  const forged = { ...real, verdict: { tags: [], erased: 0, overflow: false } };
  const r = await t.build(putLineEdit(t.state, "a:0", forged));
  assert.deepEqual(errorOf(r), ["line-edit-refused", { page: "a:0", line: 0, reason: "verify" }]);
});

test("새 글이 원본과 같은 편집은 갈래가 빈 것일 때만 통과하고 아무것도 쓰지 않는다", async () => {
  const t = await setup();
  const e = await t.edit(0, 0, "ACA");
  const same: LineEdit = { ...e, text: "ABA", verdict: { tags: [], erased: 0, overflow: false } };
  const out = built(await t.build(putLineEdit(t.state, "a:0", same)));
  assert.equal(await contentOf(out.bytes, 0), `${P0}\n`);
  // "그대로" 편집은 안내 수에 들지 않는다(과제 10 수정 1)
  assert.equal(out.notices.includes("line-edits"), false, out.notices.join());
  assert.deepEqual(out.detail.lineEdits, { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 });
  const r = await t.build(putLineEdit(t.state, "a:0", { ...same, verdict: { tags: ["shifted"], erased: 0, overflow: false } }));
  assert.deepEqual(errorOf(r), ["line-edit-refused", { page: "a:0", line: 0, reason: "verify" }]);
});

test("지문이 다른 편집은 그 줄을 가리켜 거절한다", async () => {
  const t = await setup();
  const e = await t.edit(0, 1, "AC");
  const r = await t.build(putLineEdit(t.state, "a:0", { ...e, print: "ffffffffffffffff" }));
  assert.deepEqual(errorOf(r), ["line-edit-refused", { page: "a:0", line: 1, reason: "print-mismatch" }]);
});

test("쪽 차례에서만 빠지고 편집 목록에 남은 쪽의 편집은 쓰지 않는다(lineTargets 의 차례 거르기)", async () => {
  const t = await setup();
  const edited = putLineEdit(t.state, "a:1", await t.edit(1, 0, "BB"));
  const state = { ...edited, order: edited.order.filter((p) => p !== "a:1") }; // deletePages 를 거치지 않는다
  assert.ok(Object.hasOwn(state.lineEdits, "a:1"));
  const out = built(await t.build(state));
  assert.equal(out.notices.includes("line-edits"), false, out.notices.join());
  assert.equal(await contentOf(out.bytes, 0), `${P0}\n`);
});

test("여러 쪽이 모두 어긋나면 쪽 차례의 첫 쪽으로 거절한다", async () => {
  const t = await setup();
  const forge = (e: LineEdit): LineEdit => ({ ...e, verdict: { tags: [], erased: 0, overflow: false } });
  let state = putLineEdit(t.state, "a:0", forge(await t.edit(0, 0, "AWA")));
  state = putLineEdit(state, "a:1", forge(await t.edit(1, 0, "BWB")));
  assert.deepEqual(errorOf(await t.build(state)), ["line-edit-refused", { page: "a:0", line: 0, reason: "verify" }]);
  assert.deepEqual(errorOf(await t.build({ ...state, order: ["a:1", "a:0"] })), ["line-edit-refused", { page: "a:1", line: 0, reason: "verify" }]);
});

test("편집 목록의 꼴이 어긋나면(줄 번호 내림차순) internal", async () => {
  const t = await setup();
  const a = await t.edit(0, 0, "ACA"), b = await t.edit(0, 1, "A");
  const r = await t.build({ ...t.state, lineEdits: { "a:0": [b, a] } });
  assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT]);
});

test("선반 없이 다시 쓰는데(정규화본 길) 글 편집이 있으면 internal", async () => {
  const bytes = await docBytes();
  const t = await lineSession(bytes);
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  const sources = new Map([["a", await openDocument(bytes)]]);
  await assert.rejects(rewritePipeline(sources, state, new Date(0)), (e) => isEngineError(e) && e.code === "internal" && e.message === "글 편집을 쓸 선반이 없습니다");
  assert.deepEqual(requireNoLineEdits(t.state), NO_LINE_WRITES);
});

test("저장 길: 다시 연 문서의 쪽 내용이 선반의 것과 다르면 거절하고 그 쪽에 아무것도 쓰지 않는다(마지막 그물)", async () => {
  const bytes = await docBytes();
  const t = await lineSession(bytes);
  let state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  state = putLineEdit(state, "a:1", await t.edit(1, 0, "BB"));
  const sources = new Map([["a", await openDocument(bytes)]]);
  const shelf = new LineShelf(nodeCMaps);
  // 바탕은 둘째 쪽 내용만 다른 문서(같은 함수로 같은 바이트를 읽는 저장 길에서는 일어나지 않아야 하는 경우를 흉내 낸다)
  const pdf = await PDFDocument.load(await docBytes([P0, `${P1} 0 g`]), { updateMetadata: false });
  const leaf = pdf.getPage(1).node, contents = leaf.get(PDFName.of("Contents"));
  await assert.rejects(writeAllPageEdits(pdf, new Map(), state, sources, shelf), (e) =>
    isEngineError(e) && e.code === "line-edit-refused" && JSON.stringify(e.line) === JSON.stringify({ page: "a:1", line: 0, reason: "verify" }));
  assert.equal(leaf.get(PDFName.of("Contents")), contents, "그 쪽의 /Contents 는 그대로");
  assert.equal(textOf(readPageContent(pdf.context, leaf)!.bytes), `${P1} 0 g\n`);
  // 거절은 안내 셈보다 앞 — 첫 쪽만 다르면(그 쪽이 첫 대상) 아무 쪽도 쓰지 않고 거절한다
  const first = await PDFDocument.load(await docBytes([`${P0} 0 g`, P1]), { updateMetadata: false });
  const before = [0, 1].map((i) => first.getPage(i).node.get(PDFName.of("Contents")));
  await assert.rejects(writeAllPageEdits(first, new Map(), state, sources, shelf), (e) => isEngineError(e) && e.line?.page === "a:0");
  assert.deepEqual([0, 1].map((i) => first.getPage(i).node.get(PDFName.of("Contents"))), before, "어느 쪽도 쓰지 않았다");
});

test("간접 /Contents 배열을 떼어 내면 미리보기(copy 길) 결과에 옛 배열이 남지 않는다", async () => {
  const bytes = await docBytes([P0, P1], (doc) => {
    const leaf = doc.getPage(0).node;
    leaf.set(PDFName.of("Contents"), doc.context.register(leaf.lookup(PDFName.of("Contents"), PDFArray)));
  });
  const t = await lineSession(bytes);
  const p = (await t.preview(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA")), "a:0")) as unknown as { ok: boolean; result: { bytes: ArrayBuffer } };
  assert.equal(p.ok, true, JSON.stringify(p));
  const out = await PDFDocument.load(new Uint8Array(p.result.bytes), { updateMetadata: false });
  const arrays = out.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFArray);
  assert.deepEqual(arrays, [], "닿지 않는 간접 배열이 없다");
  assert.equal(await contentOf(p.result.bytes, 0), `${P0.replace("(ABA)", "(ACA)")}\n`);
});

test("지운 쪽의 편집은 쓰지 않는다", async () => {
  const t = await setup();
  const state = deletePages(putLineEdit(t.state, "a:1", await t.edit(1, 0, "BWB")), ["a:1"]);
  const out = built(await t.build(state));
  assert.equal(out.notices.includes("line-edits"), false);
  assert.equal(await contentOf(out.bytes, 0), `${P0}\n`);
});

test("돌리고 옮긴 쪽·지운 쪽과 함께: 편집은 그 쪽을 따라간다", async () => {
  const t = await setup([P1, P0, P1]);
  let state = putLineEdit(t.state, "a:1", await t.edit(1, 0, "ACA"));
  state = rotatePages(deletePages(state, ["a:0"]), ["a:1"], 90);
  const out = built(await t.build(state));
  assert.equal(await contentOf(out.bytes, 0), `${P0.replace("(ABA)", "(ACA)")}\n`);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
  const pdf = await PDFDocument.load(new Uint8Array(out.bytes));
  assert.equal(pdf.getPage(0).getRotation().angle, 90);
});

test("미리보기(한 쪽)의 내용은 저장의 그 쪽 내용과 같고 줄 정보를 싣는다", async () => {
  const t = await setup();
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "AWWA"));
  const saved = await contentOf(built(await t.build(state)).bytes, 0);
  const p = await t.preview(state, "a:0");
  assert.equal(p.ok, true, JSON.stringify(p));
  const result = (p as unknown as { result: { bytes: ArrayBuffer; lines?: { lines: { text: string; verdict: unknown }[] } } }).result;
  assert.equal(await contentOf(result.bytes, 0), saved);
  assert.equal(result.lines!.lines[0]!.text, "AWWA");
  assert.deepEqual(result.lines!.lines[0]!.verdict, { tags: ["shifted"], erased: 0, overflow: false });
  const plain = await t.preview(state, "a:1");
  assert.equal((plain as unknown as { result: { lines?: unknown } }).result.lines, undefined);
});

test("미리보기의 줄 정보는 돌린 쪽에서 보이는 쪽의 읽는 차례다(줄 정보 요청과 같다)", async () => {
  const t = await setup();
  const e = await t.edit(0, 0, "ACA");
  const state = rotatePages(putLineEdit(t.state, "a:0", e), ["a:0"], 90);
  const p = (await t.preview(state, "a:0")) as unknown as { result: { lines: unknown } };
  const info = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 90, edits: [{ line: e.line, print: e.print, text: e.text }] })) as { result: unknown };
  assert.deepEqual(p.result.lines, info.result);
});

test("미리보기도 갈래가 다르면 거절한다", async () => {
  const t = await setup();
  const real = await t.edit(0, 0, "AWA");
  const r = await t.preview(putLineEdit(t.state, "a:0", { ...real, verdict: { tags: [], erased: 0, overflow: false } }), "a:0");
  assert.equal(r.ok === false && r.error.code, "line-edit-refused");
});

test("함께 쓰는 내용 스트림: 고친 쪽만 바뀐다", async () => {
  // 두 쪽이 같은 내용 스트림을 가리키게 만든다
  const bytes = await docBytes([P1, "0 g"], (doc) => doc.getPage(1).node.set(PDFName.of("Contents"), doc.getPage(0).node.get(PDFName.of("Contents"))!));
  const t = await lineSession(bytes);
  const state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "BBBB")); // 이 문서에 찍힌 글자는 B 뿐이다
  const out = built(await t.build(state));
  assert.match(await contentOf(out.bytes, 0), /\(BBB\) \d|\(BBBB\)|\(B\)/);
  assert.notEqual(await contentOf(out.bytes, 0), `${P1}\n`);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
});

test("/Contents 배열의 한 원소만 다른 쪽과 함께 쓸 때: 고친 쪽만 바뀌고 다른 쪽의 원소는 그대로다", async () => {
  const head = "BT /F1 10 Tf 100 700 Td (ABA) Tj ET";
  const bytes = await docBytes([[head, "0 g"], [head, P1]], (doc) => {
    const a = doc.getPage(0).node.lookup(PDFName.of("Contents"), PDFArray);
    const b = doc.getPage(1).node.lookup(PDFName.of("Contents"), PDFArray);
    b.set(0, a.get(0)); // 첫 원소를 함께 쓴다
  });
  const t = await lineSession(bytes);
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "BBA"))));
  assert.equal(await contentOf(out.bytes, 0), `${head.replace("(ABA)", "(BBA)")}\n0 g\n`);
  assert.equal(await contentOf(out.bytes, 1), `${head}\n${P1}\n`);
});

test("옛 내용 스트림을 폼(XObject)이 가리키면 지우지 않는다", async () => {
  const bytes = await docBytes([P1, "/X Do"], (doc) => {
    const ctx = doc.context;
    const ref = doc.getPage(0).node.lookup(PDFName.of("Contents"), PDFArray).get(0) as PDFRef;
    const s = ctx.lookup(ref, PDFStream);
    s.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
    s.dict.set(PDFName.of("BBox"), ctx.obj([0, 0, 612, 792]));
    const res = doc.getPage(1).node.lookup(PDFName.of("Resources"), PDFDict);
    res.set(PDFName.of("XObject"), ctx.obj({ X: ref }));
  });
  const t = await lineSession(bytes);
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "BB"))));
  assert.notEqual(await contentOf(out.bytes, 0), `${P1}\n`);
  const pdf = await PDFDocument.load(new Uint8Array(out.bytes));
  const xres = pdf.getPage(1).node.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict);
  assert.equal(textOf(decodeContentStream(xres.lookup(PDFName.of("X"), PDFStream))), P1);
});

test("저장 결과에 닿지 않는 옛 내용 스트림이 없다", async () => {
  const t = await setup();
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"))));
  const all = await allStreams(out.bytes);
  assert.equal(all.includes("(ABA) Tj"), false);
  assert.equal(all.includes("(ACA) Tj"), true);
});

test("미리보기(copy 길) 결과에도 닿지 않는 옛 내용 스트림이 없다(저장과 달리 버리기 단계가 없어 쓰기 모듈이 지운다)", async () => {
  const t = await setup();
  const p = (await t.preview(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA")), "a:0")) as unknown as { result: { bytes: ArrayBuffer } };
  const all = await allStreams(p.result.bytes);
  assert.equal(all.includes("(ABA) Tj"), false);
  assert.equal(all.includes("(ACA) Tj"), true);
});

test("원본 쪽 트리에 같은 쪽 객체가 두 자리면 그 쪽의 편집은 거절한다(다른 자리까지 바뀌므로)", async () => {
  const bytes = await docBytes([P0, P1], (doc) => {
    const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
    kids.set(1, kids.get(0));
  });
  const t = await lineSession(bytes);
  // 판정 단계에서 막는다(과제 10 수정 1): 줄 정보는 쪽 까닭 duplicate-page, 판정은 blocked — 두 자리 모두
  for (const index of [0, 1]) {
    const info = (await t.ask({ type: "line-info", sourceId: "a", index, rotation: 0, edits: [] })) as unknown as { result: unknown };
    assert.deepEqual(info.result, { lines: [], block: "duplicate-page" });
  }
  const plain = await lineSession(await docBytes()); // 같은 내용의 보통 문서에서 지문을 얻는다(내용·원점의 함수)
  const e = await plain.edit(0, 0, "ACA");
  const j = (await t.ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print: e.print, text: "ACA" }, others: [] })) as unknown as { result: unknown };
  assert.deepEqual(j.result, { ok: false, reason: "blocked" });
  // 저장·미리보기의 거절은 겹 방어로 남는다(판정과 같은 blocked)
  const state = putLineEdit(t.state, "a:0", e);
  assert.deepEqual(errorOf(await t.build(state)), ["line-edit-refused", { page: "a:0", line: 0, reason: "blocked" }]); // 판정과 같은 까닭(과제 10 재검토 Minor B — 과제 16)
  assert.equal(errorOf(await t.preview(state, "a:0"))?.[0], "line-edit-refused");
});

test("개체 넣기와 함께: 글 편집이 감싸기(q … Q) 앞에 적용된다", async () => {
  const t = await setup();
  const state = withObjects(putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA")), { "a:0": [rect({ cx: 300, cy: 300 })] });
  const out = built(await t.build(state));
  const content = await contentOf(out.bytes, 0);
  assert.ok(content.includes(P0.replace("(ABA)", "(ACA)")), content);
  assert.equal(content.includes("(ABA)"), false);
  assert.ok(content.indexOf("(ACA)") < content.lastIndexOf(" re"), "개체의 그리기가 고친 내용 뒤에 붙는다");
  const p = (await t.preview(state, "a:0")) as unknown as { result: { bytes: ArrayBuffer } };
  assert.equal(await contentOf(p.result.bytes, 0), content);
});

test("끼워 넣은 쪽의 편집: 저장과 미리보기(subset 길)가 같다", async () => {
  const a = await docBytes([P1]);
  const b = await docBytes([P0]);
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  await ask({ type: "open", sourceId: "a", bytes: a.slice().buffer });
  await ask({ type: "add-source", sourceId: "b", bytes: b.slice().buffer });
  const info = (await ask({ type: "line-info", sourceId: "b", index: 0, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
  const e = { line: 0, print: info.result.lines[0]!.print, text: "AWA" };
  const j = (await ask({ type: "line-judge", sourceId: "b", index: 0, edit: e, others: [] })) as unknown as { result: { verdict: LineEdit["verdict"] } };
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: a.length, pageCount: 1 });
  state = insertSource(state, { id: "b", name: "b.pdf", byteLength: b.length, pageCount: 1 }, 1);
  state = putLineEdit(state, "b:0", { ...e, verdict: j.result.verdict });
  const out = built(await ask({ type: "build", sourceId: "a", state, assets: EMPTY }));
  const saved = await contentOf(out.bytes, 1);
  assert.ok(saved.includes("(AW"), saved);
  assert.equal(await contentOf(out.bytes, 0), `${P1}\n`);
  const p = (await ask({ type: "preview", sourceId: "a", state: { ...state, order: ["b:0"] }, assets: EMPTY })) as unknown as { ok: boolean; result: { bytes: ArrayBuffer; lines?: { lines: { text: string }[] } } };
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(await contentOf(p.result.bytes, 0), saved);
  assert.equal(p.result.lines!.lines[0]!.text, "AWA");
});

test("선반의 문서는 저장·미리보기 뒤에도 원본 그대로다(다시 판정해도 같은 답)", async () => {
  const t = await setup();
  const e = await t.edit(0, 0, "AWA");
  await t.build(putLineEdit(t.state, "a:0", e));
  await t.preview(putLineEdit(t.state, "a:0", e), "a:0");
  assert.deepEqual(await t.edit(0, 0, "AWA"), e);
});

test("판정이 남는 글(text)을 주면 화면은 그것을 편집 값으로 저장하고 통과한다, 접히는 글 그대로면 verify 로 거절한다(과제 8 보강 4)", async () => {
  const t = await setup();
  const e = await t.edit(0, 0, "ACA "); // 줄 끝 공백은 다시 읽으면 사라진다 — 판정의 text 는 "ACA"
  assert.equal(e.text, "ACA");
  const out = built(await t.build(putLineEdit(t.state, "a:0", e)));
  assert.equal(await contentOf(out.bytes, 0), `${P0.replace("(ABA)", "(ACA)")}\n`);
  const r = await t.build(putLineEdit(t.state, "a:0", { ...e, text: "ACA " }));
  assert.deepEqual(errorOf(r), ["line-edit-refused", { page: "a:0", line: 0, reason: "verify" }]);
});

// ── 4단계 B 과제 6: 서식을 저장·미리보기에 잇는다(검사 F9 — 서식은 입력이라 견주지 않고 갈래가 결과를 담는다) ──

const RED = { color: "#ff0000" } as const;
type PreviewOut = { ok: boolean; result: { bytes: ArrayBuffer; lines?: { lines: { text: string; verdict: unknown; format: unknown; fill: string | null }[] } } };

test("굵게 편집 저장: 쓴 내용에 2 Tr(줄 뒤 0 Tr 되적기), 보고 bold 1·안내", async () => {
  const t = await setup();
  const e = await t.edit(0, 1, "AB", { bold: true });
  assert.deepEqual(e.verdict.tags, ["bold"]);
  const out = built(await t.build(putLineEdit(t.state, "a:0", e)));
  const content = await contentOf(out.bytes, 0);
  assert.match(content, / 2 Tr \(AB\) Tj .* 0 Tr/, content);
  assert.deepEqual(out.detail.lineEdits, { total: 1, erased: 0, shifted: 0, bold: 1, imported: 0, sameName: 0, fallback: 0 });
  assert.ok(out.notices.includes("line-edits"));
});

test("판정 갈래에 bold 가 빠진 편집 값 → line-edit-refused(verify) — 저장·미리보기 모두", async () => {
  const t = await setup();
  const e = await t.edit(0, 1, "AB", { bold: true });
  const forged: LineEdit = { ...e, verdict: { tags: [], erased: 0, overflow: false } };
  const state = putLineEdit(t.state, "a:0", forged);
  assert.deepEqual(errorOf(await t.build(state)), ["line-edit-refused", { page: "a:0", line: 1, reason: "verify" }]);
  assert.deepEqual(errorOf(await t.preview(state, "a:0")), ["line-edit-refused", { page: "a:0", line: 1, reason: "verify" }]);
});

test("저장 때 서식이 거절되면 그 까닭(format-mode)으로 line-edit-refused", async () => {
  const t = await lineSession(await docBytes(["BT /F1 10 Tf 1 Tr 100 700 Td (AB) Tj ET"]));
  const plain = await t.edit(0, 0, "AB");
  const state = putLineEdit(t.state, "a:0", { ...plain, format: RED, verdict: { tags: [], erased: 0, overflow: false } });
  assert.deepEqual(errorOf(await t.build(state)), ["line-edit-refused", { page: "a:0", line: 0, reason: "format-mode" }]);
});

test("서식 없는 편집만 있는 쪽은 A 와 같은 바이트(서식 단계는 C1 을 그대로 돌려준다)", async () => {
  const t = await setup();
  let state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "ACA"));
  state = putLineEdit(state, "a:0", await t.edit(0, 2, "WW"));
  const out = built(await t.build(state));
  // A 의 시험(위 "저장: 고친 줄의 바이트만 다르고…")과 같은 기대 꼴
  assert.equal(await contentOf(out.bytes, 0), `${P0.replace("(ABA)", "(ACA)").replace("(CW)", "(WW)")}\n`);
  assert.equal(await contentOf(out.bytes, 1), `${P1}\n`);
});

test("서식 편집이 있는 쪽의 한 쪽 미리보기는 저장과 같은 바이트, 줄 정보에 format·fill, 다시 열면 같은 글·새 색(화면 = 저장 = 다시 연 결과)", async () => {
  const bytes = await docBytes();
  const t = await lineSession(bytes);
  const color = await t.edit(0, 0, "AWA", RED); // 글 + 색 한 편집
  const bold = await t.edit(0, 1, "AB", { bold: true }, [color]);
  const text = await t.edit(0, 2, "WW", undefined, [color, bold]);
  assert.deepEqual([color, bold, text].map((e) => e.verdict.tags), [["shifted"], ["bold"], ["shifted"]]);
  const state = putLineEdit(putLineEdit(putLineEdit(t.state, "a:0", color), "a:0", bold), "a:0", text);
  const out = built(await t.build(state));
  const saved = await contentOf(out.bytes, 0);
  assert.match(saved, /1 0 0 rg \(AWA\) Tj/, saved);
  assert.deepEqual(out.detail.lineEdits, { total: 3, erased: 0, shifted: 2, bold: 1, imported: 0, sameName: 0, fallback: 0 });
  const p = (await t.preview(state, "a:0")) as unknown as PreviewOut;
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(await contentOf(p.result.bytes, 0), saved, "미리보기 = 저장");
  const lines = p.result.lines!.lines;
  assert.deepEqual(lines.map((l) => [l.text, l.format, l.fill]), [["AWA", RED, "#000000"], ["AB", { bold: true }, "#000000"], ["WW", null, "#000000"]]);
  assert.deepEqual(lines.map((l) => l.verdict), [color.verdict, bold.verdict, text.verdict]);
  // 다시 연 결과: 저장한 파일을 새 세션으로 열면 같은 줄 글, 색 줄의 원본 채움이 새 색이다
  const again = await lineSession(new Uint8Array(out.bytes));
  const info = (await again.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: { lines: { text: string; fill: string | null }[] } };
  assert.deepEqual(info.result.lines.map((l) => [l.text, l.fill]), [["AWA", "#ff0000"], ["AB", "#000000"], ["WW", "#000000"]]);
  // 엔진이 새로 떠도(새 세션 — 찍힌 글자 집합이 없다) 같은 상태는 같은 바이트로 저장된다
  const respawned = await lineSession(bytes);
  assert.equal(await contentOf(built(await respawned.build(state)).bytes, 0), saved);
});

// ── 기존 그림 편집(5단계 A 과제 4): 쓰기 대상 쪽·엔진 꼴 검사·마지막 그물 ──

const IMG_PAGES = ["q 50 0 0 30 10 20 cm /Im0 Do Q", "q 20 0 0 20 5 5 cm /Im0 Do Q"];
async function imageDocBytes(pages: readonly string[] = IMG_PAGES): Promise<Uint8Array> {
  const doc = await buildSynthetic({ pages: pages.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: { kind: "image" } } });
  return doc.save({ useObjectStreams: false });
}

test("pageEditTargets: 그림 편집만 있는 쪽도 대상, 차례에 없는 쪽은 빠지고, 꼴이 어긋난 그림 편집은 MALFORMED", async () => {
  const t = await imageSession(await imageDocBytes());
  const edit = await t.editOf(0, 0, { delta: [1, 0, 0, 1, 3, 4] });
  const state = putImageEdit(t.state, "a:0", edit);
  assert.deepEqual(pageEditTargets(state).map((x) => [x.page, x.edits.length, x.images]), [["a:0", 0, [edit]]]);
  assert.deepEqual(pageEditTargets(deletePages(state, ["a:0"])), [], "지운 쪽의 그림 편집은 쓰지 않는다");
  const malformed = (e: unknown) => isEngineError(e) && e.code === "internal" && e.message === MALFORMED_REQUEST_TEXT;
  for (const bad of [{ "a:0": [{ ...edit, delta: [1, 0, 0, 1, Infinity, 0] }] }, { "a:0": [edit, edit] }, { "a:0": "x" }, null]) {
    assert.throws(() => pageEditTargets({ ...state, imageEdits: bad as never }), malformed, JSON.stringify(bad));
  }
});

test("저장 길: 그림 편집만 있는 쪽의 내용이 선반의 것과 다르면 image-edit-refused 이고 그 쪽은 그대로", async () => {
  const bytes = await imageDocBytes();
  const t = await imageSession(bytes);
  const state = putImageEdit(t.state, "a:1", await t.editOf(1, 0, { removed: true }));
  const sources = new Map([["a", await openDocument(bytes)]]);
  const pdf = await PDFDocument.load(await imageDocBytes([IMG_PAGES[0]!, `${IMG_PAGES[1]} 0 g`]), { updateMetadata: false });
  const leaf = pdf.getPage(1).node, contents = leaf.get(PDFName.of("Contents")), resources = leaf.get(PDFName.of("Resources"));
  await assert.rejects(writeAllPageEdits(pdf, new Map(), state, sources, new LineShelf(nodeCMaps)), (e) =>
    isEngineError(e) && e.code === "image-edit-refused" && JSON.stringify(e.image) === JSON.stringify({ draw: 0, why: "print" }));
  assert.equal(leaf.get(PDFName.of("Contents")), contents);
  assert.equal(leaf.get(PDFName.of("Resources")), resources);
});

test("선반 없이 다시 쓰면(정규화본) 그림 편집이 있으면 internal", async () => {
  const bytes = await imageDocBytes();
  const t = await imageSession(bytes);
  const state = putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true }));
  await assert.rejects(rewritePipeline(new Map([["a", await openDocument(bytes)]]), state, new Date(0)), (e) => isEngineError(e) && e.code === "internal");
  assert.deepEqual(requireNoImageEdits(t.state), NO_IMAGE_WRITES);
  assert.throws(() => requireNoImageEdits(state), (e) => isEngineError(e) && e.message === "그림 편집을 쓸 선반이 없습니다");
});
