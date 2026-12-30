import { test } from "node:test";
import assert from "node:assert/strict";
import { encodedKey, keepable, planLineEdit, type Relayout } from "./line-plan.ts";
import { lineDoc, modelOf, noRelayout, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

// A·B·C 600, D 600.6, E·F 600.4, i 250, 공백(코드 32) 600 — 모두 한 번씩 찍어 찍힌 글자로 만든다
const W = widthsOf({ A: 600, B: 600, C: 600, D: 600.6, E: 600.4, F: 600.4, i: 250, " ": 600 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCDEFi ) Tj ET";
const doc = (body: string) => lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
const plan = async (body: string, text: string, tweak: (print: string) => string = (p) => p) => {
  const m = await modelOf(await doc(body));
  return planLineEdit(m, { line: 0, print: tweak(m.lines[0]!.print), text }, noRelayout);
};

test("폭이 같은 찍힌 글자로 바꾸면 원점 유지 계획이다", async () => {
  const r = await plan("(ABA) Tj", "ACA");
  assert.equal(r.ok, true);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.ok && r.plan && [r.plan.tags, r.plan.erased, r.plan.moved, r.plan.delta, r.plan.patches.length], [[], 0, null, 0, 1]);
  const rep = r.ok && r.plan ? r.plan.replaced.get(1) : undefined;
  assert.deepEqual(r.ok && r.plan && [...r.plan.replaced.keys()], [1]);
  assert.deepEqual(rep && [rep.text, rep.unit, rep.width, rep.font.baseName], ["C", { code: 0x43, bytes: 1 }, 600, "TestSans"]);
});

test("새 글이 원본과 같으면 계획이 없다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ABA"), { ok: true, plan: null });
});

test("폭이 0.6/1000em 다른 찍힌 글자는 원점 유지가 아니다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ADA"), { ok: false, reason: "bad-layout" }); // 다시 놓기로 넘어갔다(noRelayout 의 답)
});

test("글자마다 0.4 이지만 누적 0.8 이면 원점 유지가 아니다", async () => {
  const one = await plan("(ABA) Tj", "AEA");
  assert.ok(one.ok && one.plan !== null && one.plan.moved === null); // 0.4 하나는 원점 유지
  assert.deepEqual(await plan("(ABBA) Tj", "AEFA"), { ok: false, reason: "bad-layout" });
});

test("1바이트 공백으로 바꾸면 Tw 가 폭에 든다", async () => {
  const same = await plan("(ABA) Tj", "A A"); // 폭 표로는 600 → 600
  assert.ok(same.ok && same.plan !== null && same.plan.moved === null);
  assert.deepEqual(await plan("2 Tw (ABA) Tj", "A A"), { ok: false, reason: "bad-layout" }); // Tw 2 = 200/1000em
});

test("지문이 다르면 print-mismatch", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "ACA", (p) => (p.startsWith("0") ? "1" : "0") + p.slice(1)), { ok: false, reason: "print-mismatch" });
});

test("없는 줄 번호도 print-mismatch", async () => {
  const m = await modelOf(await doc("(ABA) Tj"));
  assert.deepEqual(planLineEdit(m, { line: 99, print: m.lines[0]!.print, text: "x" }, noRelayout), { ok: false, reason: "print-mismatch" });
});

