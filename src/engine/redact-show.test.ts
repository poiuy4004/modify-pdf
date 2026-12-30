// 가리기 찍기 다시 쓰기(5단계 B1 과제 3 — 계획 D7·개정 1 I15).
// 패치를 적용한 쪽을 readGlyphs 로 다시 읽어 (a) 뺀 글자가 없고 남은 글자 코드가 차례대로 같으며 (b) 남은 글자 원점이 1e-6 안에서 같음을 본다.
// 기본 글꼴 F1 은 폭 500(크기 10 에서 5pt), F2 는 Identity-H 2바이트(/DW 1000), F3 은 A·B 폭 0, F4 는 32~255 폭 500, F5 는 C 의 폭이 없는 글꼴.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFontReader } from "./line-font.ts";
import { readGlyphs, type PageRead } from "./line-glyphs.ts";
import { resourceView, type ResourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { applyPatches, type Patch } from "./line-patch.ts";
import { formDoc, formXObject, lineDoc, nodeCMaps, simpleFont, textOf, type0Font, widthsOf } from "./test-support/line-docs.ts";
import { rewriteShows } from "./redact-show.ts";

interface Page { readonly bytes: Uint8Array; readonly res: ResourceView; readonly read: PageRead }

async function page(content: string | readonly string[]): Promise<Page> {
  const doc = await lineDoc([content], (ctx) => ({
    F1: simpleFont(ctx),
    F2: type0Font(ctx),
    F3: simpleFont(ctx, { widths: widthsOf({ A: 0, B: 0 }, 32, 126) }),
    F4: simpleFont(ctx, { last: 255, widths: widthsOf({}, 32, 255) }),
    F5: simpleFont(ctx, { first: 65, last: 66, widths: [500, 500], missingWidth: null }),
  }));
  const leaf = doc.getPage(0).node;
  const res = await resourceView(doc.context, leaf.Resources(), createFontReader(doc.context, nodeCMaps));
  const bytes = readPageContent(doc.context, leaf)!.bytes;
  return { bytes, res, read: readGlyphs(bytes, res)! };
}

/** 고친 글(패치마다)에 유한하지 않은 수·지수 표기가 없다(I15) */
function assertFiniteText(patches: readonly Patch[]): void {
  for (const p of patches) {
    const t = textOf(p.bytes);
    assert.doesNotMatch(t, /NaN|Infinity|\de[+-]?\d/i, t);
  }
}

/** 뺀 뒤 다시 읽어 코드·원점을 견준다. 패치와 고친 쪽 글을 돌려준다 */
function rewriteAndCheck(p: Page, remove: readonly number[], allowBad = false): { patches: readonly Patch[]; text: string; after: PageRead } {
  const out = rewriteShows(p.bytes, p.read, new Set(remove));
  assert.notEqual(out, "unrewritable");
  const patches = out as readonly Patch[];
  assertFiniteText(patches);
  const patched = applyPatches(p.bytes, patches);
  const after = readGlyphs(patched, p.res);
  assert.ok(after !== null, "고친 쪽을 다시 읽을 수 있다");
  const kept = p.read.glyphs.filter((g) => !remove.includes(g.k));
  assert.deepEqual(after.glyphs.map((g) => [g.unit.code, g.unit.bytes]), kept.map((g) => [g.unit.code, g.unit.bytes]), "남은 코드가 차례대로 같다");
  kept.forEach((g, i) => {
    const h = after.glyphs[i]!;
    if (!allowBad) assert.equal(h.bad, null);
    assert.ok(Math.abs(h.x - g.x) <= 1e-6 && Math.abs(h.y - g.y) <= 1e-6, `글자 ${i} 원점 (${h.x}, ${h.y}) ≠ (${g.x}, ${g.y})`);
  });
  return { patches, text: textOf(patched), after };
}

test("(1) (ABC) Tj 에서 B → [<41> n <43>] TJ, C 원점 불변", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td (ABC) Tj ET");
  const { patches, text } = rewriteAndCheck(p, [1]);
  assert.equal(patches.length, 1);
  assert.equal(patches[0]!.start, p.read.shows[0]!.start);
  assert.equal(patches[0]!.end, p.read.shows[0]!.end);
  assert.match(text, /\[<41> -500 <43>\] TJ/);
});

test("(2) [(AB) -120 (CD)] TJ 에서 B·C → 숫자 하나로 합침, D 원점 불변", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td [(AB) -120 (CD)] TJ ET");
  const { text } = rewriteAndCheck(p, [1, 2]);
  assert.match(text, /\[<41> -1120 <44>\] TJ/);
});

