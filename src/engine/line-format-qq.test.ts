// 서식 단계의 형제 q/Q 블록·균형 q/Q(4단계 B 과제 12a — 조정자 판정 (가)): 받아지고 줄 밖은 그대로인지, 확인 그물이 틀린 꼴을 모두 거절하는지,
// PDF.js 가 같은 결과를 그리는지. 시험 문서는 손으로 만든다 — 글 조각마다 `q {a} 0 0 {a} x y cm BT {s} 0 0 {s} 0 0 Tm /F 1 Tf (…) Tj ET Q` 로
// 찍는 생성기(표본의 Quartz 꼴 — 표본 파일은 저장소에 넣지 않는다)를 줄여 옮긴 것.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relayoutLine, type PageModel } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import { planFormat } from "./line-format-plan.ts";
import { applyPatches, type Patch } from "./line-patch.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { pdfjsFills, pdfjsStrokes } from "./test-support/pdfjs-ops.ts";
import type { LineFormat } from "../core/line-format.ts";
import { BOLD_STROKE_EM } from "./line-limits.ts";
import { fmt } from "./content-ops.ts";
import type { PDFDocument } from "@cantoo/pdf-lib";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
const RED: LineFormat = { color: "#ff0000" };
const BOLD: LineFormat = { bold: true };
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCD) Tj ET";
const latin = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Quartz 꼴 글 조각: CTM 배율 a 로 줄인 공간에 Tm 배율 s·Tf 1 로 찍는다(보이는 크기 a·s) */
const piece = (x: number, y: number, text: string, a = 0.25, s = 40, extra = "") => `q ${a} 0 0 ${a} ${x} ${y} cm ${extra}BT ${s} 0 0 ${s} 0 0 Tm /F1 1 Tf (${text}) Tj ET Q`;
/** 글 조각 셋이 한 줄(보이는 크기 10 — 글자 폭 6)인 줄 "AB CD"·"ABCD" 와 아래 줄 */
const QUARTZ = `${piece(100, 700, "AB")} ${piece(112, 700, "CD")} ${piece(100, 680, "ABCD")} ${PRINTED}`;

const edit = (m: PageModel, line: number, format: LineFormat) => ({ line, print: m.lines[line]!.print, text: m.lines[line]!.text, format });
const lineOf = (m: PageModel, y: number) => m.lines.findIndex((l) => Math.abs(m.read.glyphs[l.first]!.y - y) < 0.01);

/** 받아졌고 합성 = C2, 줄 밖 글자의 원점·상태가 그대로 */
function accepted(m: PageModel, edits: ReturnType<typeof edit>[]) {
  const r = applyLineFormats(m, edits, relayoutLine);
  assert.ok(r.outcomes.every((o) => o.ok), JSON.stringify(r.outcomes));
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  const inLine = new Set(edits.flatMap((e) => { const l = m.lines[e.line]!; return Array.from({ length: l.last - l.first + 1 }, (_, k) => l.first + k); }));
  for (let k = 0; k < m.read.glyphs.length; k++) {
    if (inLine.has(k)) continue;
    const was = m.read.glyphs[k]!, now = r.after.glyphs[k]!;
    assert.deepEqual([now.x, now.y, now.state, now.paint], [was.x, was.y, was.state, was.paint], `줄 밖 글자 ${k}`);
  }
  return r;
}
/** 저장한 문서 */
function saved(doc: PDFDocument, patches: readonly Patch[]): PDFDocument {
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, patches);
  return doc;
}

test("형제 블록(Quartz 꼴) 줄의 색: 받고, 줄 글자 모두 새 색, 줄 밖 그대로, PDF.js 도 그 줄 찍기만 새 색", async () => {
  const doc = await lineDoc([QUARTZ], fonts);
  const m = await modelOf(doc);
  const line = lineOf(m, 700);
  assert.equal(m.lines[line]!.text.replace(/ /g, ""), "ABCD");
  const r = accepted(m, [edit(m, line, RED)]);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false }]);
  const l = m.lines[line]!;
  for (let k = l.first; k <= l.last; k++) assert.equal(r.after.glyphs[k]!.state.fill, "DeviceRGB|rg 1 0 0");
  assert.match(textOf(r.content), /Q q 1 0 0 rg 0\.25 0 0 0\.25 112 700 cm/);
  assert.deepEqual(await pdfjsFills(saved(doc, r.patches)), ["#ff0000", "#ff0000", "#000000", "#000000"]);
});

