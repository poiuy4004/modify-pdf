// 쪽 미리보기 수정 1회차(과제 6 검토 I2·I3·I4(나), 덧붙임 A6): 그 쪽 위젯으로 subset 길, 더한 회전을 남긴 미리보기의 /Rotate,
// 끼워 넣은 쪽의 subset 길은 바탕 껍데기로(바탕 원본을 다시 읽지 않는다). 모두 미리보기 = 저장(화소)으로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { insertSource, rotatePages } from "../core/page-ops.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview, previewByCopy } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { session } from "./test-support/build-check.ts";
import { jpegOf, pngOf } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { baseDoc, drawPage, insertDoc, sampleObjects, withObjects } from "./test-support/preview-docs.ts";
import { baseCatalogDoc, layerFormDoc, widgetMixDoc } from "./test-support/preview-widget-docs.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const ASSETS: AssetPayload = { images: { "img-1": jpegOf("#3060c0", 16, 12), "img-2": pngOf("#20a040", 8, 8) }, fonts: {} };

const heldOf = (sources: Map<SourceId, OpenedDocument>, base: SourceId): Held => ({ sources, base, normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) });

/** 바탕 + 끼워 넣은 원본들(차례대로 끝에) */
async function inserted(docs: [SourceId, Uint8Array][]): Promise<{ held: Held; state: DocState }> {
  const { sources, state } = await session(docs);
  let s = state;
  for (const [id] of docs.slice(1)) {
    const d = sources.get(id)!;
    s = insertSource(s, { id, name: `${id}.pdf`, byteLength: d.original.length, pageCount: d.pages.length }, s.order.length);
  }
  return { held: heldOf(sources, docs[0]![0]), state: s };
}

async function previewBytes(held: Held, state: DocState, page: PageId): Promise<Uint8Array> {
  return new Uint8Array((await buildPreview(held, previewState(state, page), ASSETS)).bytes);
}

/** 저장 결과의 그 쪽과 미리보기를 둘 다 쪽 /Rotate 그대로 그려 다른 화소 수 */
async function diffWithSave(held: Held, state: DocState, page: PageId, preview?: Uint8Array): Promise<number> {
  const saved = await buildDocument(held.sources, state, { now: NOW, assets: ASSETS });
  const a = await drawPage(saved.bytes, state.order.indexOf(page) + 1);
  const b = await drawPage(preview ?? (await previewBytes(held, state, page)), 1);
  return diffPixels(a, b);
}

/** 위젯과 겹치는 개체(300×300 쪽의 아래쪽 띠를 덮는다) */
const overWidgets = () => sampleObjects(300, 120, "img-1");

test("I2: 끼워 넣은 원본에 /AcroForm 없이 위젯이 있으면 그 쪽은 subset 길 — 미리보기 = 저장(겹친 개체·/AS 없는 상태별 위젯·더한 90°)", async () => {
  const { held, state } = await inserted([["a", await baseDoc()], ["x", await widgetMixDoc()]]);
  const s = withObjects(rotatePages(state, ["x:1"], 90), { "x:0": overWidgets(), "x:1": overWidgets() });
  for (const page of ["x:0", "x:1"]) assert.equal(await diffWithSave(held, s, page), 0, page);
  assert.equal((await held.normalized.get("x", held.sources.get("x")!)).path, "copy", "카탈로그만으로는 copy 길이다(판정은 쪽 위젯)");
  // 대조군: copy 길로 강제하면 다르다
  const norm = await held.normalized.parse(held.sources.get("x")!);
  const forced = new Uint8Array((await previewByCopy(norm, previewState(s, "x:0"), ASSETS))!.bytes);
  assert.ok((await diffWithSave(held, s, "x:0", forced)) > 0, "copy 길이면 위젯이 개체 위에 그려진다");
});

test("I2: 위젯 없는 쪽은 그대로 copy 길(같은 원본의 다른 쪽에 위젯이 있어도)", async () => {
  const { held, state } = await inserted([["a", await baseDoc()], ["b", await insertDoc()]]);
  const s = withObjects(state, { "b:1": sampleObjects(400, 250, "img-2") });
  assert.equal(await diffWithSave(held, s, "b:1"), 0);
});

test("I3: 더한 회전을 남긴다 — /AcroForm 있는 위젯 문서의 돌린 쪽(NoRotate 위젯)도 미리보기 = 저장, 미리보기 /Rotate = 저장 /Rotate", async () => {
  const { held, state } = await inserted([["a", await baseDoc()], ["x", await widgetMixDoc({ acroForm: true })]]);
  let s = rotatePages(state, ["x:1", "a:1", "a:0"], 90);
  s = withObjects(s, { "x:0": overWidgets(), "x:1": overWidgets(), "a:1": sampleObjects(300, 200, "img-2") });
  for (const page of ["x:0", "x:1", "a:0", "a:1", "a:2"]) assert.equal(await diffWithSave(held, s, page), 0, page);
  const saved = await PDFDocument.load((await buildDocument(held.sources, s, { now: NOW, assets: ASSETS })).bytes, { updateMetadata: false });
  for (const page of ["x:1", "a:0", "a:1", "a:2", "b:0"].filter((p) => s.order.includes(p))) {
    const preview = await PDFDocument.load(await previewBytes(held, s, page), { updateMetadata: false });
    assert.equal(preview.getPage(0).getRotation().angle, saved.getPage(s.order.indexOf(page)).getRotation().angle, page);
  }
});

test("I4(나): 끼워 넣은 쪽의 subset 길은 바탕 껍데기로 — 바탕 원본 바이트를 다시 읽지 않는다", async () => {
  const { held, state } = await inserted([["a", await baseDoc()], ["y", await layerFormDoc()], ["x", await widgetMixDoc()]]);
  const s = withObjects(state, { "y:0": overWidgets(), "x:0": overWidgets() });
  const want = { y: await previewBytes(held, s, "y:0"), x: await previewBytes(held, s, "x:0") };
  // 바탕 원본 바이트를 읽을 수 없게 바꾼 세션에서도 끼워 넣은 쪽 미리보기는 같은 바이트다(바탕을 다시 열면 실패한다 — 아래 대조)
  const a = held.sources.get("a")!;
  const broken = new Map(held.sources);
  broken.set("a", { ...a, original: new Uint8Array([1, 2, 3]) });
  const held2 = heldOf(broken, "a"); // 껍데기는 세션이 쥔 파싱본(a.pdf)으로 만든다 — 원본 바이트를 쓰지 않는다
  assert.deepEqual(await previewBytes(held2, s, "y:0"), want.y);
  assert.deepEqual(await previewBytes(held2, s, "x:0"), want.x);
  await assert.rejects(buildDocument(broken, s, { now: NOW, assets: ASSETS }), "대조: 바탕을 다시 여는 저장은 실패한다");
});

test("I4(나): 바탕 /BaseState /OFF·NeedAppearances 바탕에 끼워 넣은 층·양식·위젯 쪽 — 껍데기 subset 길 미리보기 = 저장", async () => {
  const { held, state } = await inserted([["a", await baseCatalogDoc()], ["y", await layerFormDoc()], ["x", await widgetMixDoc()]]);
  const s = withObjects(rotatePages(state, ["x:1"], 90), { "a:0": overWidgets(), "y:0": overWidgets(), "x:0": overWidgets(), "x:1": overWidgets() });
  for (const page of ["a:0", "y:0", "x:0", "x:1"]) assert.equal(await diffWithSave(held, s, page), 0, page);
});
