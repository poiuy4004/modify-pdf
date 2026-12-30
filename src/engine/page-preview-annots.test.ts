// 미리보기 = 저장(화소) — 주석(3단계 과제 8): 글자 표시·메모는 쪽 내용이 아니라 /Annots 로 들어간다. copy 길(정규화본 쪽 복사), subset 길
// (쪽에 위젯이 있거나 카탈로그에 /AcroForm — 저장 경로 그대로), 끼워 넣은 위젯 문서(굳히기가 위젯을 내용으로 만든 뒤 우리 주석을 단다),
// 빈 쪽, 쪽 회전 0·90·180·270(원본 /Rotate + 더한 회전)에서 미리보기 그림과 저장 결과 그 쪽 그림이 화소까지 같다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import type { PageObject } from "../core/objects.ts";
import { insertBlank, insertSource, rotatePages } from "../core/page-ops.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { axisQuad, mark, note } from "./test-support/annot-docs.ts";
import { session } from "./test-support/build-check.ts";
import { rect } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { baseDoc, drawPage, insertDoc, withObjects } from "./test-support/preview-docs.ts";
import { widgetMixDoc } from "./test-support/preview-widget-docs.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const NO_ASSETS: AssetPayload = { images: {}, fonts: {} };
const N = (s: string): PDFName => PDFName.of(s);
const heldOf = (sources: Map<SourceId, OpenedDocument>, base: SourceId): Held => ({ sources, base, normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) });

/** 쪽 공간 w×h 안에 형광펜(축 정렬 + 20° 기울어진 줄 둘)·밑줄·취소선·메모 둘, 그리고 내용 개체 하나(사각형 — 내용과 주석이 함께) */
function annotSample(w: number, h: number): PageObject[] {
  const c = Math.cos(Math.PI / 9), s = Math.sin(Math.PI / 9);
  const at = (ox: number, oy: number, a: number, u: number) => [ox + a * c - u * s, oy + a * s + u * c];
  const tilted = (ox: number, oy: number) => [...at(ox, oy, 0, 12), ...at(ox, oy, w * 0.4, 12), ...at(ox, oy, 0, 0), ...at(ox, oy, w * 0.4, 0)];
  return [
    rect({ cx: w * 0.5, cy: h * 0.5, w: w * 0.2, h: h * 0.1 }, { fill: "#40a0ff", opacity: 0.6 }),
    mark("highlight", [...axisQuad(w * 0.08, h * 0.7, w * 0.6, h * 0.78), ...tilted(w * 0.1, h * 0.2), ...tilted(w * 0.1, h * 0.2 + 16)], "#ffeb3b"),
    mark("underline", axisQuad(w * 0.1, h * 0.55, w * 0.5, h * 0.62), "#e53935"),
    mark("strike", axisQuad(w * 0.55, h * 0.4, w * 0.9, h * 0.48), "#1e88e5"),
    note(w * 0.8, h * 0.95, "첫 메모\n둘째 줄"),
    note(w * 0.05, h * 0.3, "", "#66bb6a"),
  ];
}

async function compare(held: Held, state: DocState, page: PageId): Promise<number> {
  const saved = await buildDocument(held.sources, state, { now: NOW, assets: NO_ASSETS });
  const preview = new Uint8Array((await buildPreview(held, previewState(state, page), NO_ASSETS)).bytes);
  const a = await drawPage(saved.bytes, state.order.indexOf(page) + 1);
  const b = await drawPage(preview, 1);
  return diffPixels(a, b);
}

/** 바탕(보통·90·270·CropBox·상속 쪽) + 끼워 넣은 문서(90·보통) + 빈 쪽. 더한 회전으로 최종 0·90·180·270 이 모두 나온다 */
async function rotatedSession() {
  const { sources, state } = await session([["a", await baseDoc()], ["b", await insertDoc()]]);
  const b = sources.get("b")!;
  let s = insertSource(state, { id: "b", name: "b.pdf", byteLength: b.original.length, pageCount: b.pages.length }, 5);
  s = insertBlank(s, "a:4", { width: 320, height: 240 }, "blank-1");
  s = rotatePages(s, ["a:1", "a:3"], 90); // 90+90 = 180, 0+90 = 90
  s = rotatePages(rotatePages(s, ["b:0"], 90), ["b:0"], 90); // 90+180 = 270
  s = rotatePages(s, ["blank-1"], -90); // 270
  const per: Record<PageId, PageObject[]> = {};
  for (const id of s.order) per[id] = annotSample(240, 180);
  return { held: heldOf(sources, "a"), state: withObjects(s, per) };
}

