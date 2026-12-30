// 줄 묶기(과제 5) — 요약 밖에서 조정자가 정한 것: 글자가 빠진 쪽, 폼 실행 경계, Type 3 의 em, CTM 과 합친 기울기,
// 줄 경계·지문의 안정성, 문턱 가까이의 틈.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { groupLines, type Line } from "./line-group.ts";
import { formDoc, formXObject as form, lineDoc, readLineFonts, readPage, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600.4, " ": 300 }, 32, 126);
const read = async (content: string) => (await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!;
const lines = async (content: string): Promise<Line[]> => groupLines(await read(content));
const texts = (ls: Line[]) => ls.map((l) => l.text);
const round = (v: number) => Math.round(v * 100) / 100;
const T = "BT /F1 10 Tf";

test("글자를 내지 못한 찍기가 있는 쪽은 모든 줄이 untrusted(앞선 까닭은 그대로)", async () => {
  const r = await read(`${T} 100 700 Td (A) Tj ET BT /F9 10 Tf 100 600 Td (B) Tj ET`);
  assert.equal(r.skipped, 1);
  assert.deepEqual(groupLines(r).map((l) => [l.text, l.block]), [["A", "untrusted"]]);
  const doc = await formDoc("BT /F9 10 Tf (B) Tj ET /X1 Do", { X1: form("BT /F1 10 Tf 100 700 Td (A) Tj ET") });
  assert.deepEqual(groupLines((await readPage(doc))!).map((l) => [l.text, l.block]), [["A", "form"]]);
});

test("폼 실행이 바뀌면 자리가 이어져도 다른 줄이다", async () => {
  // 같은 폼을 두 번(두 번째는 6pt 오른쪽 — 첫 실행의 A 끝과 틈 0), 그 뒤 쪽 글자가 바로 이어진다
  const doc = await formDoc("/X1 Do q 1 0 0 1 6 0 cm /X1 Do Q BT /F1 10 Tf 112 700 Td (B) Tj ET", { X1: form("BT /F1 10 Tf 100 700 Td (A) Tj ET") });
  const ls = groupLines((await readPage(doc))!);
  assert.deepEqual(ls.map((l) => [l.n, l.text, l.block]), [[0, "A", "form"], [1, "A", "form"], [2, "B", null]]);
});

test("같은 폼 실행 안의 글자는 쪽 글자처럼 묶인다", async () => {
  const doc = await formDoc("/X1 Do", { X1: form("BT /F1 10 Tf 100 700 Td [(A) -300 (B)] TJ 0 -20 Td (A) Tj ET") });
  assert.deepEqual(texts(groupLines((await readPage(doc))!)), ["A B", "A"]);
});

/** Type 3 폰트: 글리프 공간 1000 단위 설계(폭 600), FontMatrix 는 matrix */
const type3 = (c: PDFContext, matrix: number[]): PDFRef =>
  c.register(c.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: matrix, FontBBox: [0, 0, 1000, 1000], CharProcs: {},
    Encoding: { Type: "Encoding", Differences: [65, "A", "B"] }, FirstChar: 65, LastChar: 66, Widths: [600, 600],
  }));
const type3Lines = async (matrix: number[], content: string) => groupLines((await readPage(await lineDoc([content], (c) => ({ F1: type3(c, matrix) }))))!);

test("LineFont: Type 3 의 em 배율은 FontMatrix 세로 배율 × 1000(뒤집히면 음수), 폭 표가 통째로 없음", async () => {
  const f = await readLineFonts((c) => ({
    T1: type3(c, [0.01, 0, 0, 0.01, 0, 0]), T2: type3(c, [0.01, 0, 0, -0.01, 0, 0]), T3: type3(c, [0.001, 0.0005, 0, 0.001, 0, 0]),
    S1: simpleFont(c), S2: simpleFont(c, { widths: null }), C1: type0Font(c), C2: type0Font(c, { w: 7 }),
  }));
  assert.deepEqual(["T1", "T2", "T3", "S1", "S2", "C1", "C2"].map((k) => f[k]!.emScale), [10, -10, 1, 1, 1, 1, 1]);
  assert.deepEqual(["T1", "T2", "T3", "S1", "S2", "C1", "C2"].map((k) => f[k]!.widthless), [false, false, true, false, true, false, true]);
});

