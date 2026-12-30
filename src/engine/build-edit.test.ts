// 과제 6: 편집한 상태대로 결과를 만든다(순서·삭제·회전·끼워 넣기·빈 쪽) — 지운 쪽의 내용은 결과 어디에도 없다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { isPristine } from "../core/doc-state.ts";
import { canUndo, commit, createHistory, undo } from "../core/history.ts";
import { deletePages, insertBlank, insertSource, rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { EngineError } from "./errors.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { pageText, popplerPages, renderPage, session, textOrder } from "./test-support/build-check.ts";
import { sharedDoc, withOrder } from "./test-support/build-docs.ts";
import { pdftotext, readFixture } from "./test-support/fixtures.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));
const ids = (indices: readonly number[], src = "a"): string[] => indices.map((i) => `${src}:${i}`);
const load = async (bytes: Uint8Array): Promise<PDFDocument> => PDFDocument.load(bytes, { updateMetadata: false });
const objectCount = async (bytes: Uint8Array): Promise<number> => (await load(bytes)).context.enumerateIndirectObjects().length;

let richCache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (richCache ??= await richDoc());

test("순서 [7,0,3,9]: 쪽 수 4, 글자 차례, 한 층 트리, 쪽마다 MediaBox·Resources, 상속 크기·회전", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const out = await buildDocument(sources, withOrder(state, ids([7, 0, 3, 9])), { now: NOW });
  assert.equal(popplerPages(out.bytes), 4);
  assert.deepEqual(textOrder(pdftotext(out.bytes), r.marks), [7, 0, 3, 9].map((i) => r.marks[i]));
  const doc = await load(out.bytes);
  const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray).asArray();
  assert.equal(kids.length, 4);
  for (const k of kids) {
    const leaf = doc.context.lookup(k, PDFDict);
    assert.equal(leaf.get(PDFName.of("Type")), PDFName.of("Page"));
    assert.ok(leaf.get(PDFName.of("MediaBox")) !== undefined && leaf.get(PDFName.of("Resources")) !== undefined);
  }
  const [p0, p1] = doc.getPages();
  assert.deepEqual([p0?.getMediaBox().width, p0?.getMediaBox().height, p0?.getRotation().angle], [400, 300, 90]);
  assert.deepEqual([p1?.getMediaBox().width, p1?.getMediaBox().height, p1?.getRotation().angle], [300, 400, 0]);
});

test("회전: 쪽0 +90 → 90, 쪽7(원본 90) +270 → 0, 쪽8 +90 → 180", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  let s = rotatePages(state, ["a:0", "a:8"], 90);
  s = rotatePages(s, ["a:7"], -90);
  const doc = await load((await buildDocument(sources, s, { now: NOW })).bytes);
  const angles = doc.getPages().map((p) => p.getRotation().angle);
  assert.deepEqual([angles[0], angles[7], angles[8], angles[1]], [90, 0, 180, 0]);
});

test("쪽3(필터 없음)·쪽8(Flate) 삭제: 그 글자·그림이 결과 어디에도 없고, 남은 쪽 글자는 있고, 객체 수가 줄었다", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const out = await buildDocument(sources, withOrder(state, ids([0, 1, 2, 4, 5, 6, 7, 9])), { now: NOW });
  const full = await buildDocument(sources, state, { forceRewrite: true, now: NOW });
  const text = pdftotext(out.bytes);
  for (const i of [3, 8]) {
    assert.ok(!text.includes(r.marks[i] as string), `글자 ${i}`);
    assert.equal(await appearsAnywhere(out.bytes, r.marks[i] as string), false, `marks[${i}]`);
    assert.equal(await appearsAnywhere(out.bytes, r.imageBytes[i] as Uint8Array), false, `imageBytes[${i}]`);
  }
  for (const i of [0, 1, 2, 4, 5, 6, 7, 9]) assert.ok(text.includes(r.marks[i] as string), `남은 글자 ${i}`);
  assert.ok((await objectCount(out.bytes)) < (await objectCount(full.bytes)));
});