test("형제 블록 줄의 굵게: 블록마다 CTM 이 달라도 w 는 글자 행렬로 셈하고, PDF.js 도 블록마다 같은 w·모드 2 로 그린다", async () => {
  // 둘째 조각은 CTM 배율 0.5·Tm 20(보이는 크기 같은 10)
  const content = `${piece(100, 700, "AB")} ${piece(112, 700, "CD", 0.5, 20)} ${PRINTED}`;
  const doc = await lineDoc([content], fonts);
  const m = await modelOf(doc);
  const r = accepted(m, [edit(m, 0, BOLD)]);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => [g.state.mode, g.paint.width]), [[2, fmt(BOLD_STROKE_EM * 40)], [2, fmt(BOLD_STROKE_EM * 40)], [2, fmt(BOLD_STROKE_EM * 20)], [2, fmt(BOLD_STROKE_EM * 20)]]);
  assert.deepEqual(await pdfjsStrokes(saved(doc, r.patches)), [[2, BOLD_STROKE_EM * 40, "#000000"], [2, BOLD_STROKE_EM * 20, "#000000"], [0, 1, "#000000"]]);
});

test("형제 블록 여럿·블록 안 원본 색·cm 없는 블록, 색+굵게: 받고 줄 글자는 모두 새 색·굵게", async () => {
  const content = `q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q 0 1 0 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q ${piece(112, 700, "C")} q BT /F1 10 Tf 118 700 Td (D) Tj ET Q ${PRINTED}`;
  const doc = await lineDoc([content], fonts);
  const m = await modelOf(doc);
  const r = accepted(m, [edit(m, 0, { color: "#0000ff", bold: true })]);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => [g.state.fill, g.paint.stroke, g.state.mode]), Array(4).fill(["DeviceRGB|rg 0 0 1", "DeviceRGB|RG 0 0 1", 2]));
  assert.deepEqual((await pdfjsFills(saved(doc, r.patches))).slice(0, 4), ["#0000ff", "#0000ff", "#0000ff", "#0000ff"]);
});

test("줄이 블록 중간에서 끝나고 같은 BT 에 다음 줄이 있으면: 다음 줄은 그대로(되적기가 블록 안), 그 줄도 따로 서식을 받는다", async () => {
  const content = `q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q BT /F1 10 Tf 106 700 Td (B) Tj 0 -20 Td (CD) Tj ET Q ${PRINTED}`;
  const m = await modelOf(await lineDoc([content], fonts));
  const first = lineOf(m, 700), next = lineOf(m, 680);
  accepted(m, [edit(m, first, RED)]);
  accepted(m, [edit(m, first, RED), edit(m, next, BOLD)]);
});

test("줄이 쪽의 마지막 글자이고 줄 끝 블록 뒤에 경로만 있어도 받는다(되적기는 블록 안, 닫는 Q 뒤 바깥 상태는 원본 그대로)", async () => {
  const content = `${PRINTED} 0 1 0 RG 2 w q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q BT /F1 10 Tf 106 700 Td (B) Tj ET Q 0 0 m 300 300 l S`;
  const m = await modelOf(await lineDoc([content], fonts));
  const line = lineOf(m, 700);
  accepted(m, [edit(m, line, RED)]);
  accepted(m, [edit(m, line, BOLD)]);
});

test("균형 q/Q 줄: 받고 블록 안 원본 색 뒤에 새 색", async () => {
  const content = `BT /F1 10 Tf 100 700 Td (A) Tj ET q 0 0 1 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET ${PRINTED}`;
  const doc = await lineDoc([content], fonts);
  const m = await modelOf(doc);
  const r = accepted(m, [edit(m, 0, RED), edit(m, 1, BOLD)]);
  assert.deepEqual((await pdfjsFills(saved(doc, r.patches))).slice(0, 3), ["#ff0000", "#ff0000", "#ff0000"]);
});

test("거절: 다른 걸침 꼴은 색·굵게 format-ops, 형제 블록 줄의 크기는 format-ops", async () => {
  const down = `q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET ${PRINTED}`;
  const up = `BT /F1 10 Tf 100 700 Td (AB) Tj ET q BT /F1 10 Tf 112 700 Td (C) Tj ET Q ${PRINTED}`;
  const deep = `q q BT /F1 10 Tf 100 700 Td (A) Tj ET Q Q q q BT /F1 10 Tf 106 700 Td (BC) Tj ET Q Q ${PRINTED}`;
  for (const content of [down, up, deep]) {
    const m = await modelOf(await lineDoc([content], fonts));
    for (const f of [RED, BOLD]) assert.deepEqual(applyLineFormats(m, [edit(m, 0, f)], relayoutLine).outcomes, [{ ok: false, reason: "format-ops" }], content);
  }
  const m = await modelOf(await lineDoc([QUARTZ], fonts));
  assert.deepEqual(applyLineFormats(m, [edit(m, lineOf(m, 700), { scale: 1.5 })], relayoutLine).outcomes, [{ ok: false, reason: "format-ops" }]);
});

// ── 확인 그물: 형제 블록의 틀린 계획은 모두 format-check ──