test("Type 3: 문턱·상자의 em 은 FontMatrix 세로 배율을 따른다", async () => {
  // Tf 1, FontMatrix 0.01 → 1em = 10pt, A 의 전진 6pt. TJ −14000 = 14pt = 1.4em → 같은 줄, 가상의 공백
  const [l, more] = await type3Lines([0.01, 0, 0, 0.01, 0, 0], "BT /F1 1 Tf 100 700 Td [(A) -14000 (B)] TJ ET");
  assert.equal(more, undefined);
  assert.equal(l!.text, "A B");
  assert.equal(l!.block, null);
  assert.deepEqual(l!.box.map(round), [100, 697.8, 126, 708.8]);
  // 1.6em 은 끊는다
  assert.deepEqual(texts(await type3Lines([0.01, 0, 0, 0.01, 0, 0], "BT /F1 1 Tf 100 700 Td [(A) -16000 (B)] TJ ET")), ["A", "B"]);
});

test("Type 3: 뒤집힌 FontMatrix 와 기운 FontMatrix 의 줄은 untrusted", async () => {
  assert.deepEqual((await type3Lines([0.01, 0, 0, -0.01, 0, 0], "BT /F1 1 Tf 100 700 Td (AB) Tj ET")).map((l) => l.block), ["untrusted"]);
  assert.deepEqual((await type3Lines([0.001, 0.0005, 0, 0.001, 0, 0], "BT /F1 10 Tf 100 700 Td (A) Tj ET")).map((l) => l.block), ["untrusted"]);
});

test("기울기는 글자 행렬과 CTM 을 합쳐 본다", async () => {
  // CTM 만 돌림 → rotated
  assert.deepEqual((await lines(`0 1 -1 0 400 100 cm ${T} 100 100 Td (AB) Tj ET`)).map((l) => l.block), ["rotated"]);
  // 둘 다 뒤집힘 → 바로 선 글
  const [up] = await lines("1 0 0 -1 0 792 cm BT /F1 10 Tf 1 0 0 -1 100 92 Tm (AB) Tj ET");
  assert.equal(up!.block, null);
  assert.deepEqual(up!.box.map(round), [100, 697.8, 112, 708.8]);
  // 글자 행렬만 뒤집힘(위아래가 거꾸로) → rotated
  assert.deepEqual((await lines(`${T} 1 0 0 -1 100 700 Tm (AB) Tj ET`)).map((l) => l.block), ["rotated"]);
  // CTM 의 기울임 → rotated. 1e-3 rad 안의 돌림은 바로 선 글
  assert.deepEqual((await lines(`1 0 0.2 1 0 0 cm ${T} 100 700 Td (AB) Tj ET`)).map((l) => l.block), ["rotated"]);
  assert.deepEqual((await lines(`1 0.0005 -0.0005 1 0 0 cm ${T} 100 700 Td (AB) Tj ET`)).map((l) => l.block), [null]);
});

test("돌린 줄의 상자는 원점들의 경계 상자에 크기만큼 여유", async () => {
  const [l] = await lines(`${T} 0 1 -1 0 100 700 Tm (AB) Tj ET`);
  // 원점 (100,700)·(100,706), 여유 10
  assert.deepEqual(l!.box.map(round), [90, 690, 110, 716]);
});

test("같은 쪽을 두 번 읽으면 같은 줄·번호·지문·상자", async () => {
  const content = `${T} 100 700 Td [(AB) -400 (C)] TJ 0 -20 Td (A) Tj 300 0 Td (B) Tj ET`;
  const pick = (ls: Line[]) => ls.map((l) => [l.n, l.first, l.last, l.text, l.print, l.box, l.block]);
  assert.deepEqual(pick(await lines(content)), pick(await lines(content)));
});

test("다른 줄의 글·앞에 끼운 줄·그림이 바뀌어도 이 줄의 지문은 같다(번호는 바뀔 수 있다)", async () => {
  const target = "BT /F1 10 Tf 100 500 Td (CAB) Tj ET";
  const base = await lines(`${T} 100 700 Td (AB) Tj ET ${target}`);
  const otherText = await lines(`${T} 100 700 Td (BA B) Tj ET ${target}`);
  const inserted = await lines(`${T} 50 50 Td (B) Tj ET 0 0 9 9 re f ${T} 100 700 Td (AB) Tj ET ${target}`);
  assert.equal(base[1]!.text, "CAB");
  assert.equal(otherText[1]!.print, base[1]!.print);
  assert.equal(inserted[2]!.print, base[1]!.print);
  assert.deepEqual([base[1]!.n, inserted[2]!.n], [1, 2]);
});

