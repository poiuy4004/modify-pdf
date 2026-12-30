import { test } from "node:test";
import assert from "node:assert/strict";
import { overflows, verifyOrigins } from "./line-verify.ts";
import type { LinePlan, Replacement } from "./line-plan.ts";
import type { LineFont } from "./line-font.ts";
import type { PageModel } from "./line-apply.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { lineDoc, modelOf, simpleFont } from "./test-support/line-docs.ts";

// 줄 0 = "ABC"(100, 700), 줄 1 = "DE"(210, 700 — 같은 기준선, 95pt 틈 뒤), 줄 2 = "FG"(100, 680). 폭 500 → 5pt
const make = async () => modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td [(ABC) -9500 (DE)] TJ 0 -20 Td (FG) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) })));
const keep = (line: number, replaced: [number, Replacement][] = []): LinePlan => ({ line, patches: [], tags: [], erased: 0, moved: null, delta: 0, replaced: new Map(replaced) });
const moving = (line: number, moved: [number, number], delta: number): LinePlan => ({ line, patches: [], tags: ["shifted"], erased: 0, moved, delta, replaced: new Map() });
/** 글자 k 를 text 로 바꾼다는 약속: 폰트·코드·폭은 그 글자의 것(font 를 주면 그 폰트) */
const rep = (m: PageModel, k: number, text: string, font: LineFont = m.read.glyphs[k]!.font): [number, Replacement] => {
  const g = m.read.glyphs[k]!;
  return [k, { text, font, unit: g.unit, width: g.font.width(g.unit)! }];
};
/** 신원(id)만 다른 같은 폰트 — 다른 사전으로 바꾼 글자의 약속 */
const otherId = (font: LineFont, id: string): LineFont => new Proxy(font, { get: (t, key) => (key === "id" ? id : Reflect.get(t, key)) });
const withGlyphs = (read: PageRead, glyphs: Glyph[]): PageRead => ({ ...read, glyphs });

test("줄 구성(전제)", async () => {
  const m = await make();
  assert.deepEqual(m.lines.map((l) => [l.text, l.first, l.last]), [["ABC", 0, 2], ["DE", 3, 4], ["FG", 5, 6]]);
});

test("같으면 null", async () => {
  const m = await make();
  assert.equal(verifyOrigins(m, m.read, [keep(0)]), null);
});

test("글자 수가 다르면 count", async () => {
  const m = await make();
  const after = withGlyphs(m.read, m.read.glyphs.slice(0, 6));
  assert.deepEqual(verifyOrigins(m, after, [keep(0)]), { k: 6, line: 0, why: "count" });
});

test("글이 다르면 text — 바꾼 글자는 약속한 새 글과 견준다", async () => {
  const m = await make();
  const after = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 1 ? { ...g, text: "X" } : g)));
  assert.deepEqual(verifyOrigins(m, after, [keep(0)]), { k: 1, line: 0, why: "text" });
  assert.equal(verifyOrigins(m, after, [keep(0, [rep(m, 1, "X")])]), null);
  assert.deepEqual(verifyOrigins(m, after, [keep(0, [rep(m, 1, "Y")])]), { k: 1, line: 0, why: "text" });
});

test("원점이 1e-3pt 넘게 움직이면 origin — 줄 밖 글자는 그 앞에서 가장 가까운 계획의 줄", async () => {
  const m = await make();
  const after = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 5 ? { ...g, x: g.x + 0.0011 } : g)));
  assert.deepEqual(verifyOrigins(m, after, [keep(0), keep(1)]), { k: 5, line: 1, why: "origin" });
  const near = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 5 ? { ...g, x: g.x + 0.0009 } : g)));
  assert.equal(verifyOrigins(m, near, [keep(0)]), null);
});

