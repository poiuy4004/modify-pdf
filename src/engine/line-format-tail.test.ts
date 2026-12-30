// 줄이 끝난 직후의 상태 확인(4단계 B 과제 4 수정 1 — line-format-tail.ts)의 두 그물을 따로 지킨다(과제 4 재검토 m1 — 4단계 B 과제 5):
// 글자 수 견주기(시험용 찍기가 한쪽에서만 사라짐)와 원점 견주기(moved — 크기는 펜을 옮긴다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { checkLineEnds } from "./line-format-tail.ts";
import type { Patch } from "./line-patch.ts";

const W = widthsOf({ A: 600, B: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const latin = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const insert = (at: number, text: string): Patch => ({ start: at, end: at, bytes: latin(text) });

/**
 * "AB" 줄(0 번) 뒤에 따로 찍힌 "B" 가 시험용 찍기와 같은 자리·상태에 있는 쪽: C1 과 C2(줄 뒤 패치 back 을 끼운 것).
 * 줄 끝 바로 뒤에 `0 0 Td`(아무 데도 옮기지 않는 자리 명령)를 두어 줄 끝이 ET 바로 앞이 아니게 한다 — ET 바로 앞이면 원점은 보지 않는다(과제 5 확장)
 */
async function probeCase(back: string, tail = " 0 0 Td") {
  const c1 = `BT /F1 10 Tf 100 700 Td (AB) Tj${tail} ET BT /F1 10 Tf 112 700 Td (B) Tj ET`;
  const m = await modelOf(await lineDoc([c1], fonts));
  const x = c1.indexOf(`${tail} ET`);
  const patch = insert(x, back);
  const c2 = latin(`${c1.slice(0, x)}${back}${c1.slice(x)}`);
  return { m, c2, ends: [{ line: 0, last: 1, patches: [patch] }] };
}

test("줄 끝 직후 상태가 같으면 통과(줄 뒤 패치가 상태를 바꿨다 되돌려도)", async () => {
  const { m, c2, ends } = await probeCase(" 1 0 0 rg 0 g");
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, ends), { ok: true });
});

test("글자 수: 시험용 찍기가 C2 에서만 찍히지 않으면(줄 뒤에 없는 글꼴) 실패 — 뒤 글자가 시험용 글자와 같은 자리·상태여도", async () => {
  // C2 에서는 시험용 찍기가 글꼴을 잃어 글자를 내지 못하므로, 견주는 자리의 C2 글자가 뒤에 따로 찍힌 "B"(112, 같은 상태)가 된다
  const { m, c2, ends } = await probeCase(" /Nope 10 Tf");
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, ends), { ok: false, line: 0 });
});

test("원점: 줄 뒤에서 펜이 옮겨지면 실패(상태는 그대로여도)", async () => {
  const { m, c2, ends } = await probeCase(" [100] TJ");
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, ends), { ok: false, line: 0 });
});

test("줄 끝 바로 뒤가 ET 면 원점은 보지 않고(글자 행렬·펜은 ET 에서 버려진다) 상태는 본다", async () => {
  const pen = await probeCase(" [100] TJ", "");
  assert.deepEqual(checkLineEnds(pen.m.content, pen.c2, pen.m.read, pen.m.deps.res, pen.ends), { ok: true });
  const tlm = await probeCase(" 5 0 Td", "");
  assert.deepEqual(checkLineEnds(tlm.m.content, tlm.c2, tlm.m.read, tlm.m.deps.res, tlm.ends), { ok: true });
  const size = await probeCase(" /F1 12 Tf", "");
  assert.deepEqual(checkLineEnds(size.m.content, size.c2, size.m.read, size.m.deps.res, size.ends), { ok: false, line: 0 });
});

// ── 과제 12a: 형제 q/Q 블록 줄은 줄 끝 블록을 닫는 Q 뒤(바깥 상태)도 본다 — 깊이 −1 에 끼운 명령은 줄 끝 블록 안에서는 보이지 않는다 ──

const SIBLING = "q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q 0 g BT /F1 10 Tf 106 700 Td (B) Tj ET Q 0 0 m 10 10 l S";

test("형제 블록: 깊이 −1 에서 바깥 상태를 바꾼 C2 는 줄 끝 블록 안 상태가 같아도 실패(바깥 시험용 찍기), 바꾸지 않으면 통과", async () => {
  const m = await modelOf(await lineDoc([SIBLING], fonts));
  assert.equal(m.lines.length, 1);
  const at = SIBLING.indexOf("Q q") + 1;
  const leak = insert(at, " 1 0 0 rg");
  const c2 = latin(`${SIBLING.slice(0, at)} 1 0 0 rg${SIBLING.slice(at)}`);
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, [{ line: 0, last: 1, patches: [leak], outer: true }]), { ok: false, line: 0 });
  // 바깥을 보지 않으면(outer 없음) 줄 끝 블록 안 상태만 보아 지나간다 — 바깥 시험이 홀로 지키는 꼴
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, [{ line: 0, last: 1, patches: [leak] }]), { ok: true });
  // 블록 안(깊이 0)에서만 바꾸고 되돌리면 통과
  const inner = SIBLING.indexOf("(B) Tj") + "(B) Tj".length;
  const ok = latin(`${SIBLING.slice(0, inner)} 1 0 0 rg 0 g${SIBLING.slice(inner)}`);
  assert.deepEqual(checkLineEnds(m.content, ok, m.read, m.deps.res, [{ line: 0, last: 1, patches: [insert(inner, " 1 0 0 rg 0 g")], outer: true }]), { ok: true });
});

test("형제 블록: 바깥 시험은 줄 끝 블록을 닫는 Q 뒤다 — 줄 뒤 블록 안의 중첩 q/Q 의 Q 뒤가 아니다", async () => {
  const content = "q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q 0 g BT /F1 10 Tf 106 700 Td (B) Tj ET q 0 0 m 1 1 l S Q Q 0 0 m 10 10 l S";
  const m = await modelOf(await lineDoc([content], fonts));
  const at = content.indexOf("Q q") + 1;
  const c2 = latin(`${content.slice(0, at)} 1 0 0 rg${content.slice(at)}`);
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, [{ line: 0, last: 1, patches: [insert(at, " 1 0 0 rg")], outer: true }]), { ok: false, line: 0 });
});

test("형제 블록: 끝 글자 찍기 바로 뒤가 닫는 Q 인 꼴(BT 안 q/Q — `(B) Tj Q`)도 그 Q 뒤를 본다", async () => {
  const content = "BT /F1 10 Tf 100 700 Td q (A) Tj Q q 0 g 6 0 Td (B) Tj Q ET 0 0 m 10 10 l S";
  const m = await modelOf(await lineDoc([content], fonts));
  assert.equal(m.lines.length, 1);
  const at = content.indexOf("Q q") + 1;
  const c2 = latin(`${content.slice(0, at)} 1 0 0 rg${content.slice(at)}`);
  assert.deepEqual(checkLineEnds(m.content, c2, m.read, m.deps.res, [{ line: 0, last: 1, patches: [insert(at, " 1 0 0 rg")], outer: true }]), { ok: false, line: 0 });
  assert.deepEqual(checkLineEnds(m.content, m.content, m.read, m.deps.res, [{ line: 0, last: 1, patches: [], outer: true }]), { ok: true });
});