const FINAL_ROTATION: Record<string, number> = { "a:0": 0, "a:1": 180, "a:2": 270, "a:3": 90, "a:4": 0, "b:0": 270, "b:1": 0, "blank-1": 270 };

test("미리보기 = 저장(화소), 주석: copy 길·빈 쪽·끼워 넣은 쪽, 최종 회전 0·90·180·270 — 그리고 주석이 정말 보인다", async () => {
  const { held, state } = await rotatedSession();
  const saved = await PDFDocument.load((await buildDocument(held.sources, state, { now: NOW, assets: NO_ASSETS })).bytes, { updateMetadata: false });
  for (const page of Object.keys(FINAL_ROTATION)) {
    assert.equal(saved.getPages()[state.order.indexOf(page)]!.getRotation().angle, FINAL_ROTATION[page], `${page} 회전`);
    assert.equal(await compare(held, state, page), 0, page);
  }
  // 헛 비교가 아니다: 주석만 뺀 미리보기와 다르다
  for (const page of ["a:0", "a:1", "b:0", "blank-1"]) {
    const only = withObjects({ ...state, objects: {}, layers: {} }, { [page]: annotSample(240, 180).slice(0, 1) });
    const a = await drawPage(new Uint8Array((await buildPreview(held, previewState(state, page), NO_ASSETS)).bytes), 1);
    const b = await drawPage(new Uint8Array((await buildPreview(held, previewState(only, page), NO_ASSETS)).bytes), 1);
    assert.ok(diffPixels(a, b) > 1500, `${page}: 주석이 보인다(${diffPixels(a, b)})`);
  }
});

/** 결과 쪽의 /Annots 가운데 우리 것(/NM)과 위젯 수 */
function annotKinds(doc: PDFDocument, index: number): { ours: string[]; widgets: number } {
  const arr = doc.context.lookup(doc.getPages()[index]!.node.get(N("Annots")));
  const list = arr instanceof PDFArray ? arr.asArray().map((x) => doc.context.lookup(x) as PDFDict) : [];
  return {
    ours: list.filter((d) => d.has(N("NM"))).map((d) => (d.get(N("Subtype")) as PDFName).decodeText()),
    widgets: list.filter((d) => d.get(N("Subtype")) === N("Widget")).length,
  };
}

test("미리보기 = 저장(화소), 주석: subset 길 — 쪽에 위젯이 있는 바탕(돌림 0·90·180), 카탈로그 /AcroForm 문서를 끼워 넣은 쪽(굳히기가 우리 주석을 건드리지 않는다)", async () => {
  const { sources, state } = await session([["w", await widgetMixDoc()], ["f", await widgetMixDoc({ acroForm: true })]]);
  const f = sources.get("f")!;
  let s = insertSource(state, { id: "f", name: "f.pdf", byteLength: f.original.length, pageCount: f.pages.length }, 2);
  s = rotatePages(s, ["w:1"], 90);
  s = rotatePages(rotatePages(s, ["f:0"], 90), ["f:0"], 90);
  const per: Record<PageId, PageObject[]> = {};
  for (const id of s.order) per[id] = annotSample(300, 300);
  s = withObjects(s, per);
  const held = heldOf(sources, "w");
  for (const page of s.order) assert.equal(await compare(held, s, page), 0, page);
  // 저장 결과: 바탕 쪽은 위젯이 그대로 있고 우리 주석 다섯이 뒤에, 끼워 넣은 쪽은 위젯을 굳혀(빼고) 우리 주석 다섯만
  const out = await PDFDocument.load((await buildDocument(held.sources, s, { now: NOW, assets: NO_ASSETS })).bytes, { updateMetadata: false });
  const want = ["Highlight", "Underline", "StrikeOut", "Text", "Text"];
  const base = annotKinds(out, 0), ins = annotKinds(out, 2);
  assert.deepEqual(base.ours, want);
  assert.ok(base.widgets > 0, "바탕 위젯은 남는다");
  assert.deepEqual(ins.ours, want);
  assert.equal(ins.widgets, 0, "끼워 넣은 위젯은 굳혀졌다");
});