test("문턱과 같은 틈은 크기가 9.96 이어도 같은 쪽으로 떨어진다(부동소수 오차)", async () => {
  const at = (tj: string) => lines(`BT /F1 9.96 Tf 100 700 Td [${tj}] TJ ET`).then(texts);
  assert.deepEqual(await at("(A) -1500 (B)"), ["A B"]);  // 1.5em
  assert.deepEqual(await at("(A) -200 (B)"), ["A B"]);   // 0.2em
  assert.deepEqual(await at("(A) 1100 (B)"), ["AB"]);    // −0.5em
});

test("원점 유지 편집(폭 차 0.4/1000em 를 조정값으로 지움) 뒤 다시 읽어도 같은 줄 경계", async () => {
  // C 의 폭 600.4: A → C 로 바꾸고 뒤 조정값에서 0.4 를 덜어 B 의 원점을 그대로 둔다
  const pairs: [string, string][] = [
    ["(A) -1400 (B)", "(C) -1399.6 (B)"],   // 끊는 틈 가까이
    ["(A) 1050 (B)", "(C) 1050.4 (B)"],     // 뒤로 감 가까이
    ["(A) -250 (B)", "(C) -249.6 (B)"],     // 가상의 공백 문턱 위
    ["(A) -150 (B)", "(C) -149.6 (B)"],     // 가상의 공백 문턱 아래
  ];
  for (const [before, after] of pairs) {
    const a = await read(`${T} 100 700 Td [${before}] TJ ET`);
    const b = await read(`${T} 100 700 Td [${after}] TJ ET`);
    assert.deepEqual(b.glyphs.map((g) => [round(g.x), round(g.y)]), a.glyphs.map((g) => [round(g.x), round(g.y)]), before);
    const shape = (ls: Line[]) => ls.map((l) => [l.first, l.last, l.units.map((u) => u.kind)]);
    assert.deepEqual(shape(groupLines(b)), shape(groupLines(a)), before);
  }
});

test("쪽 /Rotate 를 주면 보이는 쪽에서 바로 선 방향을 바로 선 글로 본다(줄 경계·지문은 그대로)", async () => {
  // 270: 기본 사용자 공간의 −y 가 보이는 쪽의 왼→오른
  const r = await read(`${T} 0 -1 1 0 100 700 Tm (AB) Tj ET`);
  const [flat] = groupLines(r);
  const [turned] = groupLines(r, 270);
  assert.equal(flat!.block, "rotated");
  assert.equal(turned!.block, null);
  assert.equal(turned!.print, flat!.print);
  // 진행 방향(−y)으로 700 → 688, 위(+x)로 기준선 아래 2.2·위 8.8
  assert.deepEqual(turned!.box.map(round), [97.8, 688, 108.8, 700]);
  assert.equal(groupLines(r, 90)[0]!.block, "rotated");
  assert.equal(groupLines(await read(`${T} 0 1 -1 0 100 700 Tm (AB) Tj ET`), 90)[0]!.block, null);
  assert.equal(groupLines(await read(`${T} -1 0 0 -1 100 700 Tm (AB) Tj ET`), 180)[0]!.block, null);
});

// ---- 수정 1회차(검토 I1·I2·m1·m3, 조정자 판정 Tr 7·overprint) ----

const blocks = async (content: string) => (await lines(content)).map((l) => l.block);

test("음수 Tz(거울상) 줄은 진행 방향만으로 rotated 다", async () => {
  assert.deepEqual(await blocks(`${T} -100 Tz 100 700 Td (AB) Tj ET`), ["rotated"]);
});

test("끊기 ②: 진행 방향이 다른 이웃 글자는 기준선·틈 문턱 안이어도 다른 줄", async () => {
  const ls = await lines(`${T} 100 700 Td (A) Tj ET ${T} 0 1 -1 0 106 700 Tm (B) Tj ET`);
  assert.deepEqual(texts(ls), ["A", "B"]);
  assert.deepEqual(ls.map((l) => l.block), [null, "rotated"]);
});

test("Tr 7(잘라내기에만 더함)도 보이지 않는 글", async () => {
  assert.deepEqual(await blocks(`${T} 7 Tr 100 700 Td (A) Tj ET`), ["invisible"]);
});

