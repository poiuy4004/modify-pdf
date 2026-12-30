import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, commitPlans, relayoutLine } from "./line-apply.ts";
import { planLineEdit } from "./line-plan.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900, i: 250, " ": 300 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCWi ) Tj ET";
const model = async (body: string, fonts = W) => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: fonts, embedded: true }) })));
const run = async (body: string, text: string, line = 0) => {
  const m = await model(body);
  const r = applyLineEdits(m, [{ line, print: m.lines[line]!.print, text }], relayoutLine);
  return { m, r, at: (l: number) => r.after.glyphs.filter((g) => Math.abs(g.y - (700 - 20 * l)) < 0.01).map((g) => [g.text, Math.round(g.x * 1000) / 1000]) };
};
const verdict = (r: Awaited<ReturnType<typeof run>>["r"]) => (r.outcomes[0]!.ok ? r.outcomes[0]!.verdict : r.outcomes[0]!.reason);

test("폭이 다른 글자로 바꾸면 뒤 글자를 폭 차만큼 민다", async () => {
  const { r, at } = await run("(ABA) Tj", "AWA");
  assert.deepEqual(verdict(r), { tags: ["shifted"], erased: 0, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["W", 106], ["A", 115]]); // 112 → 115: 폭 차 3pt
});

test("가운데를 지우면 뒤 글자가 당겨진다: 지움 + 자리 달라짐", async () => {
  const { r, at } = await run("(ABCA) Tj", "ACA");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["C", 106], ["A", 112]]);
  assert.equal(textOf(r.content).includes("(ACA) Tj"), true);
});

test("줄 끝을 지우면 지움만", async () => {
  const { r, at } = await run("(ABC) Tj", "AB");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["B", 106]]);
});

test("줄 전부를 지우면 지움만이고 다른 줄은 그대로다", async () => {
  const { r, at } = await run("(ABC) Tj 0 -20 Td (AB) Tj", "");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 3, overflow: false });
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(1), [["A", 100], ["B", 106]]);
});

test("펜에 기대어 놓인 다음 줄: 지운 폭만큼 채워 원점을 지킨다", async () => {
  // 둘째 줄(-3000 뒤의 C)은 자리 명령 없이 같은 TJ 안에서 펜을 이어 찍힌다
  const { r } = await run("[(AB) -3000 (C)] TJ", "A");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 1, overflow: false });
  assert.deepEqual(r.after.glyphs.slice(0, 2).map((g) => [g.text, Math.round(g.x * 1000) / 1000]), [["A", 100], ["C", 142]]);
});

test("줄 안의 Td 는 옮기고 줄을 떠나는 Td 에서 되돌린다", async () => {
  const { r, at } = await run("(AB) Tj 12 0 Td (A) Tj -12 -20 Td (C) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(at(0), [["A", 100], ["W", 106], ["B", 115], ["A", 121]]); // 뒤의 A: 112 → 121
  assert.deepEqual(at(1), [["C", 100]]);
  assert.match(textOf(r.content), /21 0 Td \(A\) Tj -21 -20 Td/);
});

test("줄 안의 Tm 은 옮기고 뒤의 Tm 은 건드리지 않는다", async () => {
  const { r, at } = await run("(AB) Tj 1 0 0 1 112 700 Tm (A) Tj 1 0 0 1 100 680 Tm (C) Tj", "AA");
  assert.deepEqual(at(0), [["A", 100], ["A", 106]]);
  assert.deepEqual(at(1), [["C", 100]]);
  assert.match(textOf(r.content), /1 0 0 1 106 700 Tm/);
  assert.match(textOf(r.content), /1 0 0 1 100 680 Tm/);
});

test("넣는 구간에 색이 섞이면 mixed-state", async () => {
  const { r } = await run("(A) Tj 1 0 0 rg (B) Tj 0 g (A) Tj", "AWWA"); // B 하나를 WW 로 — B 는 빨강, 왼쪽 이웃 A 는 검정
  assert.equal(verdict(r), "mixed-state");
});

test("지우기만 하는 구간은 색이 섞여도 된다", async () => {
  const { r, at } = await run("(A) Tj 1 0 0 rg (B) Tj 0 g (A) Tj", "AA");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["A", 106]]);
});