test("(2b) 뺀 글자와 이웃하지 않은 원래 숫자는 그 자리에 남는다", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td [(AB) 250 (CD)] TJ ET");
  const { text } = rewriteAndCheck(p, [3]);
  assert.match(text, /\[<4142> 250 <43> -500\] TJ/);
});

test("(3) Tc 1 Tw 3 에서 공백을 빼면 Tw 를 넣고, 다른 코드는 넣지 않는다", async () => {
  const p = await page("BT /F1 10 Tf 1 Tc 3 Tw 100 700 Td (A B) Tj ET");
  assert.match(rewriteAndCheck(p, [1]).text, /\[<41> -900 <42>\] TJ/); // (5 + 1 + 3)
  assert.match(rewriteAndCheck(p, [0]).text, /\[-600 <2042>\] TJ/); // (5 + 1)
});

test("(4) Tz 50·크기 12·기운 행렬에서 원점 불변(보정 숫자를 전체 정밀도로)", async () => {
  const p = await page("BT /F1 12 Tf 50 Tz 0.37 Tc 2 0.5 -0.5 2 100 700 Tm (ABCD) Tj ET");
  const { text } = rewriteAndCheck(p, [1]);
  assert.match(text, /\[<41> -530\.83\d+ <4344>\] TJ/); // −(6 + 0.37)·0.5·1000 / (12·0.5), 반올림 없이
  rewriteAndCheck(p, [0, 2]);
});

test("(4b) I15: Tz 0·크기 0 — 읽기가 이미 믿지 않아 막고, 믿는다 쳐도 보정 숫자를 내지 않거나(Σtx 0) 막는다", async () => {
  const tz0 = await page("BT /F1 10 Tf 0 Tz 1 Tc 100 700 Td (ABC) Tj ET");
  const size0 = await page("BT /F1 0 Tf 100 700 Td (ABC) Tj ET");
  const size0tc = await page("BT /F1 0 Tf 2 Tc 100 700 Td (ABC) Tj ET");
  for (const p of [tz0, size0, size0tc]) assert.equal(rewriteShows(p.bytes, p.read, new Set([1])), "unrewritable"); // 글자가 after-unknown
  // 방어 길: 믿을 수 없음 표시를 지운 읽기로 다시 쓰기 자체를 본다
  const trusted = (p: Page): Page => ({ ...p, read: { ...p.read, glyphs: p.read.glyphs.map((g) => ({ ...g, bad: null })) } });
  assert.match(rewriteAndCheck(trusted(tz0), [1], true).text, /\[<4143>\] TJ/); // Th 0 → 전진 0 → 숫자 없음
  assert.match(rewriteAndCheck(trusted(size0), [1], true).text, /\[<4143>\] TJ/);
  assert.equal(rewriteShows(size0tc.bytes, trusted(size0tc).read, new Set([1])), "unrewritable"); // 크기 0 인데 Σtx = 2 — 갚을 수 없다
});

test("(5) 2바이트 코드(Identity-H)의 한 글자 — <0020> 은 공백이 아니라 Tw 를 넣지 않는다", async () => {
  const p = await page("BT /F2 10 Tf 3 Tw 100 700 Td <004100200042> Tj ET");
  assert.match(rewriteAndCheck(p, [0]).text, /\[-1000 <00200042>\] TJ/);
  assert.match(rewriteAndCheck(p, [1]).text, /\[<0041> -1000 <0042>\] TJ/);
});

test("(6) ' 와 \" 는 줄 이동을 풀어 쓴다", async () => {
  const q = await page("BT /F1 10 Tf 12 TL 100 700 Td (X) Tj (AB) ' (Z) Tj ET");
  assert.match(rewriteAndCheck(q, [1]).text, /Tj T\* \[-500 <42>\] TJ \(Z\)/);
  const dq = await page("BT /F1 10 Tf 12 TL 100 700 Td (X) Tj 2 1 (AB) \" (Z) Tj ET");
  // 앞뒤 경계까지 — 원래 피연산자 `2 1` 이나 연산자 `"` 가 남지 않는다
  assert.match(rewriteAndCheck(dq, [1]).text, /\(X\) Tj 2 Tw 1 Tc T\* \[-600 <42>\] TJ \(Z\) Tj ET/);
  assert.match(rewriteAndCheck(dq, [1, 2]).text, /\(X\) Tj 2 Tw 1 Tc T\* \[-1200\] TJ \(Z\) Tj ET/);
});

