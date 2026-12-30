// 바탕 가르기(5단계 D 과제 16 고침 1 — 조정자 판정 F3): 문단 전체를 덮어도 장애물에서 빠지는 바탕은 칠한 축 정렬 사각형(re 하나, 또는 닫힌 네 점 축 정렬 경로)뿐이다.
// 지도·구분선·곡선·돌린 사각형·획만 그은 경로는 상자가 문단을 덮어도 장애물이라 늘어난 줄과 겹치면 알린다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { PageModel } from "./line-apply.ts";
import { scanBoxes } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { paragraphJudgementOk } from "./paragraph-reply-shapes.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { redactDoc, redactSession } from "./test-support/redact-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"; // 문단 상자 [100, 673.8, 142, 708.8]
const GROW = "AAA BBB CCC AA BBB AAA CCC"; // 한 줄 는다(기준선 664)
const input = (m: PageModel, text: string): ParagraphInput => ({ lines: [0, 1, 2], prints: [0, 1, 2].map((n) => m.lines[n]!.print), text });

async function scanned(content: string): Promise<readonly ScanItem[]> {
  const ctx = (await PDFDocument.create()).context;
  const items = scanPage(ctx, Uint8Array.from(content, (c) => c.charCodeAt(0)), undefined);
  assert.notEqual(items, "unreadable");
  return items as readonly ScanItem[];
}

/** 그림 하나(문단과 늘어난 줄을 모두 덮는다)를 둔 쪽에서 문단을 늘렸을 때 겹침 알림이 있는가 */
async function overlapWith(drawing: string): Promise<boolean> {
  const m = await modelOf(await lineDoc([PARA], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
  const r = planParagraph(m, input(m, GROW), { ...scanBoxes(await scanned(drawing)), annots: [] });
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.grown === 1, JSON.stringify(r));
  return r.plan.verdict.overlap;
}

const FILLED_RECT = "q 0.9 g 80 600 300 150 re f Q";
const FILLED_QUAD = "q 0.9 g 80 600 m 380 600 l 380 750 l 80 750 l h f Q";
const FILLED_OPEN_QUAD = "80 600 m 380 600 l 380 750 l 80 750 l f"; // 칠은 경로를 닫는다
const COMPLEX = "80 600 m 380 600 l 380 750 l 230 760 l 80 750 l h f"; // 다섯 점(지도 조각처럼)
const CURVE = "80 600 m 380 600 l 380 750 c 80 750 l h f";
const ROTATED = "q 0.7071 0.7071 -0.7071 0.7071 300 400 cm 0 0 400 400 re f Q";
const STROKED = "80 600 300 150 re S";
const TWO_RECTS = "80 600 300 150 re 0 0 10 10 re f";

test("F3: 칠한 re·닫힌 네 점 축 정렬 경로는 바탕 후보(paint), 그 밖의 칠·획 경로는 늘 장애물(shapes)", async () => {
  for (const d of [FILLED_RECT, FILLED_QUAD, FILLED_OPEN_QUAD]) assert.deepEqual(scanBoxes(await scanned(d)).shapes, [], d);
  for (const d of [COMPLEX, CURVE, ROTATED, STROKED, TWO_RECTS]) {
    const s = scanBoxes(await scanned(d));
    assert.equal(s.shapes.length, 1, d);
    assert.deepEqual(s.paint, [], d);
  }
});

test("F3: 문단을 덮는 칠한 사각형은 바탕이라 겹침이 아니다", async () => {
  assert.equal(await overlapWith(FILLED_RECT), false);
  assert.equal(await overlapWith(FILLED_QUAD), false);
});

test("F3: 문단을 덮는 복잡한 경로(지도 조각)·돌린 사각형은 장애물 — 늘어난 줄과 겹치면 알린다", async () => {
  assert.equal(await overlapWith(COMPLEX), true);
  assert.equal(await overlapWith(ROTATED), true);
});

test("F3: 획만 그은 사각형은 상자가 문단을 덮어도 바탕이 아니다 — 겹침으로 알린다", async () => {
  assert.equal(await overlapWith(STROKED), true);
});

// 고침 2 I1: 모양을 모르는 경로(피연산자가 수가 아님·CTM 을 모름)는 모든 곳 상자(±Infinity)로 온다 — 장애물이지만 쪽 상자로 잘라 유한하게
const NON_NUMERIC = "80 600 m /x 600 l 380 750 l 80 750 l h f";
const UNKNOWN_CTM = "q 1 0 0 /x 0 0 cm 80 600 300 150 re f Q";

test("고침 2 I1: 모양을 모르는 경로의 장애물은 쪽 상자로 잘린다 — 겹침은 알리고 상자는 유한하다", async () => {
  const m = await modelOf(await lineDoc([PARA], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
  for (const d of [NON_NUMERIC, UNKNOWN_CTM]) {
    const env = scanBoxes(await scanned(d));
    assert.ok(env.shapes.some((b) => !b.every(Number.isFinite)), `${d}: 훑기는 모든 곳 상자를 준다`);
    const r = planParagraph(m, input(m, GROW), { ...env, annots: [] });
    assert.ok(r.ok && r.plan !== null && r.plan.verdict.overlap, d);
    assert.deepEqual(r.plan.overlaps, [m.deps.bounds], d);
  }
});

test("고침 2 I1: 모양을 모르는 경로가 있는 쪽의 문단 판정 응답이 워커 경계 꼴 검사(paragraphJudgementOk)를 지난다", async () => {
  for (const d of [NON_NUMERIC, UNKNOWN_CTM]) {
    const t = await redactSession(await redactDoc([`${PARA} ${d}`]));
    const info = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: LinePageInfo };
    const lines = [0, 1, 2], prints = lines.map((n) => info.result.lines[n]!.print);
    const j = (await t.ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: { lines, prints, text: GROW }, others: [], lines: [] })) as unknown as { result: { ok: boolean; verdict: { overlap: boolean; grown: number }; overlaps: number[][] } };
    assert.ok(j.result.ok && j.result.verdict.grown === 1 && j.result.verdict.overlap, `${d}: ${JSON.stringify(j)}`);
    assert.ok(j.result.overlaps.flat().every(Number.isFinite), d);
    assert.equal(paragraphJudgementOk(j.result), true, d);
  }
});
