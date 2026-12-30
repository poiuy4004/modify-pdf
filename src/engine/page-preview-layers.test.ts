// 쪽 미리보기·저장 수정 2회차(과제 6 재검토 M-A·M-B·M-C): 간접 값과 /D 없는 층 설정. 저장 그림이 원래 그림과 같고(화면 = 원본),
// 미리보기 = 저장인지 화소로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { insertSource, rotatePages } from "../core/page-ops.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { session } from "./test-support/build-check.ts";
import { jpegOf } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { drawPage, sampleObjects, withObjects } from "./test-support/preview-docs.ts";
import { acroBaseDoc, indirectSubtypeWidgetDoc, layerBaseDoc, layerOnlyDoc } from "./test-support/preview-widget-docs.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const ASSETS: AssetPayload = { images: { "img-1": jpegOf("#3060c0", 16, 12) }, fonts: {} };

async function inserted(docs: [SourceId, Uint8Array][]): Promise<{ held: Held; state: DocState }> {
  const { sources, state } = await session(docs);
  let s = state;
  for (const [id] of docs.slice(1)) {
    const d = sources.get(id)!;
    s = insertSource(s, { id, name: `${id}.pdf`, byteLength: d.original.length, pageCount: d.pages.length }, s.order.length);
  }
  return { held: { sources, base: docs[0]![0], normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) }, state: s };
}

/** 저장 결과의 쪽 그림들, 미리보기 그림 */
async function savedAndPreview(held: Held, state: DocState, page: PageId): Promise<{ saved: Uint8Array; preview: Uint8Array }> {
  const saved = (await buildDocument(held.sources, state, { now: NOW, assets: ASSETS })).bytes;
  const preview = new Uint8Array((await buildPreview(held, previewState(state, page), ASSETS)).bytes);
  return { saved, preview };
}

/** 개체 없는 쪽: 저장 그림 = 원본 그림(원본 문서의 그 쪽), 미리보기 = 저장 */
async function assertKept(held: Held, state: DocState, page: PageId, original: Uint8Array, originalIndex: number): Promise<void> {
  const { saved, preview } = await savedAndPreview(held, state, page);
  const s = await drawPage(saved, state.order.indexOf(page) + 1);
  assert.equal(diffPixels(s, await drawPage(original, originalIndex + 1)), 0, `${page}: 저장 = 원래 그림`);
  assert.equal(diffPixels(s, await drawPage(preview, 1)), 0, `${page}: 미리보기 = 저장`);
}

test("M-A: 바탕 /D /BaseState 가 간접 /OFF — 끼워 넣은 켜진 층이 저장에서 보이고(원래 그림과 같다) 미리보기 = 저장, 바탕 쪽도 그대로", async () => {
  const base = await layerBaseDoc("indirectOff"), ins = await layerOnlyDoc();
  const { held, state } = await inserted([["a", base], ["y", ins]]);
  await assertKept(held, state, "y:0", ins, 0);
  await assertKept(held, state, "a:0", base, 0);
  // 개체를 얹은 쪽(subset 길)도 미리보기 = 저장
  const s = withObjects(rotatePages(state, ["y:1"], 90), { "y:1": sampleObjects(300, 120, "img-1") });
  const { saved, preview } = await savedAndPreview(held, s, "y:1");
  assert.equal(diffPixels(await drawPage(saved, s.order.indexOf("y:1") + 1), await drawPage(preview, 1)), 0);
});

test("M-C: /D 없는 /OCProperties 바탕에 층 문서를 끼워 넣어도 바탕 쪽·끼워 넣은 쪽 저장 그림이 원래 그림과 같다", async () => {
  const base = await layerBaseDoc("noD"), ins = await layerOnlyDoc();
  const { held, state } = await inserted([["a", base], ["y", ins]]);
  await assertKept(held, state, "a:0", base, 0);
  await assertKept(held, state, "y:0", ins, 0);
  await assertKept(held, state, "y:1", ins, 1);
});

/** 저장 결과의 쪽 /Annots 에 /Subtype 이 (간접이든 아니든) /Widget 인 주석이 몇 개인가 */
async function widgetsLeft(bytes: Uint8Array, index: number): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const c = pdf.context;
  const annots = c.lookup(pdf.getPage(index).node.get(PDFName.of("Annots")));
  if (!(annots instanceof PDFArray)) return 0;
  return annots.asArray().filter((a) => {
    const d = c.lookup(a);
    return d instanceof PDFDict && c.lookup(d.get(PDFName.of("Subtype"))) === PDFName.of("Widget");
  }).length;
}

test("M-B: /Subtype 이 간접 이름인 위젯도 굳힌다(결과에 위젯이 남지 않음) — 바탕 /AcroForm 아래에서 미리보기 = 저장", async () => {
  const { held, state } = await inserted([["a", await acroBaseDoc()], ["x", await indirectSubtypeWidgetDoc()]]);
  const s = withObjects(rotatePages(state, ["x:1"], 90), { "x:0": sampleObjects(300, 120, "img-1") });
  for (const page of ["x:0", "x:1"]) {
    const { saved, preview } = await savedAndPreview(held, s, page);
    assert.equal(await widgetsLeft(saved, s.order.indexOf(page)), 0, `${page}: 위젯이 남았다`);
    assert.equal(diffPixels(await drawPage(saved, s.order.indexOf(page) + 1), await drawPage(preview, 1)), 0, page);
  }
});