test("(7) 모든 글자를 빼면 [n] TJ, 뒤 찍기의 원점 불변", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td (AB) Tj (Z) Tj ET");
  const { text } = rewriteAndCheck(p, [0, 1]);
  assert.match(text, /\[-1000\] TJ/);
  assert.doesNotMatch(text, /\(\)|<>/);
});

test("(7b) 전진이 0 인 글자를 다 빼면 연산자가 사라지고 낱말이 붙지 않는다", async () => {
  const p = await page("BT /F3 10 Tf 100 700 Td (AB)Tj(Z)Tj ET");
  const { text } = rewriteAndCheck(p, [0, 1]);
  assert.match(text, /Td \(Z\)Tj/);
});

test("(8) 이스케이프·8진이 있어도 남은 코드가 정확(hex 로 다시 씀)", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td (a\\)b) Tj (\\101\\102C) Tj ET");
  const { text } = rewriteAndCheck(p, [0, 5]);
  assert.match(text, /\[-500 <2962>\] TJ/);
  assert.match(text, /\[<4142> -500\] TJ/);
});

test("(9) 두 찍기에서 각각 한 글자 → 패치 둘, 겹치지 않음", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td (AB) Tj (CD) Tj ET");
  const { patches } = rewriteAndCheck(p, [0, 3]);
  assert.equal(patches.length, 2);
  const [a, b] = [...patches].sort((x, y) => x.start - y.start);
  assert.ok(a!.end <= b!.start);
});

test("(10) 여러 스트림에 걸친 찍기: 패치 자리는 이은 내용 기준", async () => {
  const p = await page(["BT /F1 10 Tf 100 700 Td (AB) Tj", "(CD)", "Tj ET"]);
  const { patches } = rewriteAndCheck(p, [2]);
  assert.equal(patches[0]!.start, p.read.shows[1]!.start);
  assert.equal(patches[0]!.end, p.read.shows[1]!.end);
});

test("(11) 방어: 폭 모름·폼 안·없는 글자는 unrewritable, 빈 집합은 패치 없음", async () => {
  const bad = await page("BT /F5 10 Tf 100 700 Td (ACB) Tj ET");
  assert.equal(rewriteShows(bad.bytes, bad.read, new Set([0])), "unrewritable"); // 같은 찍기에 폭 모르는 글자가 있다
  assert.equal(rewriteShows(bad.bytes, bad.read, new Set([99])), "unrewritable");
  assert.deepEqual(rewriteShows(bad.bytes, bad.read, new Set()), []);
  const doc = await formDoc("q /Fm0 Do Q", { Fm0: formXObject("BT /F1 10 Tf 0 0 Td (AB) Tj ET") });
  const leaf = doc.getPage(0).node;
  const res = await resourceView(doc.context, leaf.Resources(), createFontReader(doc.context, nodeCMaps));
  const bytes = readPageContent(doc.context, leaf)!.bytes;
  const read = readGlyphs(bytes, res)!;
  assert.equal(read.glyphs[0]!.inForm, true);
  assert.equal(rewriteShows(bytes, read, new Set([0])), "unrewritable");
});

test("(12) [(A) 100 (B) 200 (C)] TJ 에서 B → 양쪽 숫자와 B 전진이 하나로", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td [(A) 100 (B) 200 (C)] TJ ET");
  assert.match(rewriteAndCheck(p, [1]).text, /\[<41> -200 <43>\] TJ/); // 100 + 200 − 500
});

test("(13) 0x80 이상 바이트 코드도 hex 로 정확히", async () => {
  const p = await page("BT /F4 10 Tf 100 700 Td (\\200\\351\\377) Tj ET");
  assert.deepEqual(p.read.glyphs.map((g) => g.unit.code), [0x80, 0xe9, 0xff]);
  assert.match(rewriteAndCheck(p, [1]).text, /\[<80> -500 <FF>\] TJ/);
});

test("(14) 한 찍기에서 떨어진 두 묶음 빼기", async () => {
  const p = await page("BT /F1 10 Tf 100 700 Td [(ABCDEFG)] TJ ET");
  assert.match(rewriteAndCheck(p, [1, 2, 4, 5]).text, /\[<41> -1000 <44> -1000 <47>\] TJ/);
});

test("(15) 긴 찍기(남은 바이트 7만)도 다시 쓴다 — 펼침 인자 한도에 걸리지 않음", async () => {
  const long = "A".repeat(70000);
  const p = await page(`BT /F1 1 Tf 100 700 Td (B${long}) Tj ET`);
  const { text } = rewriteAndCheck(p, [0]);
  assert.ok(text.includes(`[-500 <${"41".repeat(70000)}>] TJ`));
});
