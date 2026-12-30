// 엔진 테스트 전용(과제 7 — 딸린 것 정리): 편집해 만들고 결과를 다시 읽는 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { insertSource } from "../../core/page-ops.ts";
import type { DocState } from "../../core/doc-state.ts";
import { buildDocument } from "../build.ts";
import type { BuildResult } from "../build.ts";
import { session } from "./build-check.ts";
import { withOrder } from "./build-docs.ts";

export const NOW = new Date(Date.UTC(2026, 11, 7));
export const ids = (indices: readonly number[], src = "a"): string[] => indices.map((i) => `${src}:${i}`);
export const load = (bytes: Uint8Array, password?: string): Promise<PDFDocument> =>
  PDFDocument.load(bytes, { updateMetadata: false, ...(password !== undefined ? { password } : {}) });
export const name = (s: string): PDFName => PDFName.of(s);

/** 바탕 하나에서 keep(원본 쪽 번호 차례)만 남겨 만든다 */
export async function keepPages(bytes: Uint8Array, keep: readonly number[]): Promise<BuildResult> {
  const { sources, state } = await session([["a", bytes]]);
  return buildDocument(sources, withOrder(state, ids(keep)), { now: NOW });
}

/** 바탕 a 끝에 원본 b 를 모두 끼워 넣은 상태. order 를 주면 그 차례(쪽 번호 "a:0"·"b:3" 꼴)만 남긴다 */
export async function insertAll(base: Uint8Array, src: Uint8Array, order?: readonly string[], pw?: { a?: string; b?: string }): Promise<{ result: BuildResult; state: DocState }> {
  const { sources, state } = await session([["a", base, pw?.a], ["b", src, pw?.b]]);
  const b = sources.get("b");
  let s = insertSource(state, { id: "b", name: "b.pdf", byteLength: src.length, pageCount: b?.pages.length ?? 0 }, state.order.length);
  if (order !== undefined) s = withOrder(s, order);
  return { result: await buildDocument(sources, s, { now: NOW }), state: s };
}

/** 쪽 하나의 /Annots 사전들 */
export function annotsOf(doc: PDFDocument, page: number): PDFDict[] {
  const leaf = doc.getPages()[page]?.node;
  const list = leaf?.lookup(name("Annots"));
  return list instanceof PDFArray ? list.asArray().map((a) => doc.context.lookup(a, PDFDict)) : [];
}

/** 주석의 쪽 이동 대상(/Dest 또는 /A /GoTo 의 /D)의 첫 원소 */
export function linkTarget(doc: PDFDocument, annot: PDFDict): PDFObject | undefined {
  const dest = annot.get(name("Dest")) ?? doc.context.lookup(annot.get(name("A")), PDFDict).get(name("D"));
  const arr = doc.context.lookup(dest);
  return arr instanceof PDFArray ? arr.get(0) : dest;
}

/** 책갈피 차례(최상위 → First/Next 로) 와 각 항목 사전 */
export function outlineItems(doc: PDFDocument, parent?: PDFDict): PDFDict[] {
  const ctx = doc.context;
  const root = parent ?? (ctx.lookup(doc.catalog.get(name("Outlines"))) as PDFDict | undefined);
  const out: PDFDict[] = [];
  let cur = root?.get(name("First"));
  for (let guard = 0; cur instanceof PDFRef && guard < 1000; guard++) {
    const item = ctx.lookup(cur, PDFDict);
    out.push(item);
    cur = item.get(name("Next"));
  }
  return out;
}

export const titleOf = (item: PDFDict): string => (item.get(name("Title")) as unknown as { decodeText(): string }).decodeText();

/** 결과 쪽 ref 차례 */
export const pageRefs = (doc: PDFDocument): PDFRef[] => doc.getPages().map((p) => p.ref);
