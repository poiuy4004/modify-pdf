// 걸린 곳 → 쪽 공간 영역(5단계 B3 과제 5 — 계획 D7, 스펙 9.1 ④ 의 단위 시험): 줄마다 판정 상자 합집합, 겹치거나 닿는 사각형 합치기, 쪽 상한.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { addForm } from "./test-support/redact-docs.ts";
import { assertCovered, pageGlyphsOf, pageJudges as judges, remnantDoc, remnantHitsOf } from "./test-support/remnant-docs.ts";

test("① kim7731 — 1쪽 1곳(사각형 1), 2쪽 하이픈 이음 1곳(줄마다 사각형 2)", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["call KIM-", "7731 now"]]);
  const p1 = remnantHitsOf(await pageGlyphsOf(doc, 0), ["KIM 7731"], "a:0", 200);
  const p2 = remnantHitsOf(await pageGlyphsOf(doc, 1), ["KIM 7731"], "a:1", 200);
  assert.deepEqual({ hits: p1.hits, rects: p1.rects.length, capped: p1.capped, page: p1.page }, { hits: 1, rects: 1, capped: 0, page: "a:0" });
  assert.deepEqual({ hits: p2.hits, rects: p2.rects.length, capped: p2.capped }, { hits: 1, rects: 2, capped: 0 });
});

test("② 각 사각형이 걸린 글자들의 판정 상자를 품는다(9.1 ④)", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["call KIM-", "7731 now"]]);
  const p1 = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 200);
  assertCovered(p1.rects, await judges(doc, 0, [0, 1, 2, 4, 5, 6, 7]), [0, 0, 612, 792]);
  // 2쪽: c a l l ␠ K₅ I₆ M₇ -₈ | 7₉ 7₁₀ 3₁₁ 1₁₂ ␠ n o w
  const p2 = remnantHitsOf(await pageGlyphsOf(doc, 1), ["kim7731"], "a:1", 200);
  assertCovered(p2.rects, await judges(doc, 1, [5, 6, 7, 9, 10, 11, 12]), [0, 0, 612, 792]);
  // 줄 사이를 잇지 않는다 — 두 사각형은 서로 겹치지 않는다
  const [a, b] = p2.rects as readonly Box[] as [Box, Box];
  assert.ok(a[3] < b[1] || b[3] < a[1], "두 줄 사각형이 세로로 떨어져 있어야 한다");
});

test("③ /Rotate 90 쪽에서도 판정 상자를 품는다(사각형은 상자 원점 기준, 회전과 무관)", async () => {
  const doc = await remnantDoc([["KIM 7731"]]);
  doc.getPage(0).node.set(PDFName.of("Rotate"), doc.context.obj(90));
  const pg = await pageGlyphsOf(doc, 0);
  const p = remnantHitsOf(pg, ["kim7731"], "a:0", 200);
  assert.equal(p.rects.length, 1);
  assertCovered(p.rects, await judges(doc, 0, [0, 1, 2, 4, 5, 6, 7]), pg.pageBox);
});

test("③′ 상자 원점이 0 이 아닌 쪽: 사각형은 쪽 공간(사용자 − 상자 원점)", async () => {
  const doc = await remnantDoc([["KIM 7731"]]);
  doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([50, 100, 662, 892]));
  const pg = await pageGlyphsOf(doc, 0);
  assert.deepEqual(pg.pageBox, [50, 100, 662, 892]);
  const p = remnantHitsOf(pg, ["kim7731"], "a:0", 200);
  assertCovered(p.rects, await judges(doc, 0, [0, 1, 2, 4, 5, 6, 7]), pg.pageBox);
  assert.ok(p.rects[0]![0] < 60, "x 는 상자 원점 50 을 뺀 값");
});

test("④ 폼 XObject 안의 글자도 찾고, 사각형은 그 글자 자리", async () => {
  const doc = await remnantDoc([["AB"]]);
  addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (KIM 7731) Tj ET", [0, 0, 612, 792]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("BT /F1 20 Tf 100 700 Td (AB) Tj ET /Fm0 Do")));
  const p = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 200);
  assert.equal(p.hits, 1);
  assert.equal(p.rects.length, 1);
  const [x0, y0, x1, y1] = p.rects[0]!;
  assert.ok(x0 <= 100 && x1 >= 180 && y0 <= 400 && y1 >= 415 && y1 < 700, `폼 글자 사각형 ${p.rects[0]}`); // 엔진 판정과의 견줌은 remnant-page-hits-form.test.ts
});

test("⑥ room = 1 이면 사각형 1·capped 1(걸린 수는 둘 다)", async () => {
  // 두 곳 사이에 글을 둔다 — 줄 사이를 잇는 접은 글에서 바로 닿으면 mergeSpans 가 한 곳으로 합친다
  const doc = await remnantDoc([["KIM 7731", "and KIM 7731"]]);
  const p = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 1);
  assert.deepEqual({ hits: p.hits, rects: p.rects.length, capped: p.capped }, { hits: 2, rects: 1, capped: 1 });
});

test("room = 0 이면 사각형 없이 모두 capped", async () => {
  const doc = await remnantDoc([["KIM 7731"]]);
  const p = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 0);
  assert.deepEqual({ hits: p.hits, rects: p.rects.length, capped: p.capped }, { hits: 1, rects: 0, capped: 1 });
});

test("I2 빽빽한 줄(간격 20pt)의 서로 다른 세 곳은 겹쳐도 합치지 않고 곳마다 사각형 하나", async () => {
  const doc = await remnantDoc([["x"]]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(
    "BT /F1 20 Tf 100 700 Td (KIM 7731 foo) Tj 0 -20 Td (bar KIM 7731) Tj 0 -20 Td (zz KIM 7731) Tj ET",
  )));
  const p = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 200);
  assert.deepEqual({ hits: p.hits, rects: p.rects.length }, { hits: 3, rects: 3 });
  // 걸리지 않은 글자(foo 의 f — 글자 9)의 판정 상자는 어느 사각형도 품지 않는다
  const [f] = await judges(doc, 0, [9]);
  assert.ok(!p.rects.some((r) => r[0] <= f![0] && r[2] >= f![2] && r[1] <= f![1] && r[3] >= f![3]), "걸리지 않은 글자까지 덮었다");
});

test("줄을 건너 바로 닿는 두 일치는 한 곳 — 사각형이 room 을 넘으면 그 곳 전체를 capped", async () => {
  const doc = await remnantDoc([["KIM 7731", "KIM 7731"]]);
  const p = remnantHitsOf(await pageGlyphsOf(doc, 0), ["kim7731"], "a:0", 1);
  assert.deepEqual({ hits: p.hits, rects: p.rects.length, capped: p.capped }, { hits: 1, rects: 0, capped: 1 });
});

test("걸린 곳이 없으면 빈 사각형·0", async () => {
  const p = remnantHitsOf(await pageGlyphsOf(await remnantDoc([["HELLO"]])), ["kim7731"], "a:0", 200);
  assert.deepEqual(p, { page: "a:0", rects: [], hits: 0, capped: 0, unplaced: 0 });
});
