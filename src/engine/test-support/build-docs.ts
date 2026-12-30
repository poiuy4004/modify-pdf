// 엔진 테스트 전용: 만들기(buildDocument) 시험에 쓰는 작은 문서와 상태 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { PDFDocument, PDFName, StandardFonts } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import type { DocState, PageId, SourceId } from "../../core/doc-state.ts";

/** 쪽 차례(order)만 바꾼 상태: ids 에 든 쪽만 그 차례로 남긴다(pages 에는 남은 쪽만) */
export function withOrder(state: DocState, ids: readonly PageId[]): DocState {
  const pages = Object.fromEntries(ids.map((id) => [id, state.pages[id]])) as DocState["pages"];
  const used = new Set<SourceId>([state.base, ...ids.flatMap((id) => (state.pages[id]?.kind === "source" ? [state.pages[id].source] : []))]);
  const sources = Object.fromEntries(Object.entries(state.sources).filter(([id]) => used.has(id))) as DocState["sources"];
  return { ...state, sources, pages, order: [...ids] };
}

export interface SharedDoc {
  bytes: Uint8Array;
  /** 쪽 i 의 글자 */
  marks: string[];
  /** 쪽 i 만 쓰는 그림의 날바이트(서로 다르다) */
  imageBytes: Uint8Array[];
}

/**
 * 3쪽 문서: 쪽 셋이 /Resources 사전 하나(간접 객체)를 나눠 쓴다 — 글꼴 F1(Helvetica 하나)과 쪽마다 따로 쓰는 그림 Im0~Im2.
 * 글자는 `SHARED-i-<tag>`, 그림 바이트는 tag 와 쪽 번호로 만든 64바이트(찾기 쉬운 무늬).
 */
export async function sharedDoc(tag: string): Promise<SharedDoc> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = doc.embedStandardFont(StandardFonts.Helvetica);
  const marks = [0, 1, 2].map((i) => `SHARED-${i}-${tag}`);
  const imageBytes = [0, 1, 2].map((i) => Uint8Array.from({ length: 64 }, (_, k) => (k * 7 + i * 31 + tag.length * 13 + 1) & 0xff));
  const images: Record<string, PDFRef> = {};
  imageBytes.forEach((b, i) => {
    images[`Im${i}`] = ctx.register(ctx.stream(b, { Type: "XObject", Subtype: "Image", Width: 8, Height: 8, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  });
  const shared = ctx.register(ctx.obj({ Font: { F1: font.ref }, XObject: images }));
  marks.forEach((mark, i) => {
    const page = doc.addPage([200, 200]);
    const content = `q 40 0 0 40 20 120 cm /Im${i} Do Q BT /F1 14 Tf 20 60 Td (${mark}) Tj ET`;
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
    page.node.set(PDFName.of("Resources"), shared);
  });
  return { bytes: await doc.save({ useObjectStreams: false }), marks, imageBytes };
}
