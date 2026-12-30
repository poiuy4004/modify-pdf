// 크기 서식의 범위 훑기(4단계 B 과제 5 확장 — 라운드 1a): 토막 나누기, 마지막 Td 뒤 원래 펜(천분의 일), 읽지 못하는 Td, 세로 글꼴, ET 판별.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { scanSpan, type FormatSpan } from "./line-format-span.ts";
import { endsText, walkSpan } from "./line-format-size-walk.ts";
import type { PageModel } from "./line-apply.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 250 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const page = async (body: string): Promise<PageModel> => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET`], fonts));
const latin = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

function spanOf(m: PageModel): FormatSpan {
  const r = scanSpan(m.content, m.read, m.lines[0]!.first, m.lines[0]!.last, { color: false, bold: false, size: true });
  assert.ok(r.ok);
  return r.span;
}

test("walkSpan: Td·TD 로 토막을 나누고 원래 tx 를 읽는다, 펜은 마지막 Td 뒤에서 Tc·Tw·TJ 숫자까지(천분의 일 글자 공간)", async () => {
  const m = await page("[(A) -200] TJ 12 0 Td (B) Tj 9.5 0 TD 1 Tc 2 Tw [(C ) 100] TJ");
  assert.equal(m.lines.length, 1);
  const w = walkSpan(m.content, m.read, spanOf(m));
  assert.ok(w !== null);
  assert.deepEqual(w.moves.map((x) => [x.op.op, x.tx]), [["Td", 12], ["TD", 9.5]]);
  assert.deepEqual(w.segments.map((s) => [s.glyphs.length, s.numbers.map((n) => n.value)]), [[1, [-200]], [1, []], [2, [100]]]);
  // C: 600·10 + 1000·1 = 7000, 공백: 250·10 + 1000·(1 + 2) = 5500, 숫자 100: −100·10 = −1000 → 11500
  assert.equal(w.pen, 11500);
  assert.deepEqual(w.segments.map((x) => x.advance), [8000, 6000, 11500]); // A 6000 + 숫자 −200 → 2000, B 6000(과제 5 수정 2 — 틈 셈)
  assert.equal(w.lead, 0);
});

test("walkSpan: lead = 줄 첫 글자의 원래 펜(찍기 직전 Tm·Tlm 에서 + 그 명령 안에서 앞 글자·숫자의 전진)", async () => {
  const m = await page("5 0 Td [(XY) -100 (B)] TJ 20 0 Td (C) Tj");
  const span = scanSpan(m.content, m.read, 2, 3, { color: false, bold: false, size: true });
  assert.ok(span.ok);
  const w = walkSpan(m.content, m.read, span.span);
  assert.ok(w !== null);
  // 찍기 직전 펜 0(Td 뒤) + X 500·10 + Y 500·10 + 숫자 −100 → 1000, 합 11000 → 11 글자 공간
  assert.equal(w.lead, 11);
  // 찍기 직전 펜이 0 이 아님((X) Tj 뒤의 (YB)): 5 + Y 5 = 10
  const after = await page("(X) Tj (YB) Tj 20 0 Td (C) Tj");
  const s2 = scanSpan(after.content, after.read, 2, 3, { color: false, bold: false, size: true });
  assert.ok(s2.ok);
  assert.equal(walkSpan(after.content, after.read, s2.span)!.lead, 10);
  // 90° 돌린 글자 행렬(첫 행 [0 1]): 둘째 성분으로 나눈다 — 펜 10 그대로
  const turned = await modelOf(await lineDoc(["BT /F1 10 Tf 0 1 -1 0 300 300 Tm (X) Tj (YB) Tj 20 0 Td (C) Tj ET"], fonts));
  const s3 = scanSpan(turned.content, turned.read, 2, 3, { color: false, bold: false, size: true });
  assert.ok(s3.ok);
  assert.equal(walkSpan(turned.content, turned.read, s3.span)!.lead, 10);
  // Tlm 첫 행이 0 이면(셈할 수 없음) null
  // 찍기 기록은 접근자를 가진 객체라 펼치지 않고 원형으로 이어 두 행렬만 덮는다
  const flatten = (x: (typeof m.read.shows)[number]) => Object.create(x, { tm: { value: [0, 0, 0, 1, 5, 0] }, tlm: { value: [0, 0, 0, 1, 0, 0] } }) as typeof x;
  const flat = { ...m.read, shows: m.read.shows.map(flatten) };
  assert.equal(walkSpan(m.content, flat, span.span), null);
});

test("walkSpan: 줄 안 Td 를 읽지 못하면(피연산자가 모자람) null, 세로 글꼴 글자면 null", async () => {
  const m = await page("(A) Tj 12 0 Td (B) Tj");
  const span = spanOf(m);
  const broken = { ...span, ops: span.ops.map((o) => (o.op === "Td" ? { ...o, at: [o.at[0]!] } : o)) };
  assert.equal(walkSpan(m.content, m.read, broken), null);
  const badTy = { ...span, ops: span.ops.map((o) => (o.op === "Td" ? { ...o, at: [o.at[0]!, [o.at[1]![0], o.at[1]![1] + 1] as const] } : o)) }; // ty 가 수 낱말과 맞지 않음
  assert.equal(walkSpan(m.content, m.read, badTy), null);
  const vertical = { ...m.read, glyphs: m.read.glyphs.map((g) => ({ ...g, font: { ...g.font, vertical: true } })) };
  assert.equal(walkSpan(m.content, vertical, span), null);
  assert.ok(walkSpan(m.content, m.read, span) !== null);
});

test("endsText: 공백 뒤 첫 낱말이 ET 일 때만(ETx·EMC·끝은 아니다)", () => {
  assert.equal(endsText(latin("(A) Tj ET"), 6), true);
  assert.equal(endsText(latin("(A) Tj\n\tET\n"), 6), true);
  assert.equal(endsText(latin("(A) Tj ETx"), 6), false);
  assert.equal(endsText(latin("(A) Tj EMC ET"), 6), false);
  assert.equal(endsText(latin("(A) Tj EX ET"), 6), false);
  assert.equal(endsText(latin("(A) Tj 0 0 Td ET"), 6), false);
  assert.equal(endsText(latin("(A) Tj"), 6), false);
});

test("endsText: 낱말 끝은 PDF 정규 글자 규칙(공백·구분 글자 ()<>[]{}/% 또는 끝) — ET. ·ET- 는 ET 가 아니고 ET( ·ET/ 는 ET 다(과제 5 재검토 m2)", () => {
  for (const tail of ["ET.", "ETx", "ET-", "ET1", "ET*", "ET'"]) assert.equal(endsText(latin(`(A) Tj ${tail}`), 6), false, tail);
  for (const tail of ["ET", "ET(", "ET/", "ET[", "ET<", "ET%c", "ET]", "ET{", "ET\0"]) assert.equal(endsText(latin(`(A) Tj ${tail}`), 6), true, tail);
});