test("믿을 수 없는 글자가 든 줄은 blocked", async () => {
  // 폰트를 정하기 전에 찍은 글자(내지 못함) 뒤의 A·B 는 after-unknown — 폭·되읽기·지문·편집 뒤 확인만으로는 이 편집이 통과한다
  const d2 = await lineDoc([`BT 100 700 Td (A) Tj /F1 10 Tf (AB) Tj ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const m = await modelOf(d2);
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "AC" }, noRelayout), { ok: false, reason: "blocked", block: "untrusted" });
});

test("고칠 수 없는 줄은 그 까닭과 함께 blocked", async () => {
  assert.deepEqual(await plan("3 Tr (ABA) Tj", "ACA"), { ok: false, reason: "blocked", block: "invisible" });
});

test("찍힌 적 없는 글자는 glyph-missing 이고 그 글자를 알려 준다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "AZA"), { ok: false, reason: "glyph-missing", char: "Z" });
});

test("NBSP·전각 공백도 보통 글자다 — 찍힌 적 없으면 glyph-missing", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "A\u00a0A"), { ok: false, reason: "glyph-missing", char: "\u00a0" });
  assert.deepEqual(await plan("(ABA) Tj", "A\u3000A"), { ok: false, reason: "glyph-missing", char: "\u3000" });
});

test("' 로 찍힌 글이 바뀌면 quote-op", async () => {
  assert.deepEqual(await plan("12 TL (ABA) '", "ACA"), { ok: false, reason: "quote-op" });
});

test("같은 줄이라도 구간이 닿지 않은 ' 글자는 괜찮다", async () => {
  const r = await plan("12 TL (AB) ' (A) Tj", "ABC");
  assert.ok(r.ok && r.plan !== null && r.plan.moved === null);
});

test("한 코드가 여러 글자인 줄은 ligature", async () => {
  const d3 = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "fi", 2: "x" }, 2) }) }));
  const m = await modelOf(d3);
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "fiy" }, noRelayout), { ok: false, reason: "ligature" });
});

test("걸러지지 않은 글(줄바꿈)은 too-long 으로 거절한다", async () => {
  assert.deepEqual(await plan("(ABA) Tj", "A\nA"), { ok: false, reason: "too-long" });
});

/** 넘겨받은 것을 적어 두는 다시 놓기 */
function capture(): { relayout: Relayout; got: { segments: unknown; encoded: Map<string, unknown> }[] } {
  const got: { segments: unknown; encoded: Map<string, unknown> }[] = [];
  return {
    got,
    relayout: (_m, _l, segments, encoded) => {
      got.push({ segments: segments.map((s) => [s.at, s.del, s.ins.join("")]), encoded: new Map(encoded) });
      return { ok: false, reason: "bad-layout" };
    },
  };
}

test("다시 놓기에는 모든 구간과 새 글자마다의 코드(구간 번호:자리)를 넘긴다", async () => {
  const m = await modelOf(await doc("(ABA) Tj"));
  const c = capture();
  planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "ACBA" }, c.relayout);
  assert.equal(c.got.length, 1);
  assert.deepEqual(c.got[0]!.segments, [[1, 0, "C"]]);
  const e = c.got[0]!.encoded.get(encodedKey(0, 0)) as { fontName: string; unit: { code: number }; width: number };
  assert.deepEqual([e.fontName, e.unit.code, e.width], ["F1", 0x43, 600]);
});

test("공백 글자를 찍을 수 없으면 그 공백은 \"gap\" 이고 다시 놓기로 간다(치환 자리여도)", async () => {
  // 공백(32)이 찍힌 적 없는 문서
  const d4 = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj ET BT /F1 10 Tf 50 50 Td (ABC) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const m = await modelOf(d4);
  const c = capture();
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "A A" }, c.relayout), { ok: false, reason: "bad-layout" });
  assert.equal(c.got[0]!.encoded.get(encodedKey(0, 0)), "gap");
});

test("keepable: 글자마다·구간 누적·줄 누적 모두 0.5 안", () => {
  assert.equal(keepable([0.5, -0.5], 0), true);
  assert.equal(keepable([0.51], 0.51), false);
  assert.equal(keepable([0.3, 0.3], 0.6), false);   // 구간 누적
  assert.equal(keepable([0.3], 0.6), false);        // 줄 누적(다른 구간과 합쳐 넘는다)
  assert.equal(keepable([0.3, -0.3], 0), true);
});

test("줄의 두 치환 구간이 각각은 한도 안이어도 합쳐 넘으면 둘 다 다시 놓기", async () => {
  // A E? B: 0.4 와 0.4 가 떨어진 두 구간 — 구간마다 0.4, 줄 누적 0.8
  assert.deepEqual(await plan("(ABABA) Tj", "AEAFA"), { ok: false, reason: "bad-layout" });
});

test("원본 줄이 1,000 단위를 넘으면 too-long", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 1 Tf 10 700 Td (${"A".repeat(1001)}) Tj ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
  assert.equal(m.lines[0]!.units.length, 1001);
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "A".repeat(1000) }, noRelayout), { ok: false, reason: "too-long" });
});

test("막힌 줄의 같은 글은 plan null, 고친 글은 blocked", async () => {
  assert.deepEqual(await plan("3 Tr (ABA) Tj", "ABA"), { ok: true, plan: null });
  assert.deepEqual(await plan("3 Tr (ABA) Tj", "ACA"), { ok: false, reason: "blocked", block: "invisible" });
});