test("NBSP·U+3000 옆에는 가상의 공백을 두지 않는다", async () => {
  const tu = toUnicodeCMap({ 65: "A", 66: "B", 160: " ", 161: "　" }, 1);
  const of = async (tj: string) => texts(groupLines((await readPage(await lineDoc([`${T} 100 700 Td [${tj}] TJ ET`], (c) => ({ F1: simpleFont(c, { widths: W, toUnicode: tu }) }))))!));
  assert.deepEqual(await of("(A\\240) -400 (B)"), ["A B"]);
  assert.deepEqual(await of("(A) -400 (\\240B)"), ["A B"]);
  assert.deepEqual(await of("(A\\241) -400 (B)"), ["A　B"]);
  assert.deepEqual(await of("(A) -400 (\\241B)"), ["A　B"]);
});

test("지문은 첫 글자 원점에만 기댄다(끝 글자의 자리가 달라도 같은 글이면 같다)", async () => {
  const [a] = await lines(`${T} 100 700 Td [(A) -100 (B)] TJ ET`);
  const [b] = await lines(`${T} 100 700 Td [(A) -150 (B)] TJ ET`);
  assert.deepEqual([a!.text, b!.text], ["AB", "AB"]);
  assert.equal(a!.print, b!.print);
});

test("틈 문턱의 em 은 앞 글자 g 의 것이다(뒤 글자가 커도)", async () => {
  // A(10pt) 끝 106, B(20pt) 원점 122 → 틈 16pt = 1.6em(g) → 끊는다(h 의 em 이면 0.8em 이라 붙었을 것)
  assert.deepEqual(texts(await lines(`${T} 100 700 Td (A) Tj 22 0 Td /F1 20 Tf (B) Tj ET`)), ["A", "B"]);
});

test("폭 표가 있는데 범위 밖 코드라 폭을 모르면 no-widths 가 아니라 untrusted", async () => {
  const doc = await lineDoc([`${T} 100 700 Td (AB) Tj ET`], (c) => ({ F1: simpleFont(c, { first: 65, last: 65, widths: [600], missingWidth: null }) }));
  assert.deepEqual(groupLines((await readPage(doc))!).map((l) => l.block), ["untrusted"]);
});

test("상자: em 은 줄에서 가장 큰 것, 가로 시작은 원점의 최소", async () => {
  const [mixed] = await lines(`${T} 100 700 Td (A) Tj /F1 20 Tf (B) Tj ET`);
  assert.deepEqual(mixed!.box.map(round), [100, 695.6, 118, 717.6]);
  const [backed] = await lines(`${T} 100 700 Td [(A) 1000 (B)] TJ ET`); // B 원점 96
  assert.deepEqual(backed!.box.map(round), [96, 697.8, 106, 708.8]);
});

test("상자의 가로 끝은 전진이 아니라 글리프 폭(Tc 로 띄운 빈 자리를 덮지 않는다)", async () => {
  // A 원점 100, 전진 6 + Tc 20 = 26 → B 원점 126, B 의 글리프 폭 6 → 끝 132(전진으로 재면 152)
  const [l] = await lines(`${T} 20 Tc 100 700 Td (AB) Tj ET`);
  assert.equal(l!.text, "AB");
  assert.deepEqual(l!.box.map(round), [100, 697.8, 132, 708.8]);
});

test("겹쳐 찍은 줄(0.3pt 어긋난 두 번 찍기)은 둘 다 overprint", async () => {
  const ls = await lines(`${T} 100 700 Td (AB) Tj ET ${T} 100.3 700 Td (AB) Tj ET ${T} 100 600 Td (AB) Tj ET`);
  assert.deepEqual(ls.map((l) => [l.text, l.block]), [["AB", "overprint"], ["AB", "overprint"], ["AB", null]]);
});

test("세 번 찍기도 모두 overprint, 앞선 까닭은 이긴다", async () => {
  const three = await lines(`${T} 100 700 Td (AB) Tj ET ${T} 100.3 700.2 Td (AB) Tj ET ${T} 100.6 700 Td (AB) Tj ET`);
  assert.deepEqual(three.map((l) => l.block), ["overprint", "overprint", "overprint"]);
  const hidden = await lines(`${T} 3 Tr 100 700 Td (AB) Tj ET ${T} 0 Tr 100.3 700 Td (AB) Tj ET`); // Tr 은 BT 를 넘어 이어진다
  assert.deepEqual(hidden.map((l) => l.block), ["invisible", "overprint"]);
});

