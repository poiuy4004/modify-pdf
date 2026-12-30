// 획 상태 추적(4단계 B 과제 2): 획 명령(G·RG·K·CS·SC·SCN·w·j·d)과 gs 의 LW·LJ·D·CA·ca 가 글자의 paint 에 남는다.
// 획 명령은 글자 상태 캐시를 버리지 않는다(GlyphState 는 그대로 — A 의 mixedState·sameState 판정이 바뀌지 않는다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import { lineDoc, readPage, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { INITIAL_PAINT } from "./line-paint.ts";

const W = widthsOf({ A: 600, B: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const glyphs = async (body: string) => (await readPage(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET`], fonts)))!.glyphs;
/** 첫 쪽 자원에 /ExtGState 사전을 더한다 */
const withGs = (doc: PDFDocument, gs: Record<string, Record<string, unknown>>): PDFDocument => {
  doc.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), doc.context.obj(gs as never));
  return doc;
};

test("획 명령과 gs 가 글자의 paint 에 남고, 글자 상태는 그대로다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 RG 2 w 1 j [3 1] 0 d (B) Tj ET"], fonts);
  const r = (await readPage(doc))!;
  const [a, b] = r.glyphs;
  assert.deepEqual(a!.paint, INITIAL_PAINT);
  assert.equal(b!.paint.stroke, "DeviceRGB|RG 1 0 0");
  assert.equal(b!.paint.width, "2");
  assert.equal(b!.paint.join, "1");
  assert.equal(b!.paint.dash, "[3 1] 0");
  assert.equal(b!.paint.unknown, false);
  assert.equal(a!.state, b!.state); // 같은 캐시 객체 — 획 명령은 touched() 를 부르지 않는다
});

test("q/Q 는 paint 를 되돌린다", async () => {
  const [a, b] = await glyphs("q 3 w 0 0 1 RG (A) Tj Q (B) Tj");
  assert.equal(a!.paint.width, "3");
  assert.equal(a!.paint.stroke, "DeviceRGB|RG 0 0 1");
  assert.deepEqual(b!.paint, INITIAL_PAINT);
});

test("읽지 못한 w 는 unknown, 다음 바른 w 가 푼다", async () => {
  const [a, b] = await glyphs("(x) w (A) Tj 2 w (B) Tj");
  assert.equal(a!.paint.unknown, true);
  assert.equal(b!.paint.unknown, false);
  assert.equal(b!.paint.width, "2");
});

test("읽지 못한 d 는 w 가 바르게 정해도 풀리지 않는다(필드마다 따로)", async () => {
  const [a, b, c] = await glyphs("[(x)] 0 d (A) Tj 2 w (B) Tj [] 0 d (A) Tj");
  assert.equal(a!.paint.unknown, true);
  assert.equal(b!.paint.unknown, true);
  assert.equal(c!.paint.unknown, false);
  assert.equal(c!.paint.dash, "[] 0");
});

test("CS·SC·SCN: 지금 획 색 공간이 지문에 들고, K·G 는 장치 공간", async () => {
  const [a, b, c, d] = await glyphs("/Cs1 CS 0 0 1 SC (A) Tj 0.5 SCN (B) Tj 0 0 0 1 K (A) Tj 0.3 G (B) Tj");
  assert.equal(a!.paint.stroke, "/Cs1|SC 0 0 1");
  assert.equal(b!.paint.stroke, "/Cs1|SCN 0.5");
  assert.equal(c!.paint.stroke, "DeviceCMYK|K 0 0 0 1");
  assert.equal(d!.paint.stroke, "DeviceGray|G 0.3");
});

test("gs: LW·LJ·D·CA·ca 가 paint 에, 찾지 못한 이름은 바꾸지 않고, 읽지 못한 값은 unknown", async () => {
  const doc = withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (A) Tj /Nope gs (B) Tj /G2 gs (A) Tj ET"], fonts), {
    G1: { LW: 2.5, LJ: 1, D: [[3, 2], 0], CA: 0.5, ca: 0.25 },
    G2: { LW: "Bad" },
  });
  const [a, b, c] = (await readPage(doc))!.glyphs;
  assert.deepEqual(a!.paint, { ...INITIAL_PAINT, width: "2.5", join: "1", dash: "[3 2] 0", strokeAlpha: 0.5, fillAlpha: 0.25 });
  assert.deepEqual(b!.paint, a!.paint);
  assert.equal(c!.paint.unknown, true);
});

test("이름이 아닌 gs 피연산자는 어느 사전인지 몰라 unknown, gs 값은 반올림하지 않는다(수정 1)", async () => {
  const doc = withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (A) Tj 5 gs /F1 10 Tf (B) Tj ET"], fonts), { G1: { LW: 0.123456, LJ: 1 } });
  const [a, b] = (await readPage(doc))!.glyphs;
  assert.equal(a!.paint.width, "0.123456");
  assert.equal(b!.paint.unknown, true);
});

test("피연산자가 수가 아닌 G·RG·K(와 g·rg·k)는 PDF.js 처럼 아무것도 바꾸지 않는다(수정 1)", async () => {
  const [a, b] = await glyphs("/Cs1 CS 0 0 1 SC /Cs1 cs 0 0 1 sc (A) Tj (x) G /y RG (z) K (x) g /y rg (z) k 1 0 0 SC 1 0 0 sc (B) Tj");
  assert.equal(b!.paint.stroke, "/Cs1|SC 1 0 0"); // 공간이 그대로 /Cs1
  assert.equal(b!.state.fill, "/Cs1|sc 1 0 0");
  assert.equal(b!.paint.unknown, false);
  assert.equal(a!.paint.stroke, "/Cs1|SC 0 0 1");
});

test("피연산자가 모자란 장치 색 연산자는 건너뛰고, 남으면 마지막 n 개를 쓴다 — PDF.js 전처리기와 같게(과제 2 재검토 m2)", async () => {
  // 설치본 pdf.worker.mjs EvaluatorPreprocessor.read: 가변 인자가 아닌 연산자는 인자가 모자라면 "Skipping command" 로 건너뛰고,
  // 남으면 앞의 것을 빼고 마지막 numArgs 개만 쓴다(g·G 1, rg·RG 3, k·K 4)
  const [a, b, c] = await glyphs(
    "/Cs1 CS 0 0 1 SC /Cs1 cs 0 0 1 sc (A) Tj G RG K g rg k 0.5 rg 0.5 RG 1 2 K 1 2 k (B) Tj 9 0.25 g 9 0 1 0 RG (C) Tj",
  );
  assert.equal(a!.state.fill, "/Cs1|sc 0 0 1");
  assert.equal(b!.state.fill, "/Cs1|sc 0 0 1"); // 피연산자가 0·1·2 개 — 아무것도 바꾸지 않는다
  assert.equal(b!.paint.stroke, "/Cs1|SC 0 0 1");
  assert.equal(c!.state.fill, "DeviceGray|g 0.25"); // 남는 9 는 버리고 마지막 하나
  assert.equal(c!.paint.stroke, "DeviceRGB|RG 0 1 0");
});
