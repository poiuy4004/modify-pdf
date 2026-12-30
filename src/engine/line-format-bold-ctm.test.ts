// 굵게의 블록 CTM 조건과 계획 시간(과제 12a 수정 1 — 검토 I1·I2).
// I1: 줄 글자 찍기마다 CTMᵢ·CTM₀⁻¹ 가 닮음 변환(균등 배율·회전·반사)이 아니면 굵게는 format-mode — 사용자 공간의 둥근 펜이 비균등·기울임 CTM
// 에서 블록마다 다른 타원이 되어 w 하나로 맞출 수 없다. 색은 그대로 받는다.
// I2: 줄 안 패치 찾기가 범위 명령 수에 선형이다(글자 없는 블록이 많아도) — 훑은 원소 수로 본다(수정 2 — 시간 비율은 부하에 흔들렸다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { scanSpan } from "./line-format-span.ts";
import { planFormat } from "./line-format-plan.ts";
import { applyPatches } from "./line-patch.ts";
import { fmt } from "./content-ops.ts";
import { BOLD_STROKE_EM } from "./line-limits.ts";
import type { PageModel } from "./line-apply.ts";
import type { LineFormat } from "../core/line-format.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const raw = async (content: string): Promise<PageModel> => modelOf(await lineDoc([content], fonts));

function plan(m: PageModel, format: LineFormat) {
  const l = m.lines[0]!;
  const sp = scanSpan(m.content, m.read, l.first, l.last, { color: format.color !== undefined, bold: format.bold === true, size: false });
  assert.ok(sp.ok, "범위를 받아야 한다");
  return planFormat({ content: m.content, read: m.read, span: sp.span, format, kindOf: (n) => m.deps.res.colorSpaceKind(n) });
}

/** 두 블록 줄: 앞 블록은 cm 없이 Tm 10, 뒤 블록은 cm 과 그것을 되돌리는 Tm(보이는 글자 모양이 같다) */
const twoBlocks = (cm: string, tm: string) =>
  `q BT 10 0 0 10 100 700 Tm /F1 1 Tf (AB) Tj ET Q q ${cm} cm BT ${tm} Tm /F1 1 Tf (C) Tj ET Q`;

test("I1: 블록 CTM 이 비균등이면 굵게는 format-mode, 색은 받는다", async () => {
  const m = await raw(twoBlocks("0.5 0 0 0.25 112 700", "20 0 0 40 0 0"));
  assert.equal(m.lines.length, 1);
  assert.deepEqual(plan(m, { bold: true }), { ok: false, reason: "format-mode" });
  assert.equal(plan(m, { color: "#ff0000" }).ok, true);
});

test("I1: 블록 CTM 이 기울임이면 굵게는 format-mode(PDF.js 는 같게 그리지만 다른 렌더러는 확인하지 못했다)", async () => {
  const m = await raw(twoBlocks("0.25 0 0.25 0.25 112 700", "40 0 -40 40 0 0"));
  assert.equal(m.lines.length, 1);
  assert.deepEqual(plan(m, { bold: true }), { ok: false, reason: "format-mode" });
  assert.equal(plan(m, { color: "#ff0000" }).ok, true);
});

test("I1: 균등 배율·회전·반사인 블록 CTM 은 굵게를 받는다", async () => {
  const c = Math.cos(Math.PI / 6) * 0.5, s = Math.sin(Math.PI / 6) * 0.5;
  for (const [cm, tm] of [
    ["0.5 0 0 0.5 112 700", "20 0 0 20 0 0"], // 균등
    [`${c} ${s} ${-s} ${c} 112 700`, `${20 * Math.cos(Math.PI / 6)} ${-20 * Math.sin(Math.PI / 6)} ${20 * Math.sin(Math.PI / 6)} ${20 * Math.cos(Math.PI / 6)} 0 0`], // 회전(Tm 이 되돌림)
    ["0.5 0 0 -0.5 112 700", "20 0 0 -20 0 0"], // 반사(위아래 뒤집기를 Tm 이 되돌림)
  ] as const) {
    const m = await raw(twoBlocks(cm, tm));
    assert.equal(m.lines.length, 1, cm);
    assert.equal(plan(m, { bold: true }).ok, true, cm);
  }
});

