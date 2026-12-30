import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceOf, flowParagraph, gapOf } from "./paragraph-flow.ts";
import type { GlyphSource, NewFont, ThirdStep } from "./line-encode.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { lineDoc, modelOf, readLineFonts, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"; // 오른쪽 끝 142·136·118 — 양쪽 맞춤으로 보이지 않게
const shaped = async (body: string, lines: number[]) => { const m = await doc(body); const s = shapeOf(m, lines); assert.ok(s.ok); return { m, shape: s.shape }; };

test("flowParagraph: 문단 폭(42pt = 7 글자)으로 다시 나눈다 — 줄 글·폭·글자 코드", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  const r = flowParagraph(m, shape, "AAA BBB CCC AA BBB");
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map((l) => l.text), ["AAA BBB", "CCC AA", "BBB"]);
  assert.equal(r.lines[0]!.width, 42);
  assert.equal(r.lines[0]!.chars.length, 7);
  assert.equal(r.added, 0);
});

test("flowParagraph: 글이 줄면 줄 수가 줄고, 늘면 줄 수가 는다", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  const short = flowParagraph(m, shape, "AAA BBB");
  const long = flowParagraph(m, shape, "AAA BBB CCC AAA BBB CCC AAA");
  assert.ok(short.ok && long.ok);
  assert.equal(short.lines.length, 1);
  assert.equal(long.lines.length, 4);
});

test("flowParagraph: 첫 줄 들여쓰기 — 첫 줄은 좁은 폭으로, 둘째 줄부터 본문 폭으로", async () => {
  const { m, shape } = await shaped("BT /F1 10 Tf 112 700 Td (AAA B) Tj -12 -12 Td (CCC AA) Tj 0 -12 Td (BBB) Tj ET", [0, 1, 2]);
  const r = flowParagraph(m, shape, "AAA BBB CCC AAA");
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map((l) => l.text), ["AAA", "BBB CCC", "AAA"]);
});

test("flowParagraph: 조각에 없는 글자는 glyph-missing 과 그 글자", async () => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  assert.deepEqual(flowParagraph(m, shape, "AAA 가"), { ok: false, reason: "glyph-missing", char: "가" });
});

test("advanceOf: Tc·Tw·Tz·cm 을 넣은 전진폭이 읽은 값과 같다(탐침 2)", async () => {
  const m = await doc("q 2 0 0 2 10 10 cm BT /F1 5 Tf 1 Tc 3 Tw 80 Tz 45 345 Td (AB C) Tj 0 -6 Td (CA) Tj ET Q");
  const gs = m.read.glyphs;
  assert.ok(gs.some((g) => g.text === " "), "공백 글자가 있어야 Tw 를 시험한다");
  for (const g of gs.slice(0, 4)) {
    const e = { font: g.font, fontName: g.fontName!, unit: g.unit, width: g.font.width(g.unit)! };
    assert.ok(Math.abs(advanceOf(gs[0]!, e) - g.ax) < 1e-9, g.text ?? "");
  }
});

// 검토 반영(과제 5 고침 1): 변이로 살아남은 경로들
const NOSPACE = "BT /F1 10 Tf 12 TL 100 700 Td (AAABBB) Tj T* (CCC) Tj ET"; // 공백을 한 번도 찍지 않은 문서 — 내장 글꼴이라 공백 코드를 새로 쓸 수 없다

test("flowParagraph: 찍을 수 없는 공백은 거절이 아니라 gapOf 폭의 gap 이 된다", async () => {
  const { m, shape } = await shaped(NOSPACE, [0, 1]);
  const r = flowParagraph(m, shape, "AA BB");
  assert.ok(r.ok);
  const sp = r.lines[0]!.chars[2]!;
  assert.equal(sp.code, "gap");
  assert.equal(sp.adv, gapOf(shape.base));
  assert.equal(sp.adv, 2.5); // 0.25em × 10pt — WORD_GAP_EM(0.2em=2pt)이나 0 이 아니다
  assert.equal(r.lines[0]!.width, 4 * 6 + 2.5);
});

const NEW = "owned:sans-400" as const;
const fresh = async (): Promise<{ m: Awaited<ReturnType<typeof doc>>; shape: Awaited<ReturnType<typeof shaped>>["shape"]; step: (code: number | null) => ThirdStep }> => {
  const { m, shape } = await shaped(PARA, [0, 1, 2]);
  const fonts = await readLineFonts((c) => ({ N: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "Q" }, 2) }) }));
  const source: GlyphSource = { key: NEW, glyphFor: () => ({ id: 9, inked: false, space: true }) };
  const step = (code: number | null): ThirdStep => ({
    mode: "use", source,
    fonts: new Map<typeof NEW, NewFont>(code === null ? [] : [[NEW, { font: fonts.N!, name: "MPFg1", codeOf: new Map([[9, code]]) }]]),
  });
  return { m, shape, step };
};

test("flowParagraph: 셋째 걸음의 새 글자는 added 로 센다(글자 출현마다)", async () => {
  const { m, shape, step } = await fresh();
  const r = flowParagraph(m, shape, "AQ Q", step(1));
  assert.ok(r.ok);
  assert.equal(r.added, 2);
  assert.ok(r.lines[0]!.chars.filter((c) => c.char === "Q").every((c) => c.code !== "gap" && c.code.fresh?.id === 9));
});

test("flowParagraph: 되읽기 실패(readback)는 verify 와 그 글자로 돌려준다", async () => {
  const { m, shape, step } = await fresh();
  // 코드 2 는 새 조각의 ToUnicode 에 없다 — 읽히는 글이 "Q" 가 아니다
  assert.deepEqual(flowParagraph(m, shape, "AQ", step(2)), { ok: false, reason: "verify", char: "Q" });
});

test("advanceOf: 두 바이트 코드 32 에는 Tw 가 붙지 않는다(공백은 한 바이트 32 뿐)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 3 Tw 100 700 Td <004100200042> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true }) })));
  const gs = m.read.glyphs;
  assert.equal(gs.length, 3);
  assert.equal(gs[1]!.unit.code, 32);
  for (const g of gs) {
    const e = { font: g.font, fontName: g.fontName!, unit: g.unit, width: g.font.width(g.unit)! };
    assert.ok(Math.abs(advanceOf(gs[0]!, e) - g.ax) < 1e-9);
  }
});

test("flowParagraph: 원래 줄이 꼭 맞게 든 폭에서 부동소수 합 차로 넘치지 않는다(허용 오차 경계)", async () => {
  for (const tz of [33, 37, 41, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97]) {
    const body = `BT /F1 7 Tf ${tz} Tz 0.1 Tc 9 TL 100 700 Td (AAB AAB) Tj T* (AAB A) Tj T* (AAB) Tj ET`;
    const { m, shape } = await shaped(body, [0, 1, 2]);
    const r = flowParagraph(m, shape, "AAB AAB AAB A AAB");
    assert.ok(r.ok);
    assert.deepEqual(r.lines.map((l) => l.text), ["AAB AAB", "AAB A", "AAB"], `Tz ${tz}`);
  }
});

test("shapeOf: 거울 cm(글자가 왼쪽으로 나아감)은 문단 모양으로 받지 않는다", async () => {
  const m = await doc("q -1 0 0 1 400 0 cm BT /F1 10 Tf 12 TL 100 700 Td (AAA) Tj T* (BBB) Tj ET Q");
  const s = shapeOf(m, [0, 1]);
  assert.equal(s.ok, false);
});