test("나눠 쓰는 자원: 쪽3 삭제 → Im3 이름 없음, Im0·1·2·4 와 F1 은 남고, 남은 쪽 그림이 다시 쓰기만 한 것과 화소까지 같다", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const kept = [0, 1, 2, 4, 5, 6, 7, 8, 9];
  const out = await buildDocument(sources, withOrder(state, ids(kept)), { now: NOW });
  const full = await buildDocument(sources, state, { forceRewrite: true, now: NOW });
  const doc = await load(out.bytes);
  for (const page of doc.getPages().slice(0, 4)) {
    const res = page.node.Resources() as PDFDict;
    assert.deepEqual(res.lookup(PDFName.of("XObject"), PDFDict).keys().map((k) => k.decodeText()).sort(), ["Im0", "Im1", "Im2", "Im4"]);
    assert.ok(res.lookup(PDFName.of("Font"), PDFDict).get(PDFName.of("F1")) !== undefined);
  }
  kept.forEach((orig, i) => assert.ok(renderPage(out.bytes, i + 1).equals(renderPage(full.bytes, orig + 1)), `결과 쪽 ${i}`));
});

test("rich 쪽5 만 끼워 넣기: 뒤 묶음이 나눠 쓰던 Im6~Im9 와 MARK-6~9 가 결과 어디에도 없다", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", readFixture("en-times.pdf")], ["b", r.bytes]]);
  let s = insertSource(state, { id: "b", name: "b.pdf", byteLength: r.bytes.length, pageCount: 10 }, 1);
  s = withOrder(s, ["a:0", "b:5"]);
  const out = await buildDocument(sources, s, { now: NOW });
  assert.equal(popplerPages(out.bytes), 2);
  assert.ok(pageText(out.bytes, 2).includes(r.marks[5] as string));
  for (const i of [0, 1, 2, 3, 4, 6, 7, 8, 9]) {
    assert.equal(await appearsAnywhere(out.bytes, r.marks[i] as string), false, `marks[${i}]`);
    assert.equal(await appearsAnywhere(out.bytes, r.imageBytes[i] as Uint8Array), false, `imageBytes[${i}]`);
  }
  assert.equal(await appearsAnywhere(out.bytes, r.imageBytes[5] as Uint8Array), true);
});

test("끼워 넣은 원본의 쪽 일부만: 지운 쪽만 쓰던 그림·글자가 없다, 나눠 쓰는 글꼴은 한 벌", async () => {
  const shared = await sharedDoc("ins");
  const { sources, state } = await session([["a", readFixture("ko-nanumgothic.pdf")], ["b", shared.bytes]]);
  const all = insertSource(state, { id: "b", name: "b.pdf", byteLength: 1, pageCount: 3 }, 1);
  const whole = await load((await buildDocument(sources, all, { now: NOW })).bytes);
  const helvetica = whole.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of("BaseFont")) === PDFName.of("Helvetica"));
  assert.equal(helvetica.length, 1);
  const out = await buildDocument(sources, withOrder(all, ["a:0", "b:0", "b:2"]), { now: NOW });
  assert.equal(await appearsAnywhere(out.bytes, shared.imageBytes[1] as Uint8Array), false);
  assert.equal(await appearsAnywhere(out.bytes, shared.marks[1] as string), false);
  assert.equal(await appearsAnywhere(out.bytes, shared.imageBytes[2] as Uint8Array), true);
});

test("끼워 넣기: ko-nanumgothic 자리 1 에 en-times 전부 → 쪽 수 합, 결과 쪽1 글자 = en-times 쪽0", async () => {
  const en = readFixture("en-times.pdf");
  const { sources, state } = await session([["a", readFixture("ko-nanumgothic.pdf")], ["b", en]]);
  const enPages = popplerPages(en);
  const s = insertSource(state, { id: "b", name: "b.pdf", byteLength: en.length, pageCount: enPages }, 1);
  const out = await buildDocument(sources, s, { now: NOW });
  assert.equal(popplerPages(out.bytes), 1 + enPages);
  assert.equal(pageText(out.bytes, 2), pageText(en, 1));
});

test("빈 쪽(300×400)을 자리 2 에, +90 → 크기·글자 없음·회전 90", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  let s = insertBlank(state, "a:1", { width: 300, height: 400 }, "blank-1");
  s = rotatePages(s, ["blank-1"], 90);
  const out = await buildDocument(sources, s, { now: NOW });
  const page = (await load(out.bytes)).getPages()[2];
  assert.deepEqual([page?.getMediaBox().width, page?.getMediaBox().height, page?.getRotation().angle], [300, 400, 90]);
  assert.equal(pageText(out.bytes, 3), "");
});

