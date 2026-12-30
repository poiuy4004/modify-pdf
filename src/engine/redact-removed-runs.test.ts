// 가리기가 뺀 글자의 글 모으기(5단계 B3 과제 4 — 계획 D2): writeRedactions 의 removedLines·unmapped 와 removedLines 함수.
// 글꼴 F1 은 폭 500(20pt 에서 10pt) — `100 600 Td (KIM 7731 X)` 의 글자 x 는 K 100~110·I 110~120·M 120~130·공백 130~140·7 140~150·7 150~160·3 160~170·1 170~180.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { redactTargets, writeRedactions } from "./redact-write.ts";
import { removedLines } from "./redact-removed-runs.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { session } from "./test-support/build-check.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { addForm, redactDoc, reopen, withArea } from "./test-support/redact-docs.ts";
import type { Line } from "./line-group.ts";

const AREA_7731: Box = [141, 590, 179, 625];
const AREA_KIM_7731: Box = [101, 590, 179, 625];

/** 문서를 열어 쪽마다 영역들을 적용하고 report 갈래로 쓴다 */
async function written(bytes: Uint8Array, areas: readonly (readonly [string, Box])[], mode: "report" | "apply" = "report") {
  const { state } = await session([["a", bytes]]);
  const s = areas.reduce((acc, [page, rect]) => withArea(acc, page, rect), state);
  const pdf = await reopen(bytes);
  const targets = redactTargets(pdf.context, pdf.getPages().map((p) => p.ref), s.order, s, new Map());
  return writeRedactions(pdf, targets, mode, { loadCMap: nodeCMaps, images: new RedactImageStore(null) });
}

test("apply 갈래(저장·미리보기)는 뺀 글을 모으지 않는다 — 쓰는 곳은 계획 요청뿐(최종 고침 M3)", async () => {
  const r = await written(await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET"]), [["a:0", AREA_7731]], "apply");
  assert.deepEqual([r.removedLines, r.unmapped], [[], 0]);
});

test("뺀 글자만 조각으로 — 7731 만 덮으면 [[\"7731\"]]·unmapped 0", async () => {
  const r = await written(await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET"]), [["a:0", AREA_7731]]);
  assert.deepEqual(r.removedLines, [["7731"]]);
  assert.equal(r.unmapped, 0);
});

test("공백 글자는 그대로, 가상의 공백(gap)은 \" \" — KIM 7731", async () => {
  const real = await written(await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET"]), [["a:0", AREA_KIM_7731]]);
  assert.deepEqual(real.removedLines, [["KIM 7731"]]);
  // TJ 의 −500 틈(10pt ≥ 0.2em)은 가상의 공백
  const gap = await written(await redactDoc(["BT /F1 20 Tf 100 600 Td [(KIM) -500 (7731 X)] TJ ET"]), [["a:0", AREA_KIM_7731]]);
  assert.deepEqual(gap.removedLines, [["KIM 7731"]]);
  assert.equal(gap.unmapped, 0);
});

test("대응 없는 글자(ToUnicode 없이 /Differences 의 모르는 이름)는 조각을 끊고 unmapped 로 센다", async () => {
  const doc = await lineDoc(["BT /F1 20 Tf 100 600 Td (KI) Tj /F2 20 Tf (A) Tj /F1 20 Tf (M7) Tj ET"], (c) => ({
    F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true }),
    F2: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true, encoding: { Type: "Encoding", Differences: [65, "zzqunknown"] } }),
  }));
  const r = await written(await doc.save({ useObjectStreams: false }), [["a:0", [101, 590, 149, 625]]]);
  assert.equal(r.reports[0]!.areas[0]!.blocked, null, "쪽이 막히지 않아야 한다");
  assert.deepEqual(r.removedLines, [["KI", "M7"]]);
  assert.equal(r.unmapped, 1);
});

