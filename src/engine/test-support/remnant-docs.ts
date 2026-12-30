// 엔진 시험 전용(5단계 B3): 남은 곳 찾기 시험의 문서·읽기 도우미. 제품 코드가 import 하지 않는다.
// remnantDoc 의 글꼴 F1 은 /Widths 를 준 내장 표시 글꼴(폭 500 — 20pt 에서 10pt, /FontBBox 없음 → 세로 판정 [−0.25em, 1.0em]).
// 넣지 않은 표준 14 글꼴은 쪽 전체가 glyph-width 로 막히므로 이 길로 짓는다(GC23·B2-6). 줄은 x 100 에서 시작해 y 700, 670, 640 … (줄 간격 30pt).
import assert from "node:assert/strict";
import type { PageRoom } from "../../core/redact-fresh-rects.ts";
import { PDFDict, type PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../../core/coords.ts";
import { createDocState, type PageId } from "../../core/doc-state.ts";
import { rewritePipeline } from "../build.ts";
import { LineShelf } from "../line-shelf.ts";
import { openDocument } from "../open.ts";
import { RedactImageStore } from "../redact-image-store.ts";
import { NODE_DECODER_ENV } from "./decoder-env.ts";
import { withArea } from "./redact-docs.ts";
import { syntheticBytes } from "./synthetic-pdf.ts";
import { boxInside, pageRectToUser } from "../../core/redact-geometry.ts";
import { REDACT_INSIDE_EPS } from "../../core/redact-limits.ts";
import type { RemnantPageHits } from "../../core/remnant-report.ts";
import { foldRemnant } from "../../core/remnant-text.ts";
import { buildTermIndex, findTerms, mergeSpans } from "../../core/remnant-match.ts";
import { createFontReader } from "../line-font.ts";
import { GlyphFrames } from "../line-glyph-frames.ts";
import { judgeBox } from "../redact-form-glyphs.ts";
import { judgeOf } from "../redact-glyphs.ts";
import { remnantHay } from "../remnant-hay.ts";
import { pageHits } from "../remnant-page-hits.ts";
import { readPageGlyphs, type PageGlyphs } from "../remnant-page-glyphs.ts";
import { lineDoc, nodeCMaps, readPage, simpleFont, widthsOf } from "./line-docs.ts";

// 쪽 밖 출처에 글을 심은 문서(과제 7) — 이 파일이 120줄을 넘지 않게 remnant-plant.ts 에 두고 여기서 다시 내보낸다
export { plantDoc, type PlantAt, type PlantEnc } from "./remnant-plant.ts";
export type { PlantExtras } from "./remnant-plant-meta.ts";

const hex = (units: readonly number[]): string => units.map((u) => u.toString(16).padStart(2, "0")).join("");

/** 심은 글이 파일에 남을 수 있는 꼴들(과제 10 — 지우기 비움 확인): latin1·UTF-16BE·UTF-16LE·UTF-8·이름의 #2D·XML 엔터티·라틴1 16진(소·대문자) */
export function plantedForms(text: string): (string | Uint8Array)[] {
  const units = Array.from(text, (ch) => ch.charCodeAt(0));
  return [
    text, Uint8Array.from(units.flatMap((u) => [u >> 8, u & 0xff])), Uint8Array.from(units.flatMap((u) => [u & 0xff, u >> 8])),
    new TextEncoder().encode(text), text.replaceAll("-", "#2D"), text.replaceAll("-", "&#x2D;"),
    hex(units), hex(units).toUpperCase(), // 내용 스트림 안의 16진 문자열 <…>(과제 13 고침 1 M-2 — 인라인 BDC 의 /ActualText)
  ];
}

/** 줄 간격(pt) */
export const REMNANT_LINE_GAP = 30;

const escape = (s: string): string => s.replace(/[\\()]/g, (c) => `\\${c}`);

/** 쪽 하나의 내용: 줄마다 Tj, 줄 사이 0 −30 Td */
export function remnantContent(lines: readonly string[]): string {
  const shows = lines.map((l, i) => `${i === 0 ? "" : `0 -${REMNANT_LINE_GAP} Td `}(${escape(l)}) Tj`);
  return `BT /F1 20 Tf 100 700 Td ${shows.join(" ")} ET`;
}

/** 쪽마다 줄 글을 가진 612×792 문서 */
export function remnantDoc(pages: readonly (readonly string[])[]): Promise<PDFDocument> {
  return lineDoc(pages.map(remnantContent), (c) => ({ F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true }) }));
}