test("1em 떨어진 같은 글(표의 반복 칸)·다른 글은 overprint 가 아니다", async () => {
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${T} 100 710 Td (AB) Tj ET ${T} 300 700 Td (AB) Tj ET`), [null, null, null]);
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${T} 100.3 700 Td (BA) Tj ET`), [null, null]);
});

test("같은 자리의 같은 글이라도 진행 방향이 다르면 overprint 가 아니다", async () => {
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${T} 0 1 -1 0 100.3 700 Tm (AB) Tj ET`), [null, "rotated"]);
});

test("첫 원점의 차가 한 축이라도 0.1em 을 넘으면 overprint 가 아니다(이웃 격자 칸이어도)", async () => {
  // em 10 → 문턱 1pt. 세로 1.5pt·가로 1.5pt 어긋남(가운데 C 는 앞 줄과 끊으려고 둔 것)
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${T} 100 701.5 Td (AB) Tj ET`), [null, null]);
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${T} 300 100 Td (C) Tj ET ${T} 101.5 700 Td (AB) Tj ET`), [null, null, null]);
});

// ---- 수정 2회차(재검토 N1·N2·n2, 조정자 판정 interleaved) ----

/** 줄 사이를 끊으려고 끼우는 먼 줄 */
const CUT = `${T} 300 100 Td (C) Tj ET`;

test("겹쳐 찍기는 글자 단위: 한 줄 안에서 같은 글자를 겹쳐 찍어도 overprint", async () => {
  // A 전진 6, TJ 599 → 다음 A 는 0.01pt 뒤(뒤로 감 문턱 안이라 한 줄)
  const ls = await lines(`${T} 100 700 Td [(A) 599 (A) 599 (A)] TJ ET`);
  assert.deepEqual(ls.map((l) => [l.text, l.block]), [["AAA", "overprint"]]);
});

test("겹쳐 찍은 맨 위 사본이 다른 글과 이어 붙어도 둘 다 overprint", async () => {
  const ls = await lines(`${T} 100 700 Td (BA) Tj ET ${CUT} ${T} 106.3 700 Td (AC) Tj ET`);
  assert.deepEqual(ls.map((l) => [l.text, l.block]), [["BA", "overprint"], ["C", null], ["AC", "overprint"]]);
});

test("공백·서식 문자·전진 0 글자는 겹쳐도 겹쳐 찍기로 치지 않는다", async () => {
  const W2 = widthsOf({ A: 600, B: 600, C: 600, D: 0, Z: 300, " ": 300 }, 32, 126);
  const tu = toUnicodeCMap({ 65: "A", 66: "B", 67: "C", 68: "D", 90: "​", 32: " " }, 1);
  const of = async (content: string) => groupLines((await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W2, toUnicode: tu }) }))))!).map((l) => [l.text, l.block]);
  // 공백: A 뒤 공백(106)과 B 앞 공백(106)
  assert.deepEqual(await of(`${T} 100 700 Td (A ) Tj ET ${CUT} ${T} 106 700 Td ( B) Tj ET`), [["A ", null], ["C", null], [" B", null]]);
  // ZWSP(Z, 폭 300): 두 줄의 Z 가 같은 자리
  assert.deepEqual(await of(`${T} 100 700 Td (AZ) Tj ET ${CUT} ${T} 106 700 Td (ZB) Tj ET`), [["A​", null], ["C", null], ["​B", null]]);
  // 전진 0(D, 폭 0): 두 줄의 D 가 같은 자리
  assert.deepEqual(await of(`${T} 100 700 Td (AD) Tj ET ${CUT} ${T} 106 700 Td (DB) Tj ET`), [["AD", null], ["C", null], ["DB", null]]);
});

test("격자 칸 경계를 걸친 짝도 잡는다(0.3pt 어긋남을 여러 자리로 옮겨 가며)", async () => {
  for (let i = 0; i < 40; i++) {
    const x = 100 + i * 0.137, y = 700 + i * 0.091;
    const got = await blocks(`${T} ${x} ${y} Td (AB) Tj ET ${CUT} ${T} ${x + 0.3} ${y + 0.3} Td (AB) Tj ET`);
    assert.deepEqual(got, ["overprint", null, "overprint"], `${x},${y}`);
  }
});

test("em 이 조금 다른 두 사본(반올림 경계·em 등급 경계)도 잡는다", async () => {
  for (const [a, b] of [[10.0049, 10.0051], [7.99, 8.01], [8.01, 7.99]]) {
    const got = await blocks(`BT /F1 ${a} Tf 100 700 Td (AB) Tj ET ${CUT} BT /F1 ${b} Tf 100.3 700 Td (AB) Tj ET`);
    assert.deepEqual(got, ["overprint", null, "overprint"], `${a}/${b}`);
  }
});

test("interleaved: 글자를 띄워 찍은 줄의 빈 자리에 다른 줄 글이 있으면 막는다", async () => {
  // "2"(폭 5) 와 "." 를 Tc 168 로 띄움 → "." 원점 273. 그 사이 120~ 에 같은 기준선 본문 "ABC"
  const ls = await lines(`${T} 168 Tc 100 700 Td (2.) Tj ET ${T} 0 Tc 120 700 Td (ABC) Tj ET`);
  assert.deepEqual(ls.map((l) => [l.text, l.block]), [["2.", "interleaved"], ["ABC", null]]);
});

test("interleaved 가 아닌 것: 띄운 사이에 다른 글이 없음·다른 기준선의 글·좁은 틈", async () => {
  assert.deepEqual(await blocks(`${T} 30 Tc 100 700 Td (AB) Tj ET`), [null]);
  assert.deepEqual(await blocks(`${T} 168 Tc 100 700 Td (2.) Tj ET ${T} 0 Tc 120 690 Td (ABC) Tj ET`), [null, null]);
  // 틈 1.4em(글리프 폭 기준) 안에 다른 줄 글자가 있어도 문턱을 넘지 않으면 막지 않는다
  assert.deepEqual(await blocks(`${T} 14 Tc 100 700 Td (AB) Tj ET ${T} 0 Tc 110 700 Td (C) Tj ET`), [null, null]);
});

test("크기가 다른 두 사본은 작은 em 의 0.1 로 견준다", async () => {
  // em 10 과 20: 문턱 1pt. 0.9pt 차는 겹침, 1.5pt 차는 아니다
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${CUT} BT /F1 20 Tf 100.9 700 Td (AB) Tj ET`), ["overprint", null, "overprint"]);
  assert.deepEqual(await blocks(`${T} 100 700 Td (AB) Tj ET ${CUT} BT /F1 20 Tf 101.5 700 Td (AB) Tj ET`), [null, null, null]);
});

