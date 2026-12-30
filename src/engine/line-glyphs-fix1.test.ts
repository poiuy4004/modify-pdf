// 글자 목록(과제 4) 수정 1: BT 안 Q 뒤의 모름(I1), Q 가 되돌리는 글자 상태(I3), 글자를 내지 못한 찍기의 skipped,
// TL 을 모르는 '(m2), 2바이트 공백 코드와 Tw·세로 배율(m4).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageRead } from "./line-glyphs.ts";
import { lineDoc, readPage, simpleFont, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, " ": 280 }, 32, 126);
const fonts = (c: Parameters<typeof simpleFont>[0]) => ({
  F1: simpleFont(c, { widths: W }),
  F2: simpleFont(c, { base: "Helvetica", widths: null }),
});
const one = async (content: string) => (await readPage(await lineDoc([content], fonts)))!;
const bad = (r: PageRead) => r.glyphs.map((g) => g.bad);
const xs = (r: PageRead) => r.glyphs.map((g) => Math.round(g.x * 1000) / 1000);

test("I1: q 때 이미 모름이었으면 Q 가 그 모름을 되살린다(계산값이 우연히 같아도)", async () => {
  // 검토 재현 1: 폭 모르는 A 뒤 q 0 0 Td Q — 규격으로는 100, PDF.js 는 A 뒤로 되돌린다
  assert.deepEqual(bad(await one("BT /F2 10 Tf 100 700 Td (A) Tj q 0 0 Td Q /F1 10 Tf (B) Tj ET")), ["width-unknown", "after-unknown"]);
  // 검토 재현 2: BT 밖 q, 안에서 Q
  assert.deepEqual(bad(await one("BT /F2 10 Tf 0 0 Td (A) Tj ET q BT Q /F1 10 Tf (B) Tj ET")), ["width-unknown", "after-unknown"]);
  // 줄 행렬 쪽: 피연산자가 틀린 Td 뒤 q <같은 값> Tm Q
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 Td q 1 0 0 1 0 0 Tm Q (B) Tj 1 0 0 1 0 0 Tm (B) Tj ET")), ["after-unknown", null]);
});

test("I1: q 와 Q 사이에 글자 위치를 바꾼 명령이 있으면 Q 뒤는 다음 Tm·BT 까지 모른다", async () => {
  for (const inner of ["(A) Tj", "0 0 Td", "0 0 TD", "T*", "1 0 0 1 100 700 Tm", "() '", "0 0 () \""]) {
    const r = await one(`BT /F1 10 Tf 100 700 Td q ${inner} Q (B) Tj 0 -10 Td (B) Tj 1 0 0 1 0 0 Tm (B) Tj ET`);
    assert.deepEqual(bad(r).slice(-3), ["after-unknown", "after-unknown", null], inner);
  }
  // 다음 BT 에서도 풀린다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td q (A) Tj Q ET BT (B) Tj ET")), [null, null]);
  // 글자 위치를 건드리지 않은 q/Q(색·글자 상태만)는 괜찮다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td q 1 0 0 rg 2 Tc Q (B) Tj ET")), [null]);
  // BT 밖의 q/Q 는 글자 위치와 무관하다
  assert.deepEqual(bad(await one("q BT /F1 10 Tf (A) Tj ET Q BT /F1 10 Tf (B) Tj ET")), [null, null]);
});

test("I3: Q 는 글자 상태(Tf·Tc·Tw·Tz·TL·Ts·Tr)를 항목마다 되돌린다", async () => {
  const r = await one("BT /F1 10 Tf 12 TL 100 700 Td q /F2 20 Tf 5 Tc 3 Tw 50 Tz 30 TL 4 Ts 3 Tr Q ET BT 100 700 Td (A A) Tj T* (A) Tj ET");
  const s = r.glyphs[0]!.state;
  assert.deepEqual([s.size, s.tc, s.tw, s.hScale, s.rise, s.mode, r.glyphs[0]!.fontName], [10, 0, 0, 1, 0, 0, "F1"]);
  assert.deepEqual(xs(r), [100, 106, 108.8, 100]);
  assert.equal(r.glyphs[3]!.y, 688); // TL 12 로 되돌아왔다
  assert.deepEqual(bad(r), [null, null, null, null]);
  // q 안에서 정한 폰트는 Q 로 사라진다: 글자를 내지 않는다
  const none = await one("BT q /F1 10 Tf Q 100 700 Td (A) Tj ET");
  assert.equal(none.glyphs.length, 0);
  assert.equal(none.skipped, 1);
});

