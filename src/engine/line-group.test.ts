import { test } from "node:test";
import assert from "node:assert/strict";
import { groupLines, wordGapOf, type Line } from "./line-group.ts";
import { lineDoc, readPage, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 300 }, 32, 126);
const lines = async (content: string): Promise<Line[]> => groupLines((await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!);
const texts = (ls: Line[]) => ls.map((l) => l.text);
const T = "BT /F1 10 Tf";

test("기준선 0.5pt 안은 같은 줄, 넘으면 다른 줄", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td (A) Tj 6 0.5 Td (B) Tj ET`)), ["AB"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td (A) Tj 6 0.6 Td (B) Tj ET`)), ["A", "B"]);
});

test("틈 1.5em 까지는 같은 줄(가상의 공백), 넘으면 끊는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -1500 (B)] TJ ET`)), ["A B"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -1501 (B)] TJ ET`)), ["A", "B"]);
});

test("가상의 공백은 0.2em 부터, 공백 글자 옆에는 두지 않는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -199 (B)] TJ ET`)), ["AB"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) -200 (B)] TJ ET`)), ["A B"]);
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A ) -400 (B)] TJ ET`)), ["A B"]);
});

test("0.5em 넘게 뒤로 가면 끊는다", async () => {
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) 1100 (B)] TJ ET`)), ["AB"]); // 6 - 11 = -5pt = -0.5em
  assert.deepEqual(texts(await lines(`${T} 100 700 Td [(A) 1101 (B)] TJ ET`)), ["A", "B"]);
});

test("줄 번호는 찍힌 차례다(아래 줄을 먼저 찍었으면 아래 줄이 0)", async () => {
  const ls = await lines(`${T} 100 100 Td (A) Tj 0 600 Td (B) Tj 0 -300 Td (C) Tj ET`);
  assert.deepEqual(ls.map((l) => [l.n, l.text]), [[0, "A"], [1, "B"], [2, "C"]]);
});

test("단위: 글자와 틈이 글의 글자와 하나씩 대응한다", async () => {
  const [l] = await lines(`${T} 100 700 Td [(AB) -500 (C)] TJ ET`);
  assert.deepEqual(l!.units.map((u) => u.kind), ["glyph", "glyph", "gap", "glyph"]);
  assert.equal(l!.text.length, l!.units.length);
  const gap = l!.units[2] as { width: number; before: number };
  assert.equal(Math.round(gap.width * 1000) / 1000, 5);
  assert.equal(gap.before, 2);
  assert.deepEqual([l!.first, l!.last], [0, 2]);
});

test("상자: 기준선 아래 0.22em·위 0.88em, 가로는 첫 원점부터 끝 전진까지", async () => {
  const [l] = await lines(`${T} 100 700 Td (AB) Tj ET`);
  assert.deepEqual(l!.box.map((v) => Math.round(v * 100) / 100), [100, 697.8, 112, 708.8]);
});

test("지문은 앞의 무관한 내용에 기대지 않고 원점이 바뀌면 달라진다", async () => {
  const [a] = await lines(`${T} 100 700 Td (AB) Tj ET`);
  const [b] = await lines(`0 0 5 5 re f q Q ${T} 100 700 Td (AB) Tj ET`);
  const [c] = await lines(`${T} 100.5 700 Td (AB) Tj ET`);
  assert.equal(a!.print, b!.print);
  assert.notEqual(a!.print, c!.print);
});

test("고칠 수 없는 까닭", async () => {
  const block = async (content: string) => (await lines(content)).map((l) => l.block);
  assert.deepEqual(await block(`${T} 100 700 Td (A) Tj ET`), [null]);
  assert.deepEqual(await block(`${T} 3 Tr 100 700 Td (A) Tj ET`), ["invisible"]);
  assert.deepEqual(await block(`${T} 0 1 -1 0 100 700 Tm (AB) Tj ET`), ["rotated"]);
  assert.deepEqual(await block(`${T} 1 0 0.3 1 100 700 Tm (AB) Tj ET`), ["rotated"]);
  assert.deepEqual(await block(`${T} 100 700 Td /Span << /Alt (x) >> BDC (A) Tj EMC ET`), ["marked-alt"]);
  assert.deepEqual(await block(`BT 100 700 Td (A) Tj /F1 10 Tf (B) Tj ET`), ["untrusted"]);
});

test("대응표 없는 글자·폭 표 없는 폰트·세로쓰기", async () => {
  const of = async (content: string, fonts: Parameters<typeof lineDoc>[1]) => groupLines((await readPage(await lineDoc([content], fonts)))!).map((l) => l.block);
  const show = "BT /F1 10 Tf 100 700 Td <00010002> Tj ET";
  assert.deepEqual(await of(show, (c) => ({ F1: type0Font(c, { toUnicode: toUnicodeCMap({ 1: "가" }, 2) }) })), ["no-unicode"]);
  assert.deepEqual(await of(show, (c) => ({ F1: type0Font(c, { encoding: "Identity-V", toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) })), ["vertical"]);
  assert.deepEqual(await of("BT /F1 10 Tf 100 700 Td (A) Tj ET", (c) => ({ F1: simpleFont(c, { base: "Helvetica", widths: null }) })), ["no-widths"]);
});

test("대응표가 제어 문자(U+0000 등)를 주는 글자는 대응표 없는 글자와 같다 — 입력 칸이 그 글을 되돌려 보낼 수 없다(과제 15 표본)", async () => {
  const of = async (map: Record<number, string>) => {
    const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { toUnicode: toUnicodeCMap(map, 2) }) }));
    return groupLines((await readPage(doc))!).map((l) => l.block);
  };
  assert.deepEqual(await of({ 1: "가", 2: "\u0000" }), ["no-unicode"]);
  assert.deepEqual(await of({ 1: "가", 2: "\u0007" }), ["no-unicode"]);
  assert.deepEqual(await of({ 1: "가", 2: "‎" }), ["no-unicode"]);
  assert.deepEqual(await of({ 1: "가", 2: "나" }), [null]);
});

test("낱말 틈의 중앙값: 가상의 공백과 공백 글자의 전진", async () => {
  const doc = await lineDoc([`${T} 100 700 Td [(A) -400 (B) -600 (C)] TJ 0 -20 Td (AB) Tj ET`], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  const read = (await readPage(doc))!;
  const [l0, l1] = groupLines(read);
  assert.equal(Math.round(wordGapOf(read, l0!)! * 1000) / 1000, 5); // 4pt 와 6pt 의 중앙값
  assert.equal(wordGapOf(read, l1!), null);
});
