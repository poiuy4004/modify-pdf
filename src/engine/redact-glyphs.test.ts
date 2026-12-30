// 가리기 글자 판정 상자와 영역별 고르기(5단계 B1 과제 2 — 계획 D5·D6′·개정 1 I8·M10).
// 쪽은 612×792, 상자 원점 0 이라 사용자 공간 = 쪽 공간. 기본 글꼴 F1 은 폭 500(= 10pt 크기에서 5pt), /FontBBox 없음.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { PdfLiteral } from "./test-support/synthetic-pdf.ts";
import { formDoc, formXObject, lineDoc, readPage, simpleFont, type0Font } from "./test-support/line-docs.ts";
import type { PageRead } from "./line-glyphs.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { glyphHits, judgeOf, pickGlyphs } from "./redact-glyphs.ts";

/** 단순 글꼴에 /FontBBox 를 넣어 돌려준다 */
function boxedFont(ctx: PDFContext, bbox: readonly number[]): PDFRef {
  const ref = simpleFont(ctx);
  ctx.lookup(ctx.lookup(ref, PDFDict).get(PDFName.of("FontDescriptor")), PDFDict).set(PDFName.of("FontBBox"), ctx.obj([...bbox]));
  return ref;
}

async function page(content: string): Promise<PageRead> {
  const doc = await lineDoc([content], (ctx) => ({
    F1: simpleFont(ctx),
    F2: boxedFont(ctx, [0, -200, 500, 1000]), // 위로 1em
    F3: boxedFont(ctx, [0, -200, 500, 500]),  // 위로 0.5em — 4단계 상자(0.88em)보다 낮다
    F4: type0Font(ctx, { encoding: "Identity-V" }),
    F5: simpleFont(ctx, { first: 65, last: 66, widths: [500, 500], missingWidth: null }), // C 는 폭 없음
  }));
  return (await readPage(doc))!;
}

const one = (read: PageRead, rect: Box) => pickGlyphs(read, [{ id: 1, rect }]).byArea.get(1)!;

test("(1) B 의 판정 상자만 걸치는 영역 → B 하나만 뺀다", async () => {
  const r = await page("BT /F1 10 Tf 100 700 Td (ABC) Tj ET");
  const pick = one(r, [106, 701, 109, 703]);
  assert.deepEqual(pick, { remove: [1], blocked: null, count: 1 });
  assert.equal(pickGlyphs(r, [{ id: 1, rect: [106, 701, 109, 703] }]).pageBlocked, null);
});

test("(2) 글자 위 0.9em 영역: bbox 가 높은 글꼴·bbox 가 없는 글꼴(대체 1.0em)은 걸리고, bbox 가 낮으면 4단계 상자(0.88em)도 닿지 않는다", async () => {
  const band: Box = [106, 709, 109, 709.5]; // 기준선 700 위 0.9em~0.95em
  assert.deepEqual(one(await page("BT /F2 10 Tf 100 700 Td (ABC) Tj ET"), band).remove, [1]);
  assert.deepEqual(one(await page("BT /F1 10 Tf 100 700 Td (ABC) Tj ET"), band).remove, [1]);
  assert.deepEqual(one(await page("BT /F3 10 Tf 100 700 Td (ABC) Tj ET"), band).remove, []);
  // 4단계 상자는 bbox 가 낮아도 늘 든다(0.8em 은 걸린다)
  assert.deepEqual(one(await page("BT /F3 10 Tf 100 700 Td (ABC) Tj ET"), [106, 707.9, 109, 708.1]).remove, [1]);
});

/**
 * 4단계 읽기는 크기 0(·음수)·Tz 0 인 글자를 bad(after-unknown — line-glyph-ops.ts BAD_SIZE·BAD_TZ)로 낸다. 개정 1 D6′ 에 따라 그런 쪽은
 * 쪽 전체가 "glyph-width" 로 막힌다. 영역별 규칙(크기 0 → "glyph-zero-size")은 bad 가 아닌 크기 0 글자가 생기더라도 지우지 않게 하는
 * 이중 안전장치라, bad 표시만 지운 사본으로 시험한다
 */