test("interleaved 는 다른 줄의 글자만 센다: 뒤로 감으로 제 줄 글자가 틈 안에 들어와도 막지 않는다", async () => {
  // Tc 20: A(100) → B(126), 그 뒤 TJ 3000 으로 C 는 122(B 에서 0.4em 뒤로) — C 는 A·B 사이 틈(106~126) 안
  assert.deepEqual(await lines(`${T} 20 Tc 100 700 Td [(AB) 3000 (C)] TJ ET`).then((ls) => ls.map((l) => [l.text, l.block])), [["ABC", null]]);
});

test("interleaved 의 기준선 허용: 0.8pt 어긋난 다른 줄은 같은 기준선이 아니다", async () => {
  assert.deepEqual(await blocks(`${T} 168 Tc 100 700 Td (2.) Tj ET ${T} 0 Tc 120 700.8 Td (ABC) Tj ET`), [null, null]);
  assert.deepEqual(await blocks(`${T} 168 Tc 100 700 Td (2.) Tj ET ${T} 0 Tc 120 700.4 Td (ABC) Tj ET`), ["interleaved", null]);
});

// ---- 수정 3회차(재검토 2 R1·r1·r2, 과제 6 의 Tr 접기) ----

test("interleaved: 기준선 칸 경계를 걸친 두 줄도 같은 기준선으로 본다", async () => {
  for (const [a, b] of [[700.05, 699.95], [699.95, 700.05], [700.45, 700.55], [700.2, 699.8]]) {
    assert.deepEqual(await blocks(`${T} 168 Tc 100 ${a} Td (2.) Tj ET ${T} 0 Tc 120 ${b} Td (ABC) Tj ET`), ["interleaved", null], `${a}/${b}`);
  }
});

