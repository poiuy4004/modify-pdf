// 문단 판정의 재료(5단계 D 과제 9 — paragraph-env.ts): planEnvOf 의 겹침 장애물(scanBoxes — 과제 8 이 시험 없이 남긴 것)·주석 상자·가린 줄(D35),
// safeScan 의 읽지 못함, 문단이 없을 때의 NO_ENV.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import { LineShelf } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { NO_ENV, planEnvOf, safeScan } from "./paragraph-env.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const TEXT = "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET";
/** 칠 사각형 하나, 인라인 그림 하나(20×10 자리 300,300), 클립이 있는 음영 하나 + 클립 없는 음영(쪽 전체 — 넣지 않는다) */
const PAINT = "q 0 0 1 rg 90 500 200 50 re f Q q 20 0 0 10 300 300 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q q 10 20 30 40 re W n /Sh1 sh Q q /Sh1 sh Q";

async function shelfOf(body: string, tweak?: (doc: PDFDocument) => void) {
  const doc = await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  tweak?.(doc);
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(await doc.save({ useObjectStreams: false })));
  return { lines, view: await lines.page(0) };
}
const withShading = (doc: PDFDocument) =>
  doc.getPage(0).node.Resources()!.set(PDFName.of("Shading"), doc.context.obj({ Sh1: { ShadingType: 2, ColorSpace: "DeviceRGB", Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0], C1: [1, 1, 1], N: 1 } } }));
const withAnnot = (doc: PDFDocument) =>
  doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([{ Type: "Annot", Subtype: "Square", Rect: [400, 400, 450, 420] }]));

test("planEnvOf: 칠·인라인 그림·클립 있는 음영의 상자를 장애물로 싣고(scanBoxes), 클립 없는 음영은 넣지 않는다 — 주석 상자는 annots", async () => {
  const { lines, view } = await shelfOf(`${TEXT} ${PAINT}`, (d) => (withShading(d), withAnnot(d)));
  const env = planEnvOf(lines, 0, view, []);
  const round = (b: readonly number[]) => b.map((v) => Math.round(v * 1000) / 1000);
  assert.deepEqual(env.paint.map(round), [[90, 500, 290, 550], [300, 300, 320, 310], [10, 20, 40, 60]]);
  assert.deepEqual(env.annots, [[400, 400, 450, 420]]);
  assert.deepEqual([env.redacted?.size, env.areas], [0, []], "적용된 가리기가 없으면 가린 줄 없음");
});

test("planEnvOf: 적용된 가리기 사각형(쪽 공간)에 걸친 줄 번호와 사용자 공간 영역(D35)", async () => {
  const { lines, view } = await shelfOf(TEXT);
  const env = planEnvOf(lines, 0, view, [[95, 685, 130, 693]]); // 둘째 줄(CCC — 기준선 688)만
  assert.deepEqual([...env.redacted!], [1]);
  assert.deepEqual(env.areas, [[95, 685, 130, 693]]);
});

test("safeScan: 내용 문법이 깨지면 던지지 않고 unreadable — planEnvOf 는 장애물 없이(겹침을 알리지 못할 뿐 쓰기는 같다)", async () => {
  const { lines, view } = await shelfOf(TEXT);
  const ctx = lines.doc.context;
  assert.equal(safeScan({ ctx, content: Uint8Array.from("q (abc", (c) => c.charCodeAt(0)), resources: undefined }), "unreadable");
  assert.ok(Array.isArray(safeScan({ ctx, content: Uint8Array.from("0 0 10 10 re f", (c) => c.charCodeAt(0)), resources: undefined })));
  const broken = await shelfOf(`${TEXT} q 0 0 10 10 re f (unterminated`);
  assert.deepEqual(planEnvOf(broken.lines, 0, broken.view.model === null ? view : broken.view, []).paint, []);
});

test("NO_ENV 는 장애물·가린 줄이 없고 고칠 수 없다", () => {
  assert.deepEqual(NO_ENV, { paint: [], annots: [] });
  assert.ok(Object.isFrozen(NO_ENV));
});