test("상태가 다르면 state(크기·색·모드·장평·올림·자간·낱말 간격·잘라내기·폰트)", async () => {
  const m = await make();
  for (const field of ["size", "fill", "mode", "hScale", "rise", "tc", "tw", "clip", "font"] as const) {
    const after = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 4 ? { ...g, state: { ...g.state, [field]: field === "fill" || field === "font" ? "x" : 99 } } : g)));
    assert.deepEqual(verifyOrigins(m, after, [keep(0)]), { k: 4, line: 0, why: "state" }, field);
  }
});

test("어긋난 글자 앞에 계획이 없으면 line 은 null", async () => {
  const m = await make();
  const after = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 0 ? { ...g, x: g.x + 1 } : g)));
  assert.deepEqual(verifyOrigins(m, after, [keep(2)]), { k: 0, line: null, why: "origin" });
});

test("다른 사전으로 바꾼 글자는 폰트만 다를 수 있다", async () => {
  const m = await make();
  const after = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 1 ? { ...g, text: "Z", state: { ...g.state, font: "99 0 R" } } : g)));
  assert.equal(verifyOrigins(m, after, [keep(0, [rep(m, 1, "Z", otherId(m.read.glyphs[1]!.font, "99 0 R"))])]), null);
  const sized = withGlyphs(m.read, after.glyphs.map((g) => (g.k === 1 ? { ...g, state: { ...g.state, size: 11 } } : g)));
  assert.deepEqual(verifyOrigins(m, sized, [keep(0, [rep(m, 1, "Z", otherId(m.read.glyphs[1]!.font, "99 0 R"))])]), { k: 1, line: 0, why: "state" });
});

test("다시 놓기 범위는 보지 않고, 뒤 글자의 새 색인은 끝난 계획들의 delta 만큼 옮긴다", async () => {
  const m = await make();
  // 줄 0 의 B·C 를 다시 놓았고(글자 하나 더 — delta 1) 그 범위의 원점은 달라도 된다
  const extra = { ...m.read.glyphs[2]!, x: 999 };
  const glyphs = [m.read.glyphs[0]!, { ...m.read.glyphs[1]!, x: 500 }, extra, { ...extra }, ...m.read.glyphs.slice(3)];
  assert.equal(verifyOrigins(m, withGlyphs(m.read, glyphs), [moving(0, [1, 2], 1)]), null);
  // 다시 놓기 앞 글자(A)는 본다
  const a = [{ ...glyphs[0]!, x: 1 }, ...glyphs.slice(1)];
  assert.deepEqual(verifyOrigins(m, withGlyphs(m.read, a), [moving(0, [1, 2], 1)]), { k: 0, line: 0, why: "origin" });
});

test("overflows: 다시 놓기가 없으면 false", async () => {
  const m = await make();
  assert.equal(overflows(m, m.read, keep(0)), false);
});

test("overflows: 같은 기준선의 다음 줄 첫 글자(원본 자리)를 넘으면 true", async () => {
  const m = await make();
  // 줄 0 의 끝 글자 C(전진 5pt)를 D 의 원점(210) 너머로 끝나게 옮긴 결과
  const past = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 2 ? { ...g, x: 206 } : g)));
  assert.equal(overflows(m, past, moving(0, [1, 2], 0)), true);
  const short = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 2 ? { ...g, x: 204 } : g)));
  assert.equal(overflows(m, short, moving(0, [1, 2], 0)), false);
});

test("overflows: 쪽 상자의 오른쪽을 넘으면 true", async () => {
  const m = await make();
  const past = withGlyphs(m.read, m.read.glyphs.map((g) => (g.k === 6 ? { ...g, x: 610 } : g)));
  assert.equal(overflows(m, past, moving(2, [6, 6], 0)), true);
});

test("뒤가 더 길면(글자가 하나 더 찍힘) count — 원본 글자 수 자리", async () => {
  const m = await make();
  const after = withGlyphs(m.read, [...m.read.glyphs, { ...m.read.glyphs[6]!, x: 300 }]);
  assert.deepEqual(verifyOrigins(m, after, [keep(0)]), { k: 7, line: 0, why: "count" });
});