const trusted = (r: PageRead): PageRead => ({ ...r, glyphs: r.glyphs.map((g) => ({ ...g, bad: null })) });

test("(3) Tz 0 글자(넓이 0 상자)는 선분으로 판정한다 — 그 쪽은 bad 라 쪽 전체가 막힌다", async () => {
  const r = await page("BT /F1 10 Tf 0 Tz 100 700 Td (A) Tj ET");
  const g = r.glyphs[0]!;
  const j = judgeOf(g, new GlyphFrames(r).inkFrame(g));
  assert.equal(j.box, null);
  assert.equal(glyphHits(j, [99, 699, 101, 701]), true);  // 원점을 덮음
  assert.equal(glyphHits(j, [99, 705, 101, 706]), true);  // 원점 위 0.5em — 넓이 0 상자의 선분 위
  assert.equal(glyphHits(j, [100.5, 699, 101, 701]), false);
  assert.equal(g.bad, "after-unknown");
  assert.equal(pickGlyphs(r, [{ id: 1, rect: [120, 699, 130, 701] }]).pageBlocked, "glyph-width");
  assert.deepEqual(one(trusted(r), [99, 699, 101, 701]), { remove: [0], blocked: null, count: 1 });
  assert.deepEqual(one(trusted(r), [120, 699, 130, 701]), { remove: [], blocked: null, count: 0 });
});

test("(4) 보이지 않는 글자(3 Tr)도 뺀다", async () => {
  const r = await page("BT /F1 10 Tf 3 Tr 100 700 Td (AB) Tj ET");
  assert.deepEqual(one(r, [101, 701, 103, 703]), { remove: [0], blocked: null, count: 1 });
});

test("(5) 영역에 걸친 막는 글자: 크기 0·잘라내기 모드·세로 글꼴 — 폼 안 글자는 쪽 고르기가 막지 않는다", async () => {
  const zero = await page("BT /F1 0 Tf 100 700 Td (A) Tj ET /F1 10 Tf BT 300 700 Td (B) Tj ET");
  assert.equal(pickGlyphs(zero, [{ id: 1, rect: [301, 701, 303, 703] }]).pageBlocked, "glyph-width"); // 읽기가 bad 로 낸다(D6′)
  assert.deepEqual(one(trusted(zero), [99, 699, 101, 701]), { remove: [], blocked: "glyph-zero-size", count: 0 });
  assert.deepEqual(one(trusted(zero), [301, 701, 303, 703]), { remove: [1], blocked: null, count: 1 }); // 걸치지 않은 영역은 그대로

  const clip = await page("BT /F1 10 Tf 5 Tr 100 700 Td (A) Tj ET");
  assert.equal(one(clip, [101, 701, 103, 703]).blocked, "glyph-clip-mode");
  assert.equal(one(clip, [200, 701, 203, 703]).blocked, null);

  // 세로 글꼴: /W2 를 읽지 않아 그리는 자리(위치 벡터)에 상한이 없다 — 쪽 전체를 막는다(검토 수정 1).
  // 원점을 비껴가고 글리프 왼쪽 아래(기본 DW2 면 x−w0/2 … , y−1em …)만 덮는 영역도 막혀야 한다
  const vertical = await page("BT /F4 10 Tf 100 700 Td <0041> Tj ET");
  assert.equal(vertical.glyphs[0]!.bad, null);
  const v = pickGlyphs(vertical, [{ id: 1, rect: [95, 692, 99, 697] }, { id: 2, rect: [10, 10, 20, 20] }]);
  assert.equal(v.pageBlocked, "glyph-vertical");
  assert.deepEqual(v.byArea.get(1), { remove: [], blocked: "glyph-vertical", count: 0 });
  assert.deepEqual(v.byArea.get(2), { remove: [], blocked: "glyph-vertical", count: 0 });

  const doc = await formDoc("BT /F1 10 Tf 100 700 Td (A) Tj ET q 1 0 0 1 300 300 cm /X1 Do Q", { X1: formXObject("BT /F1 10 Tf 5 5 Td (B) Tj ET") });
  const form = (await readPage(doc))!;
  // 5단계 B2 과제 10(D34 스위치 지움): 옛 glyph-in-form 막음 대신 — 쪽 고르기는 폼 안 글자를 고르지도 막지도 않는다(폼 호출 판정 몫,
  // 그 글자를 실제로 빼는 것은 redact-form-plan.test.ts 가 본다). 쪽 글자 고르기는 그대로
  const insideForm = one(form, [306, 306, 308, 308]);
  assert.deepEqual(insideForm, { remove: [], blocked: null, count: 0 });
  assert.ok(!insideForm.remove.some((k) => form.glyphs[k]!.inForm || form.glyphs[k]!.show < 0));
  assert.deepEqual(one(form, [101, 701, 103, 703]), { remove: [0], blocked: null, count: 1 });
  assert.deepEqual(one(form, [0, 0, 1000, 1000]).remove, [0]); // 쪽 전체를 덮어도 폼 안 글자 B 는 쪽 고르기에 들지 않는다
});