test("skipped: 글자를 내지 못한 찍기 명령 수", async () => {
  assert.equal((await one("BT /F1 10 Tf 100 700 Td (A) Tj ET")).skipped, 0);
  assert.equal((await one("BT 100 700 Td (A) Tj [(A) 5 (B)] TJ ET")).skipped, 2); // 폰트 없음
  assert.equal((await one("BT /F1 10 Tf 100 700 Td /N Tj (A) (B) /N TJ ET")).skipped, 2); // 피연산자를 읽지 못함
  assert.equal((await one("BT /F1 10 Tf 12 TL 100 700 Td ' ET")).skipped, 1); // ' 피연산자 없음
  assert.equal((await one("BT /F1 10 Tf 100 700 Td /X1 /X2 Do ET")).skipped, 1); // 피연산자가 틀린 Do(검토 m1)
  // 빈 문자열·숫자만인 찍기는 빠진 글자가 아니다
  assert.equal((await one("BT 100 700 Td () Tj [-500] TJ ET")).skipped, 0);
});

test("빈 문자열뿐인 Tj·TJ 는 싣지 않고, 숫자가 든 TJ·'·\" 는 싣는다", async () => {
  const r = await one("BT /F1 10 Tf 12 TL 100 700 Td () Tj [()] TJ [() -500 ()] TJ () ' (A) Tj ET");
  assert.deepEqual(r.shows.map((s) => s.op), ["TJ", "'", "Tj"]);
  assert.deepEqual([r.glyphs[0]!.x, r.glyphs[0]!.y, r.glyphs[0]!.show], [100, 688, 2]);
});

test("m2: TL 을 모르는 ' 도 글자는 내고(코드는 확실) 자리는 모른다", async () => {
  const r = await one("BT /F1 10 Tf /X TL 100 700 Td (A) ' 1 0 0 1 0 0 Tm (B) Tj ET");
  assert.deepEqual(r.glyphs.map((g) => [g.text, g.bad]), [["A", "after-unknown"], ["B", null]]);
  assert.equal(r.skipped, 0);
});

test("m4: 2바이트 코드 32 에는 Tw 가 들지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 5 Tw 100 700 Td <00200041> Tj ET"], (c) => ({ F1: type0Font(c, { w: [32, [500, 600]] }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(xs(r), [100, 105]);
  assert.equal(r.glyphs[0]!.ax, 5);
});

test("m4: 세로 배율만 다르면 sizePt 는 세로, unitPt 는 가로를 따른다", async () => {
  const r = await one("q 1 0 0 2 0 0 cm BT /F1 10 Tf (A) Tj ET Q");
  assert.deepEqual([r.glyphs[0]!.sizePt, r.glyphs[0]!.unitPt], [20, 0.01]);
});

test("ShowOp: pieces 는 처음 읽을 때 풀고 같은 객체를 돌려주며, tm 은 tlm·펜으로 셈한다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td (A) Tj [(B) -500 (A)] TJ ET");
  const s = r.shows[1]!;
  assert.equal(s.pieces, s.pieces);
  assert.deepEqual(s.pieces.map((p) => (p.kind === "string" ? [...p.data] : p.value)), [[0x42], -500, [0x41]]);
  assert.deepEqual(s.tm, [1, 0, 0, 1, 106, 700]);
  assert.deepEqual(s.tlm, [1, 0, 0, 1, 100, 700]);
});

test("수정 2: 피연산자가 틀린 Tf 는 앞 폰트로 되돌리지 않는다 — 글자 없음(I4 불변식, 재검토 r1)", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td /F2 Tf (A) Tj ET");
  assert.deepEqual([r.glyphs.length, r.skipped], [0, 1]);
});

test("수정 2: '·\" 는 moves 에도 있고 start·end 는 shows 의 것과 같다(재검토 r3)", async () => {
  const r = await one("BT /F1 10 Tf 12 TL 100 700 Td (A) ' 1 2 (B) \" ' ET");
  assert.deepEqual(r.moves.map((m) => m.op), ["BT", "Td", "'", "\"", "'", "ET"]);
  const quotes = r.moves.filter((m) => m.op === "'" || m.op === "\"");
  assert.deepEqual(quotes.slice(0, 2).map((m) => [m.start, m.end]), r.shows.map((s) => [s.start, s.end]));
  // 피연산자가 모자란 ' 는 moves 에만 있다(글자 없음)
  assert.equal(r.shows.length, 2);
  assert.deepEqual(r.moves.map((m) => m.next), [0, 0, 0, 1, 2, 2]);
});