test("바탕 쪽을 모두 지우고 끼워 넣은 쪽만 → 저장 성공, 쪽 수, 바탕 글자 없음", async () => {
  const r = await rich();
  const en = readFixture("en-times.pdf");
  const { sources, state } = await session([["a", r.bytes], ["b", en]]);
  const enPages = popplerPages(en);
  const s = insertSource(state, { id: "b", name: "b.pdf", byteLength: en.length, pageCount: enPages }, 0);
  const out = await buildDocument(sources, withOrder(s, ids(Array.from({ length: enPages }, (_, i) => i), "b")), { now: NOW });
  assert.equal(popplerPages(out.bytes), enPages);
  for (const m of r.marks) assert.equal(await appearsAnywhere(out.bytes, m), false, m);
});

test("암호: 열기 암호 바탕을 돌린 결과는 암호가 있어야 열리고, 암호 바탕을 끼워 넣은 결과는 암호 없이 열린다", async () => {
  const open = readFixture("ko-nanumgothic-open.pdf");
  const locked = await session([["a", open, "test1234"]]);
  const rotated = await buildDocument(locked.sources, rotatePages(locked.state, ["a:0"], 90), { now: NOW });
  assert.throws(() => pdftotext(rotated.bytes));
  assert.equal(pdftotext(rotated.bytes, "test1234"), pdftotext(open, "test1234"));
  const plain = await session([["a", readFixture("en-times.pdf")], ["b", open, "test1234"]]);
  const s = insertSource(plain.state, { id: "b", name: "b.pdf", byteLength: open.length, pageCount: 1 }, 0);
  const out = await buildDocument(plain.sources, s, { now: NOW });
  assert.equal(pageText(out.bytes, 1), pageText(open, 1, "test1234"));
});

test("원본 그대로·손으로 되돌린 상태는 원본 바이트, 세션 원본은 바뀌지 않고 두 번 만들어도 같다", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  assert.deepEqual((await buildDocument(sources, state)).bytes, r.bytes);
  const back = rotatePages(rotatePages(state, ["a:2"], 90), ["a:2"], -90);
  assert.deepEqual((await buildDocument(sources, back)).bytes, r.bytes);
  const before = sources.get("a")?.original.slice();
  const edited = withOrder(state, ids([9, 1, 4]));
  const one = await buildDocument(sources, edited, { now: NOW });
  const two = await buildDocument(sources, edited, { now: NOW });
  assert.deepEqual(sources.get("a")?.original, before);
  assert.deepEqual(textOrder(pdftotext(one.bytes), r.marks), textOrder(pdftotext(two.bytes), r.marks));
});

test("이력: 삭제·회전·끼워 넣기·빈 쪽을 커밋한 뒤 끝까지 되돌리면 원본 바이트", async () => {
  const r = await rich();
  const en = readFixture("en-times.pdf");
  const { sources, state } = await session([["a", r.bytes], ["b", en]]);
  let h = createHistory(state);
  h = commit(h, deletePages(h.present, ["a:3"]));
  h = commit(h, rotatePages(h.present, ["a:1"], 90));
  h = commit(h, insertSource(h.present, { id: "b", name: "b.pdf", byteLength: en.length, pageCount: popplerPages(en) }, 2));
  h = commit(h, insertBlank(h.present, "a:0", { width: 100, height: 100 }, "blank-1"));
  assert.equal((await buildDocument(sources, h.present, { now: NOW })).identity, false);
  while (canUndo(h)) h = undo(h);
  assert.ok(isPristine(h.present));
  assert.deepEqual((await buildDocument(sources, h.present)).bytes, r.bytes);
});

test("/Info 없는 문서는 결과에도 /Info 가 없다", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const out = await load((await buildDocument(sources, withOrder(state, ids([1, 0])), { now: NOW })).bytes);
  assert.equal(out.context.trailerInfo.Info, undefined);
});

test("세션에 없는 원본을 가리키면 source-missing", async () => {
  const { sources, state } = await session([["a", readFixture("en-times.pdf")]]);
  const s = insertSource(state, { id: "zz", name: "z.pdf", byteLength: 1, pageCount: 1 }, 0);
  await assert.rejects(buildDocument(sources, s), (e: unknown) => e instanceof EngineError && e.code === "source-missing");
});
