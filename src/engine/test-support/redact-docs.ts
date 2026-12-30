// 엔진 시험 전용(5단계 B1 과제 6a): 가리기 저장 시험의 문서·상태·세션 도우미. 제품 코드가 import 하지 않는다.
// 기본 문서: 612×792 쪽, 글꼴 F1(폭 500 — 20pt 에서 10pt, 상자 없는 글꼴이라 세로 판정 [−0.25em, 1.0em]).
// `BT /F1 20 Tf 100 600 Td (XAB) Tj ET` 의 X·A·B 는 x 100~110·110~120·120~130, 세로 595~620.
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../../core/coords.ts";
import type { DocState, PageId } from "../../core/doc-state.ts";
import { addRedaction, markApplied } from "../../core/redactions.ts";
import type { EngineResponse } from "../protocol.ts";
import type { ImagePayload } from "../draw-images.ts";
import type { AssetPayload } from "../protocol.ts";
import { lineDoc, simpleFont, widthsOf } from "./line-docs.ts";
import { lineSession } from "./line-session.ts";
import { NODE_DECODER_ENV } from "./decoder-env.ts";
import { syntheticBytes } from "./synthetic-pdf.ts";

export const TEXT = "BT /F1 20 Tf 100 600 Td (XAB) Tj ET";
/** 글자 A 만 걸치는 영역(쪽 공간, 상자 원점 0) */
export const AREA_A: Box = [111, 590, 119, 625];

/** 쪽마다 내용을 가진 612×792 문서(글꼴 F1 — 글 편집도 되게 내장 표시). tweak 으로 저장 전에 손본다 */
export async function redactDoc(pages: readonly (string | readonly string[])[], tweak?: (doc: PDFDocument, ctx: PDFContext) => void): Promise<Uint8Array> {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true }) }));
  tweak?.(doc, doc.context);
  return doc.save({ useObjectStreams: false });
}

/** 그 쪽에 영역을 더한다(applied 면 적용된 것으로) */
export function withArea(state: DocState, page: PageId, rect: Box, applied = true): DocState {
  const added = addRedaction(state, page, rect);
  assert.ok(added !== null, "영역을 더하지 못했다");
  return applied ? markApplied(added.state, { [page]: [added.id] }) : added.state;
}

/** 쪽 i 에 형식 XObject Fm0(내용·상자)을 더한다 */
export function addForm(doc: PDFDocument, i: number, content: string, bbox: readonly number[]): void {
  const ctx = doc.context;
  const form = ctx.register(ctx.stream(content, { Type: "XObject", Subtype: "Form", BBox: [...bbox] }));
  const res = doc.getPage(i).node.Resources()!;
  res.set(PDFName.of("XObject"), ctx.obj({ Fm0: form }));
}

/** 쪽 i 에 /Subtype 없는 XObject Fm0(내용·상자)을 더한다 — 폼으로도 그림으로도 읽지 않는 것(5단계 B2 과제 8b — D16, 겹친 영역만 form) */
export function addRawXObject(doc: PDFDocument, i: number, content: string, bbox: readonly number[]): void {
  const ctx = doc.context;
  const raw = ctx.register(ctx.stream(content, { Type: "XObject", BBox: [...bbox] }));
  doc.getPage(i).node.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Fm0: raw }));
}

/**
 * 모든 쪽이 자원 사전 하나(간접 — 쪽 0 의 글꼴을 담음)를 나눠 쓰게 하고, 그 /XObject 에 폼 F1·F2·…(contents 차례)를 둔다(5단계 B2 과제 8b — 개정 1 C1).
 * own 이 거짓이면 폼에 자기 /Resources 가 없어 그 사전을 물려받고, 참이면 폼마다 /Resources 로 같은 사전을 가리킨다(사전이 폼 자신을 이름으로 가진다).
 * 돌려주는 것: 나눠 쓰는 사전 ref 와 폼 ref 들
 */
export function addSharedForms(doc: PDFDocument, contents: readonly string[], bbox: readonly number[], own = false): { shared: PDFRef; forms: PDFRef[] } {
  const ctx = doc.context;
  const shared = ctx.register(ctx.obj({ Font: doc.getPage(0).node.Resources()!.get(PDFName.of("Font"))! }));
  const forms = contents.map((content) => ctx.register(ctx.stream(content, { Type: "XObject", Subtype: "Form", BBox: [...bbox], ...(own ? { Resources: shared } : {}) })));
  ctx.lookup(shared, PDFDict).set(PDFName.of("XObject"), ctx.obj(Object.fromEntries(forms.map((f, k) => [`F${k + 1}`, f]))));
  for (const page of doc.getPages()) page.node.set(PDFName.of("Resources"), shared);
  return { shared, forms };
}

/** 그림 Im0 을 쓰는 200×200 쪽들의 문서(그림 편집 시험용) */
export const imageDoc = (contents: readonly (string | readonly string[])[]): Promise<Uint8Array> =>
  syntheticBytes({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: { kind: "image" } } });

/** 세션(원본 "a")과, 그림·글꼴 짐을 실어 저장하는 build */
export async function redactSession(bytes: Uint8Array, password?: string) {
  const t = await lineSession(bytes, { decoders: NODE_DECODER_ENV }, password); // 그림 다시 쓰기 길을 밟는다(5단계 B2 과제 5)
  const build = (state: DocState, images: Readonly<Record<string, ImagePayload>> = {}, fonts: AssetPayload["fonts"] = {}) =>
    t.ask({ type: "build", sourceId: "a", state, assets: { images, fonts } });
  return { ...t, build };
}

/** 실패 응답의 오류 */
export function errorOf(r: EngineResponse): { code: string; redact?: unknown } {
  assert.equal(r.ok, false, "실패해야 했다");
  return (r as unknown as { error: { code: string; redact?: unknown } }).error;
}

/** 다시 연 결과 문서 */
export const reopen = (bytes: Uint8Array, password?: string): Promise<PDFDocument> =>
  PDFDocument.load(bytes, { updateMetadata: false, ...(password === undefined ? {} : { password }) });