test("이어받은 간격이 0.5em 을 넘으면 bad-layout", async () => {
  // 공백 글자 뒤 쌍이 0.6em 씩 벌어진 줄(TJ -600)에 공백 뒤 글자를 넣으면 새 쌍도 0.6em 을 이어받는다. 보강 3 부터 공백 글자가 끼지 않은 쌍은
  // 가상의 공백 문턱(0.2em) 아래 값만 이어받으므로, 0.5em 을 넘는 이어받기는 공백 글자 쌍에서만 생긴다
  // 보강 5: 원래 글자와 맞닿는 경계 틈은 원래대로라, 새 글자끼리(새 공백 글자 → 새 C)의 쌍만 이어받는다
  const { r } = await run("[(A) ( ) -600 (B) ( ) -600 (A)] TJ", "A  CB A");
  assert.equal(verdict(r), "bad-layout");
});

test("이웃 간격 이어받기: 같은 왼 글자의 간격을 새 쌍에 쓴다", async () => {
  const { r, at } = await run("[(A) -50 (B) (A) -50 (B) (A) -50 (B)] TJ", "ABABABAC");
  assert.equal(r.outcomes[0]!.ok, true);
  const xs = at(0).map(([, x]) => x as number);
  assert.equal(Math.round((xs[7]! - (xs[6]! + 6)) * 1000) / 1000, 0.5); // 새 쌍 A→C 가 A 뒤 간격 0.5pt 를 이어받았다
});

test("공백 글자가 찍힌 적 없는 줄에 친 공백은 틈으로 표현한다", async () => {
  const noSpace = widthsOf({ A: 600, B: 600 }, 33, 126); // 코드 32 가 폭 표에 없고 찍힌 적도 없다
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td [(A) -400 (B)] TJ 0 -20 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { first: 33, widths: noSpace, embedded: true }) })));
  const r = applyLineEdits(m, [{ line: 1, print: m.lines[1]!.print, text: "A B" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  const second = r.after.glyphs.filter((g) => Math.abs(g.y - 680) < 0.01).map((g) => [g.text, Math.round(g.x * 1000) / 1000]);
  assert.deepEqual(second, [["A", 100], ["B", 108.5]]); // 줄에 낱말 틈이 없다 → 0.25em = 2.5pt
});

test("가상의 공백을 지우면 틈이 없어진다", async () => {
  const { r, at } = await run("[(A) -400 (B)] TJ", "AB");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(at(0), [["A", 100], ["B", 106]]);
});

test("밀린 끝이 쪽 끝을 넘으면 overflow", async () => {
  const { r } = await run("1 0 0 1 590 700 Tm (AB) Tj", "AWWWB"); // 끝 602 → 629 > 612
  assert.deepEqual(verdict(r), { tags: ["shifted"], erased: 0, overflow: true });
});

test("밀린 끝이 같은 기준선의 다음 줄 첫 글자를 넘어 다시 묶을 때 한 줄로 붙으면 bad-layout(보강 3 — 전에는 overflow 로 받았다)", async () => {
  const { r } = await run("(AB) Tj 1 0 0 1 130 700 Tm (C) Tj", "AWWWB"); // 끝 112 → 139 > 130: 다시 묶으면 "AWWWBC" 한 줄
  assert.equal(verdict(r), "bad-layout");
});

test("줄 끝 되돌림을 뺀 계획은 다음 줄 원점이 달라 거절한다", async () => {
  const m = await model("[(AB) -3000 (C)] TJ");
  const planned = planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "A" }, relayoutLine);
  assert.ok(planned.ok && planned.plan !== null);
  const p = planned.ok ? planned.plan! : null;
  assert.equal(commitPlans(m, [p!]).ok, true);
  // 되돌리는 조정값 패치(가장 뒤의 패치)를 뺀 계획 — 다음 줄의 C 가 6pt 당겨진다
  const last = [...p!.patches].sort((a, b) => b.start - a.start)[0]!;
  assert.deepEqual(commitPlans(m, [{ ...p!, patches: p!.patches.filter((x) => x !== last) }]), { ok: false, line: 0, reason: "verify" });
});

test("꼬리의 글자 묶음 경계 사이에 Do 가 있으면 다시 놓지 않는다", async () => {
  // 과제 8 보강·보강 2: 경계 사이가 q·Q·cm·그리기·상태 명령뿐이면 건너 옮긴다(line-relayout-cases.test.ts). Do 가 끼면 여전히 거절
  const { r } = await run("(AB) Tj ET /X0 Do BT /F1 10 Tf 112 700 Td (A) Tj", "AWBA");
  assert.equal(verdict(r), "bad-layout");
});