/** Type 3 글꼴(코드 65 = 글리프 A, 폭 500/1000em). bbox 가 null 이면 /FontBBox 를 적지 않는다 */
function type3Font(ctx: PDFContext, bbox: readonly number[] | null): PDFRef {
  const glyph = ctx.register(ctx.stream("500 0 d0 0 0 500 700 re f"));
  const d: Record<string, PdfLiteral> = {
    Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { A: glyph },
    Encoding: { Type: "Encoding", Differences: [65, "A"] }, FirstChar: 65, LastChar: 65, Widths: [500],
  };
  if (bbox !== null) d.FontBBox = [...bbox];
  return ctx.register(ctx.obj(d));
}

test("Type 3: 쓸 만한 /FontBBox 가 없으면(없음·넓이 0) 쪽 전체를 막고, 있으면 그 상자로 판정한다(검토 수정 3)", async () => {
  const doc = async (bbox: readonly number[] | null) => (await readPage(await lineDoc(["BT /T3 10 Tf 100 700 Td (A) Tj ET"], (ctx) => ({ T3: type3Font(ctx, bbox) }))))!;
  for (const bad of [null, [0, 0, 0, 0]]) {
    const r = await doc(bad);
    assert.equal(r.glyphs[0]!.bad, null);
    assert.equal(r.glyphs[0]!.font.bbox, undefined);
    const res = pickGlyphs(r, [{ id: 1, rect: [10, 10, 20, 20] }]);
    assert.equal(res.pageBlocked, "glyph-width", `bbox ${JSON.stringify(bad)}`);
    assert.deepEqual(res.byArea.get(1), { remove: [], blocked: "glyph-width", count: 0 });
  }
  const ok = await doc([0, 0, 500, 1500]); // readFont 을 지나 bbox 가 채워진다(천분율 — 행렬 0.001)
  assert.deepEqual(ok.glyphs[0]!.font.bbox, [0, 0, 500, 1500]);
  const res = pickGlyphs(ok, [{ id: 1, rect: [101, 713, 103, 714] }]); // 위 1.3em — 글꼴 상자(1.5em)로만 걸린다
  assert.equal(res.pageBlocked, null);
  assert.deepEqual(res.byArea.get(1), { remove: [0], blocked: null, count: 1 });
});

test("(5′) 폭 없는 글자(bad)가 쪽에 하나라도 있으면 쪽 전체를 막는다(개정 1 D6′)", async () => {
  const r = await page("BT /F5 10 Tf 100 700 Td (C) Tj ET BT /F1 10 Tf 300 700 Td (A) Tj ET");
  assert.equal(r.glyphs[0]!.bad, "width-unknown");
  const res = pickGlyphs(r, [{ id: 1, rect: [301, 701, 303, 703] }, { id: 2, rect: [10, 10, 20, 20] }]);
  assert.equal(res.pageBlocked, "glyph-width");
  assert.deepEqual(res.byArea.get(1), { remove: [], blocked: "glyph-width", count: 0 });
  assert.deepEqual(res.byArea.get(2), { remove: [], blocked: "glyph-width", count: 0 });
});