/** 배열의 원소 읽기(숫자 열쇠)를 세는 감싸개 — 계획이 훑은 원소 수(시간이 아니라 결정적인 셈 — 과제 12a 수정 2, 재검토 I3) */
function counted<T extends object>(arr: readonly T[], tally: { n: number }): readonly T[] {
  return new Proxy(arr, { get: (t, k, r) => { if (typeof k === "string" && /^\d+$/.test(k)) tally.n++; return Reflect.get(t, k, r); } });
}
/** 굵게 계획이 범위 명령·줄 글자·찍기 목록에서 읽은 원소 수 */
async function readsFor(content: string): Promise<number> {
  const m = await raw(content);
  assert.equal(m.lines.length, 1);
  const l = m.lines[0]!;
  const sp = scanSpan(m.content, m.read, l.first, l.last, { color: false, bold: true, size: false });
  assert.ok(sp.ok);
  const tally = { n: 0 };
  const read = { ...m.read, glyphs: counted(m.read.glyphs, tally), shows: counted(m.read.shows, tally) };
  const span = { ...sp.span, ops: counted(sp.span.ops, tally) };
  assert.equal(planFormat({ content: m.content, read, span, format: { bold: true }, kindOf: () => "other" }).ok, true);
  return tally.n;
}

test("I2: 굵게 계획이 훑는 원소 수는 블록 수에 선형이다 — 글자 없는 블록, 글자 있는 블록(n 배 → 약 n 배)", async () => {
  const empty = (n: number) => `q BT /F1 10 Tf 100 700 Td (A) Tj ET${" Q q BT ET".repeat(n)} Q q BT /F1 10 Tf 106 700 Td (B) Tj ET Q`;
  const full = (n: number) => Array.from({ length: n }, (_, k) => `q BT /F1 10 Tf ${100 + 6 * k} 700 Td (A) Tj ET Q`).join(" ");
  for (const [name, make] of [["글자 없는 블록", empty], ["글자 있는 블록", full]] as const) {
    const [r1, r2, r4] = [await readsFor(make(500)), await readsFor(make(1000)), await readsFor(make(2000))];
    // 선형이면 비율 약 2·4(상수 몫 때문에 조금 작다), 제곱이면 약 4·16
    assert.ok(r2 / r1 < 2.2 && r4 / r1 < 4.4, `${name}: ${r1}·${r2}·${r4}`);
  }
});

test("I2: 글자 찾기는 명령 바로 뒤에 붙어 시작하는 찍기(`Tf(B) Tj` — 사이 공백 없음)도 그 명령 뒤 글자로 본다", async () => {
  const m = await raw("BT /F1 10 Tf 100 700 Td (A) Tj /F1 12 Tf(B) Tj ET");
  const r = plan(m, { bold: true });
  assert.ok(r.ok);
  assert.match(textOf(applyPatches(m.content, r.patches)), new RegExp(`/F1 12 Tf ${fmt(BOLD_STROKE_EM * 12)} w\\(B\\) Tj`));
});

test("I1: 견주는 곱은 CTMᵢ·CTM₀⁻¹ — 모든 블록이 같이 받는 바깥 cm 이 비균등이고 블록끼리 회전으로만 다르면 받는다(차례를 뒤집으면 거절된다)", async () => {
  // 바깥 S = 1×0.5(비균등), 뒤 블록 cm R(30°), 그 블록 Tm = 10·R⁻¹(원점은 R⁻¹ 로 옮김) — 글자는 앞 블록과 같은 방향·크기로 한 줄
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const [x, y] = [112 * c + 1400 * s, -112 * s + 1400 * c];
  const content = `1 0 0 0.5 0 0 cm q BT 10 0 0 10 100 1400 Tm /F1 1 Tf (AB) Tj ET Q q ${c} ${s} ${-s} ${c} 0 0 cm BT ${10 * c} ${-10 * s} ${10 * s} ${10 * c} ${x} ${y} Tm /F1 1 Tf (C) Tj ET Q`;
  const m = await raw(content);
  assert.equal(m.lines.length, 1);
  assert.equal(plan(m, { bold: true }).ok, true);
});

test("I1: 블록 CTM 이 영 행렬이면(그 글자는 그려지지 않는다) 굵게는 format-mode", async () => {
  const m = await raw("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q 0 0 0 0 112 700 cm BT /F1 10 Tf 0 0 Td (C) Tj ET Q");
  const line = m.lines.find((l) => l.text.includes("C"));
  assert.ok(line !== undefined);
  const sp = scanSpan(m.content, m.read, line.first, line.last, { color: false, bold: true, size: false });
  assert.ok(sp.ok);
  if (line.first !== line.last && m.read.glyphs.slice(line.first, line.last + 1).some((g) => m.read.shows[g.show]!.ctm[0] === 0)) {
    assert.deepEqual(planFormat({ content: m.content, read: m.read, span: sp.span, format: { bold: true }, kindOf: () => "other" }), { ok: false, reason: "format-mode" });
  } else assert.fail(`영 행렬 글자가 줄에 묶이지 않음: ${JSON.stringify(m.lines.map((l) => l.text))}`);
});
