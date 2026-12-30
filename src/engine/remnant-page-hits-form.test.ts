// 폼 안 글자의 걸린 곳 영역(5단계 B3 과제 5 고침 1 — 검토 M3): 사각형이 엔진의 폼 안 글자 판정(formGlyphJudges — 가리기 계획이 쓰는 판정)을 품는다.
// 폼 /Matrix 를 돌리고, 부른 자리에 cm 을 주고, MediaBox 원점을 0 이 아니게 해 9.1 ④ 를 본다.
import { test } from "node:test";
import { PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { pageResources } from "./build-resource-graph.ts";
import { createFontReader } from "./line-font.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { formGlyphJudges, judgeBox } from "./redact-form-glyphs.ts";
import { readFormCalls } from "./redact-form-read.ts";
import { scanPage } from "./redact-scan.ts";
import { nodeCMaps, readPage } from "./test-support/line-docs.ts";
import { addForm } from "./test-support/redact-docs.ts";
import { assertCovered, pageGlyphsOf, remnantDoc, remnantHitsOf } from "./test-support/remnant-docs.ts";

/** 쪽 0 의 폼 안 글자 k 들의 엔진 판정 상자 */
async function formJudges(doc: PDFDocument, ks: readonly number[]): Promise<Box[]> {
  const leaf = doc.getPage(0).node;
  const content = readPageContent(doc.context, leaf)!.bytes;
  const resources = pageResources(doc.context, leaf);
  const res = await resourceView(doc.context, resources, createFontReader(doc.context, nodeCMaps));
  const items = scanPage(doc.context, content, resources);
  if (items === "unreadable") throw new Error("훑기 실패");
  const tree = readFormCalls(doc.context, content, resources, res, items);
  if (!("calls" in tree)) throw new Error("폼 호출 나무를 얻지 못함");
  const judges = formGlyphJudges((await readPage(doc))!, tree.calls)!;
  return ks.map((k) => judgeBox(judges.get(k)!));
}

test("돌린 폼 행렬 + cm + 상자 원점 (30, 50): 사각형이 formGlyphJudges 의 판정 상자를 품는다", async () => {
  const doc = await remnantDoc([["x"]]);
  addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (KIM 7731) Tj ET", [0, 0, 612, 792]);
  const xo = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  xo.lookup(PDFName.of("Fm0"), PDFStream).dict.set(PDFName.of("Matrix"), doc.context.obj([0, 1, -1, 0, 500, 0]));
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("q 1 0 0 1 10 20 cm /Fm0 Do Q")));
  doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([30, 50, 642, 842]));
  const pg = await pageGlyphsOf(doc);
  const p = remnantHitsOf(pg, ["kim7731"], "a:0", 200);
  assertCovered(p.rects, await formJudges(doc, [0, 1, 2, 4, 5, 6, 7]), pg.pageBox);
});