/** 쪽 i 의 두 층 글(getPages 의 쪽 사전 — 시험 문서는 고치지 않은 원본이라 결과 문서의 쪽과 같다). 읽지 못하면 시험 실패 */
export async function pageGlyphsOf(doc: PDFDocument, i = 0): Promise<PageGlyphs> {
  const pg = await readPageGlyphs(doc, doc.getPage(i).node, createFontReader(doc.context, nodeCMaps));
  assert.notEqual(pg, "unreadable", "쪽을 읽지 못했다");
  return pg as PageGlyphs;
}

/** 쪽 글을 말들(접기 전)로 찾아 그 쪽의 걸린 곳을 낸다(remnantHay → findTerms → mergeSpans → pageHits) */
export function remnantHitsOf(pg: PageGlyphs, terms: readonly string[], page: PageId, room: number | PageRoom): RemnantPageHits {
  const hay = remnantHay(pg);
  const spans = mergeSpans(findTerms(buildTermIndex(terms.map((t) => foldRemnant(t).text)), hay.text));
  return pageHits(pg, hay, spans, page, room);
}

/** 쪽 i 의 쪽 수준 글자 k 들의 판정 상자(시험이 엔진과 따로 셈한다 — judgeOf) */
export async function pageJudges(doc: PDFDocument, i: number, ks: readonly number[]): Promise<Box[]> {
  const read = (await readPage(doc, i))!;
  const frames = new GlyphFrames(read);
  return ks.map((k) => judgeBox(judgeOf(read.glyphs[k]!, frames.inkFrame(read.glyphs[k]!))));
}

/**
 * 1쪽이 그림 Im0 을 바로 그리고(상자 [20, 30, 120, 80]) 2쪽은 그 그림을 그리는 폼 Fm0 을 그리는 200×200 문서(과제 6 — D11 폼 안 그리기).
 * 표본은 0 이 아닌 값(가리기의 "바꿀 표본 없음"을 피함)
 */
export const imageInFormDoc = (): Promise<Uint8Array> => syntheticBytes({
  pages: [{ content: "q 100 0 0 50 20 30 cm /Im0 Do Q", uses: ["Im0"] }, { content: "q /Fm0 Do Q", uses: ["Fm0"] }],
  xobjects: { Im0: { kind: "image", sample: 128 }, Fm0: { kind: "form", content: "q 50 0 0 50 10 10 cm /Im0 Do Q", uses: ["Im0"] } },
});

/** 결과 문서에서 원본 "a" 를 계획 요청(report)으로 다시 쓴 쓸기 뒤 문서·남은 쪽 잎·지운 그림(areas 는 적용된 영역으로 더한다) */
export async function reportRun(bytes: Uint8Array, areas: readonly (readonly [PageId, Box])[]) {
  const opened = await openDocument(bytes);
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: opened.pages.length });
  for (const [page, rect] of areas) state = withArea(state, page, rect);
  const lines = new LineShelf(nodeCMaps);
  const { pdf, report } = await rewritePipeline(new Map([["a", opened]]), state, new Date(0), undefined, null, lines, { mode: "report" }, new RedactImageStore(NODE_DECODER_ENV));
  assert.ok(report.redactions !== null, "가리기가 돌지 않았다");
  const leaves = report.rebuilt.kept.map((ref) => pdf.context.lookup(ref, PDFDict));
  return { pdf, leaves, goneImages: report.redactions.goneImages };
}

/** 판정 상자마다 쪽 공간 사각형 가운데 하나가 품는다(사용자 공간으로 옮겨 견준다 — 9.1 ④) */
export function assertCovered(rects: readonly Box[], boxes: readonly Box[], pageBox: Box): void {
  for (const b of boxes) {
    assert.ok(rects.some((r) => boxInside(b, pageRectToUser(r, pageBox), REDACT_INSIDE_EPS)), `품지 못한 판정 상자 ${b}`);
  }
}