test("(6) 모르는 글꼴의 찍기(skipped)가 있으면 영역 위치와 상관없이 쪽 전체를 막는다", async () => {
  const r = await page("BT /F9 10 Tf 100 700 Td (A) Tj ET BT /F1 10 Tf 300 700 Td (B) Tj ET");
  assert.ok(r.skipped > 0);
  const res = pickGlyphs(r, [{ id: 7, rect: [10, 10, 20, 20] }]);
  assert.equal(res.pageBlocked, "glyph-unknown");
  assert.deepEqual(res.byArea.get(7), { remove: [], blocked: "glyph-unknown", count: 0 });
});

test("(7) 걸친 글자가 없으면 count 0·blocked null, 여러 영역에 걸친 글자는 영역마다 센다", async () => {
  const r = await page("BT /F1 10 Tf 100 700 Td (ABC) Tj ET");
  const res = pickGlyphs(r, [{ id: 1, rect: [10, 10, 20, 20] }, { id: 2, rect: [101, 701, 107, 703] }, { id: 3, rect: [106, 701, 112, 703] }]);
  assert.equal(res.pageBlocked, null);
  assert.deepEqual(res.byArea.get(1), { remove: [], blocked: null, count: 0 });
  assert.deepEqual(res.byArea.get(2), { remove: [0, 1], blocked: null, count: 2 });
  assert.deepEqual(res.byArea.get(3), { remove: [1, 2], blocked: null, count: 2 });
});

test("판정 상자: 숫자가 아닌 값이 섞이면 모든 곳(어느 영역에나 걸림)", async () => {
  const r = await page("BT /F1 10 Tf 100 700 Td (A) Tj ET");
  const g = r.glyphs[0]!;
  const f = new GlyphFrames(r).inkFrame(g)!;
  const j = judgeOf(g, { ...f, frame: [Number.NaN, 0, 0, 1] });
  assert.deepEqual(j.box, [-Infinity, -Infinity, Infinity, Infinity]);
  assert.equal(glyphHits(j, [500, 10, 501, 11]), true);
});

test("판정 상자: 잉크 상자가 다른 두 상자 밖으로 나가면 합집합에 든다", async () => {
  const r = await page("BT /F1 10 Tf 100 700 Td (A) Tj ET");
  const g0 = r.glyphs[0]!;
  // 윤곽을 아는 글꼴처럼: 원점 기준 [−300, −500, 500, 2000](천분율) — 크기 10 이면 x 97~105, y 695~720
  const g = { ...g0, font: { ...g0.font, ink: () => [-300, -500, 500, 2000] as const } };
  const j = judgeOf(g, new GlyphFrames(r).inkFrame(g0));
  assert.deepEqual(j.box, [97, 695, 105, 720]);
});

test("판정 상자: 음수 Tz 는 진행 방향이 뒤집힌 상자", async () => {
  const r = await page("BT /F1 10 Tf -100 Tz 100 700 Td (A) Tj ET");
  const g = r.glyphs[0]!;
  assert.equal(g.bad, null);
  const j = judgeOf(g, new GlyphFrames(r).inkFrame(g));
  assert.deepEqual(j.box, [95, 697.5, 100, 710]);
  assert.deepEqual(one(r, [96, 701, 97, 702]), { remove: [0], blocked: null, count: 1 });
  assert.deepEqual(one(r, [101, 701, 102, 702]).remove, []);
});

test("판정 상자: 돌린 글자는 사용자 공간 경계 상자", async () => {
  // 90도 돌린 글자: 전진이 +y. 4단계 상자 세로 [−0.22em, 0.88em] 은 −x 쪽으로 8.8pt
  const r = await page("BT /F1 10 Tf 0 1 -1 0 100 700 Tm (A) Tj ET");
  const g = r.glyphs[0]!;
  const j = judgeOf(g, new GlyphFrames(r).inkFrame(g));
  const b = j.box!;
  assert.ok(Math.abs(b[0] - 90) < 1e-9 && Math.abs(b[2] - 102.5) < 1e-9, `x ${b[0]}~${b[2]}`);
  assert.ok(Math.abs(b[1] - 700) < 1e-9 && Math.abs(b[3] - 705) < 1e-9, `y ${b[1]}~${b[3]}`);
});