test("interleaved 의 틈은 열린 구간: 틈 양 끝에 꼭 붙은 다른 줄 글자는 끼어든 것이 아니다", async () => {
  // A(폭 6) 원점 100, Tc 168 → B 원점 274. 틈 = (106, 274). C 를 106 과 274 에
  assert.deepEqual(await blocks(`${T} 168 Tc 100 700 Td (AB) Tj ET ${T} 0 Tc 106 700 Td (C) Tj ET`), [null, null]);
  // C 를 먼저 찍는다(뒤에 찍으면 B 에 이어 붙어 같은 줄이 된다)
  assert.deepEqual(await blocks(`${T} 0 Tc 274 700 Td (C) Tj ET ${T} 168 Tc 100 700 Td (AB) Tj ET`), [null, null]);
});

test("겹쳐 찍기 격자: em 등급 위쪽 끝(15.9)의 0.15em 어긋난 사본을 여러 자리에서 잡는다", async () => {
  for (let i = 0; i < 24; i++) {
    const x = 100 + i * 0.37, y = 700 + i * 0.23;
    const got = await blocks(`BT /F1 15.9 Tf ${x} ${y} Td (AB) Tj ET ${CUT} BT /F1 15.9 Tf ${x + 1.5} ${y + 1.5} Td (AB) Tj ET`);
    assert.deepEqual(got, ["overprint", null, "overprint"], `${x},${y}`);
  }
});

test("공백류(탭)·전진은 있으나 글리프 폭 0 인 글자는 겹쳐도 겹쳐 찍기로 치지 않는다", async () => {
  const W2 = widthsOf({ A: 600, B: 600, C: 600, D: 0, " ": 300, "\t": 300 }, 9, 126);
  const tu = toUnicodeCMap({ 9: "\t", 65: "A", 66: "B", 67: "C", 68: "D", 32: " " }, 1);
  const of = async (content: string) =>
    groupLines((await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W2, toUnicode: tu, first: 9 }) }))))!).map((l) => [l.text, l.block]);
  // 보통 글 줄 안에서 탭(전진 3)을 같은 자리에 두 번: TJ 300 으로 되돌아감
  assert.deepEqual(await of(`${T} 100 700 Td [(A\\t) 300 (\\tB)] TJ ET`), [["A\t\tB", null]]);
  // D: 폭 0, Tc 2 로 전진 2. 두 줄의 D 가 같은 자리
  assert.deepEqual(await of(`${T} 2 Tc 100 700 Td (AD) Tj ET ${T} 0 Tc 300 100 Td (C) Tj ET ${T} 2 Tc 108 700 Td (DB) Tj ET`), [["AD", null], ["C", null], ["DB", null]]);
});

test("Tr 11 은 7 로 접혀(과제 6) 보이지 않는 글이다", async () => {
  assert.deepEqual(await blocks(`${T} 11 Tr 100 700 Td (A) Tj ET`), ["invisible"]);
});

test("보이는 Zs·Cf 글자(U+00AD 소프트 하이픈·U+1680 오검 공백·U+0600~0605 아랍 숫자 기호·U+06DD·U+070F·U+0890~0891·U+08E2·U+110BD·U+110CD)를 겹쳐 찍으면 overprint(과제 5 재검토 3 — 과제 16·수정 1 검토 m7)", async () => {
  const W2 = widthsOf({ A: 600, B: 600, C: 600, Z: 300, " ": 300 }, 32, 126);
  const marks = [0x00ad, 0x1680, 0x0600, 0x0601, 0x0602, 0x0603, 0x0604, 0x0605, 0x06dd, 0x070f, 0x0890, 0x0891, 0x08e2, 0x110bd, 0x110cd].map((c) => String.fromCodePoint(c));
  for (const mark of marks) {
    const tu = toUnicodeCMap({ 65: "A", 66: "B", 67: "C", 90: mark, 32: " " }, 1);
    const of = async (content: string) => groupLines((await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W2, toUnicode: tu }) }))))!).map((l) => l.block);
    // 두 줄의 Z(=mark) 가 같은 자리 — 공백류로 빼던 때는 [null, null, null]
    assert.deepEqual(await of(`${T} 100 700 Td (AZ) Tj ET ${CUT} ${T} 106 700 Td (ZB) Tj ET`), ["overprint", null, "overprint"], mark.codePointAt(0)!.toString(16));
  }
});
