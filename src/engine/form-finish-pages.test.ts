// 5단계 C 최종 고침 E1: 지우기 뒤 판정·남는 채우기 글꼴 빼기는 카탈로그 쪽 트리를 걷지 않고 결과 쪽 ref 목록(rebuilt.kept)으로 /Annots 를 본다.
// 쪽 트리 걸음이 한도(깊이·개수)로 끊기던 길(10만 쪽 탐침)을 깊이 한도를 넘는 쪽 트리로 재현한다 — 결과 쪽 목록에는 한도가 없다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH } from "../core/form-limits.ts";
import type { PageRebuild } from "./build-pages.ts";
import { NO_FILL, type FormFillReport } from "./form-fill.ts";
import { fillOne, newAccumulator } from "./form-fill-one.ts";
import { finishForms } from "./form-finish.ts";
import { prepareFormFonts } from "./form-fonts.ts";
import { placedWidgets, placements } from "./form-place.ts";
import { walkFields } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { fontToUnicodeText } from "./test-support/form-session.ts";

const SECRET = "홍길동"; // 시험 문서의 원래 KR 글꼴에는 "한" 한 자만 있다

/** /Pages 와 실제 쪽 사이에 깊이 한도를 넘는 /Pages 사슬을 끼운다(쪽은 그대로 닿는다) */
function deepenPageTree(pdf: PDFDocument, pages: readonly PDFRef[]): void {
  const ctx = pdf.context;
  const root = pdf.catalog.lookup(N("Pages"), PDFDict);
  let kids = ctx.obj([...pages]);
  for (let i = 0; i < FORM_MAX_DEPTH + 8; i++) {
    const node = ctx.obj({ Type: "Pages", Kids: kids, Count: pages.length });
    const ref = ctx.register(node);
    for (const k of kids.asArray()) ctx.lookup(k, PDFDict).set(N("Parent"), ref);
    kids = ctx.obj([ref]);
  }
  root.set(N("Kids"), kids);
}

/** 한글 값을 person.name 에 채운 문서와 채우기 보고(파이프라인의 fillForms 와 같은 fillOne 한 칸) */
async function filledKorean() {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const ctx = pdf.context, acro = ctx.lookup(pdf.catalog.get(N("AcroForm")), PDFDict);
  const pages = pdf.getPages().map((p) => p.ref);
  const place = placements(ctx, pages);
  const walked = walkFields(ctx, acro).fields.find((f) => f.name === FIELD.single)!;
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") });
  const acc = newAccumulator();
  await fillOne(pdf, acro, { name: FIELD.single, walked, remaining: placedWidgets(walked, place) }, { kind: "text", text: SECRET }, place, fonts, acc);
  const fill: FormFillReport = { ...NO_FILL, substitute: acc.substitute, fields: acc.fields, acroForm: acro, registered: fonts.registered };
  assert.equal(acc.substitute, 1);
  const widget = acc.fields[0]!.widgets[0]!, page = ctx.lookup(pages[place.get(widget)!.page]!, PDFDict);
  return { pdf, pages, fill, walked, widget, page };
}

async function finished(pdf: PDFDocument, pages: readonly PDFRef[], fill: FormFillReport) {
  deepenPageTree(pdf, pages);
  const rebuilt = { kept: pages, basePlaced: pages } as unknown as PageRebuild;
  const report = await finishForms(pdf, rebuilt, fill, false);
  const bytes = await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { report, cmap: await fontToUnicodeText(bytes) };
}

test("E1 B1 꼴(가린 위젯): 쪽 트리가 한도를 넘어도 채운 셈에서 빼고, 가린 값의 글자가 어느 ToUnicode 에도 없다", async () => {
  const { pdf, pages, fill, walked, widget, page } = await filledKorean();
  const ctx = pdf.context, annots = page.lookup(N("Annots"), PDFArray);
  page.set(N("Annots"), ctx.obj(annots.asArray().filter((r) => ctx.lookup(r) !== widget)));
  const fields = fill.acroForm!.lookup(N("Fields"), PDFArray); // B1 은 위젯을 쪽에서 떼고 칸을 /Fields 에서 뺀다(가리기 가지치기)
  fill.acroForm!.set(N("Fields"), ctx.obj(fields.asArray().filter((r) => ctx.lookup(r) !== walked.chain[0])));
  const { report, cmap } = await finished(pdf, pages, fill);
  assert.deepEqual(report.subtracted, { filled: 0, substitute: 1 });
  assert.equal(report.scrubbed, 0);
  assert.equal(report.fontsPruned, 1);
  assert.deepEqual([...SECRET].filter((c) => cmap.includes(c)), []);
});

test("E1 B3 꼴(값 지움): 쪽 트리가 한도를 넘어도 scrubbed 로 세고, 지운 값의 글자가 어느 ToUnicode 에도 없다", async () => {
  const { pdf, pages, fill, walked, widget } = await filledKorean();
  walked.dict.delete(N("V"));
  widget.delete(N("AP"));
  const { report, cmap } = await finished(pdf, pages, fill);
  assert.equal(report.scrubbed, 1);
  assert.deepEqual(report.subtracted, { filled: 0, substitute: 1 });
  assert.equal(report.fontsPruned, 1);
  assert.deepEqual([...SECRET].filter((c) => cmap.includes(c)), []);
});

test("E1 대조: 위젯이 남은 칸의 채우기 글꼴은 쪽 트리가 한도를 넘어도 남는다", async () => {
  const { pdf, pages, fill } = await filledKorean();
  const { report, cmap } = await finished(pdf, pages, fill);
  assert.deepEqual(report.subtracted, { filled: 0, substitute: 0 });
  assert.equal(report.fontsPruned, 0);
  assert.ok([...SECRET].every((c) => cmap.includes(c)));
});