/** 계획의 패치를 고치는 계획 */
const mutated = (change: (patches: Patch[], content: string) => Patch[]): typeof planFormat => (input) => {
  const r = planFormat(input);
  return r.ok ? { ...r, patches: change([...r.patches], textOf(input.content)).sort((a, b) => a.start - b.start || a.end - b.end) } : r;
};
/** 자리 at 의 끼워 넣기(원문 text 가 든)를 뺀다 */
const dropAt = (at: (content: string) => number, text: string) => mutated((ps, c) => ps.filter((p) => !(p.start === at(c) && textOf(p.bytes).includes(text))));

test("변이: 다시 들어가는 q 뒤 다시 적기 빼기·깊이 −1 에 끼우기·블록 안 다시 적기 빼기·굵게 w 를 CTM 으로 셈하기 → 모두 format-check", async () => {
  // 줄은 쪽 마지막 글자(뒤에 경로만) — ⑤ 가 볼 줄 밖 글자가 줄 뒤에 없어 줄 끝 확인이 홀로 지키는 자리까지 본다
  // 둘째 조각(C)은 CTM 배율 0.5·원본 색 없음, 셋째(D)는 블록 안 원본 색, 블록 사이 깊이 −1 에 원본 색
  const content = `${PRINTED} ${piece(100, 700, "AB")} 0 0 1 rg ${piece(112, 700, "C", 0.5, 20)} q 0 1 0 rg ${piece(118, 700, "D").slice(2)} 0 0 m 300 300 l S`;
  const m = await modelOf(await lineDoc([content], fonts));
  const line = lineOf(m, 700);
  const check = (f: LineFormat, plan: typeof planFormat) => applyLineFormats(m, [edit(m, line, f)], relayoutLine, { plan }).outcomes;
  assert.equal(applyLineFormats(m, [edit(m, line, RED)], relayoutLine).outcomes[0]!.ok, true);
  assert.equal(applyLineFormats(m, [edit(m, line, BOLD)], relayoutLine).outcomes[0]!.ok, true);
  const reentry = (c: string) => c.indexOf(" 0 0 1 rg q") + " 0 0 1 rg q".length;
  const inner = (c: string) => c.indexOf("q 0 1 0 rg") + "q 0 1 0 rg".length;
  const outer = (c: string) => c.indexOf(" 0 0 1 rg q") + " 0 0 1 rg".length;
  const FAIL = [{ ok: false, reason: "format-check" }];
  assert.deepEqual(check(RED, dropAt(reentry, "1 0 0 rg")), FAIL, "q 뒤 다시 적기 빼기(색)");
  assert.deepEqual(check(BOLD, dropAt(reentry, "Tr")), FAIL, "q 뒤 다시 적기 빼기(굵게)");
  assert.deepEqual(check(RED, dropAt(inner, "1 0 0 rg")), FAIL, "블록 안 다시 적기 빼기");
  assert.deepEqual(check(RED, mutated((ps, c) => [...ps, { start: outer(c), end: outer(c), bytes: latin(" 1 0 0 rg") }])), FAIL, "깊이 −1 에 끼우기(색)");
  assert.deepEqual(check(BOLD, mutated((ps, c) => [...ps, { start: outer(c), end: outer(c), bytes: latin(" 3 w") }])), FAIL, "깊이 −1 에 끼우기(굵게)");
  const half = fmt(BOLD_STROKE_EM * 20), withCtm = fmt(BOLD_STROKE_EM * 20 * 0.5);
  assert.deepEqual(check(BOLD, mutated((ps) => ps.map((p) => ({ ...p, bytes: latin(textOf(p.bytes).replace(`${half} w`, `${withCtm} w`)) })))), FAIL, "굵게 w 를 CTM 배율까지 넣어 셈하기");
});

test("형제 블록 줄의 색, 모든 글자 채움+획(모드 2 를 블록 바깥에서 정함): 받고 획 색도 새 색, 블록마다 모드가 섞이면 format-mode", async () => {
  const blocks = "q 0 G 0 g BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q 0 G 0 g BT /F1 10 Tf 112 700 Td (C) Tj ET Q";
  const doc = await lineDoc([`BT 2 Tr ET ${blocks} BT 0 Tr ET ${PRINTED}`], fonts);
  const m = await modelOf(doc);
  const r = accepted(m, [edit(m, 0, RED)]);
  assert.deepEqual(r.after.glyphs.slice(0, 3).map((g) => g.paint.stroke), Array(3).fill("DeviceRGB|RG 1 0 0"));
  assert.deepEqual((await pdfjsStrokes(saved(doc, r.patches))).slice(0, 2).map((s) => s[2]), ["#ff0000", "#ff0000"]);
  const mixed = await modelOf(await lineDoc([`${blocks.replace("Tf 100", "Tf 2 Tr 100")} ${PRINTED}`], fonts));
  assert.deepEqual(applyLineFormats(mixed, [edit(mixed, 0, RED)], relayoutLine).outcomes, [{ ok: false, reason: "format-mode" }]);
});