test("막힌 영역의 글자는 들지 않는다(빼지 않았으므로)", async () => {
  // 둘째 줄은 Tr 7(잘라내기) — 그 영역은 glyph-clip-mode 로 막힌다
  const bytes = await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET BT /F1 20 Tf 7 Tr 100 500 Td (ZZ99) Tj ET"]);
  const r = await written(bytes, [["a:0", AREA_7731], ["a:0", [101, 490, 139, 525]]]);
  assert.deepEqual(r.reports[0]!.areas.map((a) => a.blocked), [null, "glyph-clip-mode"]);
  assert.deepEqual(r.removedLines, [["7731"]]);
});

test("폼 안 글자를 덮으면 그 폼 줄의 조각이 따로 든다(쪽 내용 차례)", async () => {
  const bytes = await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET q /Fm0 Do Q"], (doc) =>
    addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (FORM 99) Tj ET", [0, 0, 612, 792]));
  const r = await written(bytes, [["a:0", AREA_7731], ["a:0", [101, 390, 169, 425]]]);
  assert.deepEqual(r.reports[0]!.areas.map((a) => a.blocked), [null, null]);
  assert.deepEqual(r.removedLines, [["7731"], ["FORM 99"]]);
  assert.equal(r.unmapped, 0);
});

test("폼 안의 폼 글자도 쪽 읽기 번호로 옮긴다(두 폼 Do·안쪽 폼 앞뒤 글자)", async () => {
  const bytes = await redactDoc(["BT /F1 20 Tf 100 700 Td (PAGE) Tj ET q /Fm0 Do Q q /Fm0 Do Q"], (doc, ctx) => {
    const font = doc.getPage(0).node.Resources()!.get(PDFName.of("Font"))!;
    const inner = ctx.register(ctx.stream("BT /F1 20 Tf 100 300 Td (IN 55) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792] }));
    const outer = ctx.register(ctx.stream("BT /F1 20 Tf 100 500 Td (OUT 1) Tj ET /Fm1 Do BT /F1 20 Tf 100 200 Td (TAIL 8) Tj ET", {
      Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792], Resources: { Font: font, XObject: { Fm1: inner } },
    }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Fm0: outer }));
  });
  // IN 55 의 "55"(x 130~150)와 TAIL 8 의 "8"(x 150~160)
  const r = await written(bytes, [["a:0", [131, 290, 149, 325]], ["a:0", [151, 190, 159, 225]]]);
  assert.deepEqual(r.reports[0]!.areas.map((a) => a.blocked), [null, null]);
  // 같은 폼을 두 번 그리므로 두 실행 모두에서 뺀다(쪽 내용 차례: 첫 실행의 안쪽·꼬리, 둘째 실행의 안쪽·꼬리)
  assert.deepEqual(r.removedLines, [["55"], ["8"], ["55"], ["8"]]);
  assert.equal(r.unmapped, 0);
});

test("여러 쪽은 쪽 차례로 잇는다", async () => {
  const bytes = await redactDoc(["BT /F1 20 Tf 100 600 Td (KIM 7731 X) Tj ET", "BT /F1 20 Tf 100 600 Td (ABC 4455 Y) Tj ET"]);
  const r = await written(bytes, [["a:1", AREA_7731], ["a:0", AREA_KIM_7731]]);
  assert.deepEqual(r.removedLines, [["KIM 7731"], ["4455"]]);
});

test("removedLines: 줄마다 조각(뺀 글자가 없는 줄은 없음), 대응표 없는 글자(�)는 끊고 센다", () => {
  const g = (k: number, text: string) => ({ kind: "glyph" as const, k, text });
  const line = (units: Line["units"]) => ({ units }) as unknown as Line;
  const lines = [
    line([g(0, "A"), g(1, "B"), { kind: "gap", before: 2, width: 5 }, g(2, "C"), g(3, "�"), g(4, "D"), g(5, "E")]),
    line([g(6, "x")]),
    line([g(7, "Q"), { kind: "gap", before: 8, width: 5 }, g(8, "R")]),
  ];
  assert.deepEqual(removedLines(lines, new Set([0, 1, 2, 3, 4, 8])), { lines: [["AB C", "D"], ["R"]], unmapped: 1 });
  // 빼지 않은 글자 뒤의 gap 은 조각 머리에 붙지 않는다
  assert.deepEqual(removedLines(lines, new Set([1, 2, 5])), { lines: [["B C", "E"]], unmapped: 0 });
});
