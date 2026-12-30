// 서식 단계(4단계 B 과제 3 — 계획 D4·D10 ⑦·규칙 6): 글 단계(applyLineEdits) 뒤에 색을 끼워 넣고, 확인하고, 두 단계 패치를 합성한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyPatches, composePatches } from "./line-patch.ts";
import { planFormat } from "./line-format-plan.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import type { LineFormat } from "../core/line-format.ts";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfjsFills, pdfjsStrokes } from "./test-support/pdfjs-ops.ts";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { BOLD_STROKE_EM } from "./line-limits.ts";
import { fmt } from "./content-ops.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
/** 찍힌 글자 집합에 A·B·C·D 를 넣는 줄(편집 대상이 아니다) */
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCD) Tj ET";
const TWO = `BT /F1 10 Tf 100 700 Td (AB) Tj ET BT /F1 10 Tf 100 600 Td (CD) Tj ET ${PRINTED}`;
const RED: LineFormat = { color: "#ff0000" };
const edit = (m: PageModel, line: number, text: string, format?: LineFormat) => ({ line, print: m.lines[line]!.print, text, ...(format !== undefined ? { format } : {}) });
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 설치본 PDF.js 의 글자층(getTextContent)에서 글마다의 x(그 글이 여럿이면 처음 것) — 화면 = 저장의 자리 대조 */
async function pdfjsTextX(doc: PDFDocument): Promise<Map<string, number>> {
  const task = getDocument({ data: await doc.save({ useObjectStreams: false }), verbosity: 0 });
  const pdf = await task.promise;
  try {
    const content = await (await pdf.getPage(1)).getTextContent();
    const out = new Map<string, number>();
    for (const item of content.items) if ("str" in item && item.str.trim() !== "" && !out.has(item.str.trim())) out.set(item.str.trim(), item.transform[4] as number);
    return out;
  } finally {
    await task.destroy();
  }
}

test("서식 없는 편집 목록은 applyLineEdits 와 같은 결과(ranges 없음)", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const edits = [edit(m, 0, "AC")];
  const r = applyLineFormats(m, edits, relayoutLine);
  assert.deepEqual(r, applyLineEdits(m, edits, relayoutLine));
  assert.equal(r.ranges, undefined);
});

test("색만 바꾼 편집: unchanged false, 갈래 [], 다른 줄 원점·채움 그대로, 합성 패치를 원본에 적용 = C2", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "AB", RED)], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false }]);
  assert.equal(textOf(r.content), textOf(m.content).replace("Td (AB) Tj ET", "Td 1 0 0 rg (AB) Tj 0 g ET"));
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  const [a, b, c, d] = r.after.glyphs;
  assert.equal(a!.state.fill, "DeviceRGB|rg 1 0 0");
  assert.equal(b!.state.fill, "DeviceRGB|rg 1 0 0");
  for (const [k, g] of [[2, c], [3, d]] as const) {
    assert.equal(g!.state.fill, "DeviceGray|g 0");
    assert.deepEqual([g!.x, g!.y], [m.read.glyphs[k]!.x, m.read.glyphs[k]!.y]);
  }
  assert.deepEqual([...r.ranges!], [[0, [0, 1]]]);
});

test("글도 바꾸고 색도 바꾼 편집: 새 글자까지 색이 걸리고, 합성 패치 = 두 단계", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "ABCD", RED), edit(m, 1, "CB")], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(r.outcomes[1]!.ok, true);
  const o = r.outcomes[0]!;
  assert.ok(o.ok);
  assert.equal(o.unchanged, false);
  assert.deepEqual(o.verdict.tags, ["shifted"]); // 글 갈래 ∪ 서식 갈래(색은 없음)
  const glyphs = r.after.glyphs;
  assert.deepEqual(glyphs.slice(0, 4).map((g) => [g.text, g.state.fill]), ["A", "B", "C", "D"].map((t) => [t, "DeviceRGB|rg 1 0 0"]));
  assert.deepEqual(glyphs.slice(4, 6).map((g) => [g.text, g.state.fill]), [["C", "DeviceGray|g 0"], ["B", "DeviceGray|g 0"]]);
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  assert.deepEqual([...r.ranges!].sort((x, y) => x[0] - y[0]), [[0, [0, 3]], [1, [4, 5]]]);
});

test("서식이 거절된 편집은 글도 거절되고 다른 편집은 받아진다", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td 1 Tr (AB) Tj 0 Tr ET BT /F1 10 Tf 100 600 Td (CD) Tj ET ${PRINTED}`], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "AC", RED), edit(m, 1, "CB", RED)], relayoutLine);
  assert.deepEqual(r.outcomes[0], { ok: false, reason: "format-mode" });
  assert.deepEqual(r.outcomes[1], { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  assert.equal(r.after.glyphs[0]!.text, "A");
  assert.equal(r.after.glyphs[1]!.text, "B"); // 줄 0 의 글 편집도 빠졌다
  assert.equal(r.after.glyphs[3]!.text, "B");
  assert.equal(r.after.glyphs[2]!.state.fill, "DeviceRGB|rg 1 0 0");
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  assert.deepEqual([...r.ranges!], [[1, [2, 3]]]);
});

test("합성 대조(⑦)가 어긋나면 그 쪽의 서식 편집 모두 format-check, 서식 없는 편집은 받아진다", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const wrong: typeof composePatches = (src, first) => [...first]; // 서식 패치를 잃는 합성
  const r = applyLineFormats(m, [edit(m, 0, "AC", RED), edit(m, 1, "CB")], relayoutLine, { compose: wrong });
  assert.deepEqual(r.outcomes[0], { ok: false, reason: "format-check" });
  assert.equal(r.outcomes[1]!.ok, true);
  const textOnly = applyLineEdits(m, [edit(m, 1, "CB")], relayoutLine);
  assert.equal(textOf(r.content), textOf(textOnly.content)); // 서식 없는 결과로 돌아간다
  assert.deepEqual(r.patches, textOnly.patches);
  // 합성이 던져도 같다
  const throws: typeof composePatches = () => {
    throw new RangeError("x");
  };
  assert.deepEqual(applyLineFormats(m, [edit(m, 0, "AB", RED)], relayoutLine, { compose: throws }).outcomes, [{ ok: false, reason: "format-check" }]);
});

test("부분 스트림 끝에 있는 줄의 색: 줄 뒤 되적기가 부분 이음 바이트 경계에 들어가도 writePageContent 가 받고 결과가 같다", async () => {
  const doc = await lineDoc([["BT /F1 10 Tf 100 700 Td (AB) Tj", `ET BT /F1 10 Tf 100 600 Td (CD) Tj ET ${PRINTED}`]], fonts);
  const m = await modelOf(doc);
  const leaf = doc.getPage(0).node;
  const before = readPageContent(doc.context, leaf)!;
  assert.equal(before.parts.length, 2);
  const tail = m.read.shows[0]!.end;
  assert.equal(tail, before.parts[0]!.end); // 줄 0 의 찍기 명령이 첫 부분의 끝에서 끝난다
  const r = applyLineFormats(m, [edit(m, 0, "AC", RED), edit(m, 1, "DC", { color: "#0000ff" })], relayoutLine);
  assert.ok(r.outcomes.every((o) => o.ok));
  writePageContent(doc.context, leaf, before, r.patches);
  const again = readPageContent(doc.context, leaf)!;
  assert.equal(textOf(again.bytes), textOf(r.content));
  assert.match(textOf(r.content), /\(AC\) Tj 0 g\n/);
  // PDF.js 로 그려도 서식 줄만 새 색이고 뒤 줄은 원래 색(초기 검정 — PDF.js 는 색 명령 전에는 setFillRGBColor 를 싣지 않는다)
  assert.deepEqual(await pdfjsFills(doc), ["#ff0000", "#0000ff", "#000000"]);
});

test("확인(①~⑥)에 걸린 서식 편집은 format-check, 다른 편집은 그대로 받아진다", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  // 줄 0 의 되적기(마지막 패치)를 잃는 계획 — 줄 밖 글자의 색이 바뀌어 ⑤ 가 잡는다
  const leaky: typeof planFormat = (input) => {
    const r = planFormat(input);
    return r.ok && input.span.line === 0 ? { ...r, patches: r.patches.slice(0, -1) } : r;
  };
  const r = applyLineFormats(m, [edit(m, 0, "AC", RED), edit(m, 1, "CB")], relayoutLine, { plan: leaky });
  assert.deepEqual(r.outcomes[0], { ok: false, reason: "format-check" });
  assert.equal(r.outcomes[1]!.ok, true);
  assert.equal(textOf(r.content), textOf(applyLineEdits(m, [edit(m, 1, "CB")], relayoutLine).content));
});

test("앞 줄의 서식 패치와 겹치는 서식 패치는 conflict", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  // 줄 1 의 계획에 줄 0 의 앞 끼워 넣기(찍기 명령 시작 자리)를 덮는 패치를 더한다
  const clash: typeof planFormat = (input) => {
    const r = planFormat(input);
    if (!r.ok || input.span.line !== 1) return r;
    const s0 = input.read.shows[input.read.glyphs[0]!.show]!;
    return { ...r, patches: [...r.patches, { start: s0.start - 1, end: s0.start + 1, bytes: new Uint8Array() }] };
  };
  const r = applyLineFormats(m, [edit(m, 0, "AB", RED), edit(m, 1, "CD", RED)], relayoutLine, { plan: clash });
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(r.outcomes[1], { ok: false, reason: "conflict" });
});

test("C2 를 다시 읽지 못하면 그 서식 편집은 format-check", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  // 닫히지 않은 문자열을 끼우는 계획 — 다시 읽기가 문법 오류로 끝난다
  const broken: typeof planFormat = (input) => {
    const r = planFormat(input);
    return r.ok ? { ...r, patches: [...r.patches, { start: input.span.end, end: input.span.end, bytes: Uint8Array.of(0x28) }] } : r;
  };
  const r = applyLineFormats(m, [edit(m, 0, "AC", RED), edit(m, 1, "CB")], relayoutLine, { plan: broken });
  assert.deepEqual(r.outcomes[0], { ok: false, reason: "format-check" });
  assert.equal(r.outcomes[1]!.ok, true);
});

test("한 TJ 를 나눠 쓰는 두 줄에 모두 색: 가른 자리가 이어져도 확인을 통과하고 PDF.js 도 같은 색으로 그린다", async () => {
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET ${PRINTED}`], fonts);
  const m = await modelOf(doc);
  assert.equal(m.lines.length, 3);
  const r = applyLineFormats(m, [edit(m, 0, "AB", RED), edit(m, 1, "CD", { color: "#0000ff" })], relayoutLine);
  assert.ok(r.outcomes.every((o) => o.ok));
  assert.match(textOf(r.content), /1 0 0 rg \[\(AB\)\] TJ 0 g \[ -30000 \] TJ 0 0 1 rg \[\(CD\)\] TJ 0 g ET/);
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  // 둘째 showText 는 글자 없이 펜만 옮기는 `[ -30000 ] TJ`(두 줄 사이 — 원래 색으로 되돌린 자리)
  assert.deepEqual(await pdfjsFills(doc), ["#ff0000", "#000000", "#0000ff", "#000000"]);
});

test("굵게 편집: 갈래 [\"bold\"], 다른 줄의 paint·원점 그대로, 글이 원본과 같아도 unchanged false, PDF.js 도 그 줄만 획을 더해 그린다", async () => {
  const doc = await lineDoc([TWO], fonts);
  const m = await modelOf(doc);
  const r = applyLineFormats(m, [edit(m, 0, "AB", { bold: true })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["bold"], erased: 0, overflow: false }, unchanged: false }]);
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  const [a, b] = r.after.glyphs;
  for (const g of [a, b]) assert.deepEqual([g!.state.mode, g!.paint.width, g!.paint.join, g!.paint.stroke], [2, fmt(BOLD_STROKE_EM * 10), "1", "DeviceGray|G 0"]);
  for (let k = 2; k < m.read.glyphs.length; k++) {
    const was = m.read.glyphs[k]!, now = r.after.glyphs[k]!;
    assert.deepEqual(now.paint, was.paint);
    assert.equal(now.state.mode, was.state.mode);
    assert.deepEqual([now.x, now.y], [was.x, was.y]);
  }
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  assert.deepEqual(await pdfjsStrokes(doc), [[2, BOLD_STROKE_EM * 10, "#000000"], [0, 1, "#000000"], [0, 1, "#000000"]]);
});

test("굵게와 글 편집을 함께: 새 글자까지 굵게, 갈래는 글 갈래 ∪ [bold]", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "ABC", { bold: true, color: "#ff0000" })], relayoutLine);
  const o = r.outcomes[0]!;
  assert.ok(o.ok);
  assert.deepEqual(o.verdict.tags, ["shifted", "bold"]);
  assert.deepEqual(r.after.glyphs.slice(0, 3).map((g) => [g.text, g.state.mode, g.paint.stroke]), ["A", "B", "C"].map((t) => [t, 2, "DeviceRGB|RG 1 0 0"]));
  assert.equal(r.after.glyphs[3]!.state.mode, 0);
});

test("같은 자리 끼워 넣기는 줄 차례(규칙 6-5): (AB)Tj(CD)' 두 줄 모두 색 → 앞 줄 되적기가 뒤 줄 앞 명령보다 먼저", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 20 TL 100 700 Td (AB)Tj(CD)' ET ${PRINTED}`], fonts));
  assert.equal(m.lines.length, 3);
  const r = applyLineFormats(m, [edit(m, 0, "AB", RED), edit(m, 1, "CD", { color: "#0000ff" })], relayoutLine);
  assert.ok(r.outcomes.every((o) => o.ok), JSON.stringify(r.outcomes));
  assert.match(textOf(r.content), /1 0 0 rg \(AB\)Tj 0 g 0 0 1 rg \(CD\)' 0 g ET/);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => g.state.fill), ["DeviceRGB|rg 1 0 0", "DeviceRGB|rg 1 0 0", "DeviceRGB|rg 0 0 1", "DeviceRGB|rg 0 0 1"]);
});

// ── 줄이 끝난 직후의 그래픽 상태(과제 4 수정 1 — 검토 Minor 1 승격): 줄 뒤에 글자가 없고 경로만 있어도 되적기 누락을 잡는다 ──

/** 서식 줄이 쪽의 마지막 글자이고 그 뒤에 경로 획만 있는 쪽 */
const LAST = `${PRINTED} 0 1 0 RG 2 w [3 1] 0 d BT /F1 10 Tf 100 700 Td (AB) Tj ET 0 0 m 300 300 l S 10 10 50 50 re b`;
/** 계획의 줄 뒤 되적기에서 원문 하나를 빼는 계획(되적기 누락 변이) */
const dropping = (what: string): typeof planFormat => (input) => {
  const r = planFormat(input);
  if (!r.ok) return r;
  return {
    ...r,
    patches: r.patches.map((p) => {
      const text = textOf(p.bytes);
      return text.includes(what) && text.includes(" Tr") || text.includes(what) && /^ ?0 g/.test(text)
        ? { ...p, bytes: Uint8Array.from(text.replace(what, ""), (c) => c.charCodeAt(0)) } : p;
    }),
  };
};

test("줄 뒤 되적기를 빠뜨린 계획은 줄 뒤에 글자가 없어도 format-check(줄이 끝난 직후의 상태가 원본과 같아야 한다)", async () => {
  const m = await modelOf(await lineDoc([LAST], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB" && m.read.glyphs[l.first]!.y === 700);
  const bold = edit(m, line, "AB", { bold: true });
  assert.deepEqual(applyLineFormats(m, [bold], relayoutLine).outcomes[0]!.ok, true);
  for (const what of [" 2 w", " 0 Tr", " 0 j", " 0 1 0 RG", " [3 1] 0 d"]) {
    assert.deepEqual(applyLineFormats(m, [bold], relayoutLine, { plan: dropping(what) }).outcomes, [{ ok: false, reason: "format-check" }], what);
  }
  // 색(과제 3)도 같다: 채움 되적기를 빠뜨리면 거절
  const red = edit(m, line, "AB", RED);
  assert.equal(applyLineFormats(m, [red], relayoutLine).outcomes[0]!.ok, true);
  assert.deepEqual(applyLineFormats(m, [red], relayoutLine, { plan: dropping(" 0 g") }).outcomes, [{ ok: false, reason: "format-check" }]);
});

test("줄이 끝난 직후의 상태 확인은 같은 자리에서 시작하는 다음 서식 줄의 앞 명령을 넣지 않는다((AB)Tj(CD)' 굵게 둘)", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 20 TL 100 700 Td (AB)Tj(CD)' ET ${PRINTED}`], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "AB", { bold: true }), edit(m, 1, "CD", { bold: true, color: "#0000ff" })], relayoutLine);
  assert.ok(r.outcomes.every((o) => o.ok), JSON.stringify(r.outcomes));
});

test("굵게: 줄 안 BT 로 글자 크기가 바뀌는 줄도 받아지고 PDF.js 가 글자마다 맞는 굵기로 그린다(과제 4 수정 1)", async () => {
  const doc = await lineDoc([`BT /F1 10 Tf 2 0 0 2 100 700 Tm (A) Tj ET BT 112 700 Td (B) Tj ET ${PRINTED}`], fonts);
  const m = await modelOf(doc);
  const r = applyLineFormats(m, [edit(m, 0, "AB", { bold: true })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["bold"], erased: 0, overflow: false }, unchanged: false }]);
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  assert.deepEqual(await pdfjsStrokes(doc), [[2, Number(fmt(BOLD_STROKE_EM * 20)), "#000000"], [2, Number(fmt(BOLD_STROKE_EM * 10)), "#000000"], [0, 1, "#000000"]]);
});

// ── 크기(4단계 B 과제 5 — D8·D10·D11): 갈래 shifted, 넘침, 펜 보정, 셋 함께 ──

/** 계획의 패치 원문을 고치는 계획(확인 그물을 지키는 변이) */
const rewriting = (edit: (text: string) => string): typeof planFormat => (input) => {
  const r = planFormat(input);
  return r.ok ? { ...r, patches: r.patches.map((p) => ({ ...p, bytes: Uint8Array.from(edit(textOf(p.bytes)), (c) => c.charCodeAt(0)) })) } : r;
};

test("크기 편집: 갈래 shifted, 같은 기준선 오른쪽 줄을 넘으면 overflow(넘지 않으면 false)", async () => {
  // 같은 기준선의 "CD"(130 — 틈 18pt 라 다른 줄)를 먼저 찍는다(내용 차례로 묶으므로 커진 "AB" 가 "CD" 와 붙지 않는다)
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 130 700 Td (CD) Tj ET BT /F1 10 Tf 100 700 Td (AB) Tj ET ${PRINTED}`], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB");
  const judged = (scale: number) => applyLineFormats(m, [edit(m, line, "AB", { scale })], relayoutLine).outcomes[0];
  assert.deepEqual(judged(2), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false }); // 끝 124
  assert.deepEqual(judged(3), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: true }, unchanged: false }); // 끝 136
});

test("크기 편집: 다음 줄·같은 BT 의 뒤 글자 원점과 상태 그대로, 합성 패치 = C2, PDF.js 도 뒤 글자를 같은 자리에 그린다", async () => {
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ 0 -20 Td (AB) Tj ET ${PRINTED}`], fonts);
  const m = await modelOf(doc);
  const before = await pdfjsTextX(doc);
  const r = applyLineFormats(m, [edit(m, 0, "AB", { scale: 1.5 })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false }]);
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
  assert.deepEqual(r.after.glyphs.slice(0, 2).map((g) => g.state.size), [15, 15]);
  for (let k = 2; k < m.read.glyphs.length; k++) {
    const was = m.read.glyphs[k]!, now = r.after.glyphs[k]!;
    assert.ok(Math.hypot(now.x - was.x, now.y - was.y) < 1e-9, `글자 ${k}`);
    assert.deepEqual([now.state, now.paint], [was.state, was.paint]);
  }
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  const after = await pdfjsTextX(doc);
  assert.ok(Math.abs(after.get("CD")! - before.get("CD")!) < 1e-6, `PDF.js 의 CD 자리 ${before.get("CD")} → ${after.get("CD")}`);
  assert.equal(after.get("AB"), before.get("AB"));
});

test("크기: ET/BT·Tm 을 걸친 줄은 format-ops(글도 함께 거절), 다른 편집은 받아진다", async () => {
  for (const body of ["(AB) Tj ET BT /F1 10 Tf 112 700 Td (C) Tj", "(AB) Tj 12 0 Td 1 0 0 1 112 700 Tm (C) Tj"]) {
    const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET BT /F1 10 Tf 100 600 Td (CD) Tj ET ${PRINTED}`], fonts));
    const r = applyLineFormats(m, [edit(m, 0, "ABC", { scale: 1.5 }), edit(m, 1, "CD", RED)], relayoutLine);
    assert.deepEqual(r.outcomes[0], { ok: false, reason: "format-ops" }, body);
    assert.equal(r.outcomes[1]!.ok, true, body);
  }
});

test("색·크기·굵게를 한 줄에: 앞뒤 명령 차례가 고정 차례, 다른 줄 원점·색·paint 그대로", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ 0 -20 Td (AB) Tj ET ${PRINTED}`], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "AB", { color: "#ff0000", scale: 1.5, bold: true })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted", "bold"], erased: 0, overflow: false }, unchanged: false }]);
  const head = `1 0 0 rg 1 0 0 RG ${fmt(BOLD_STROKE_EM * 15)} w 1 j [] 0 d 2 Tr /F1 15 Tf`;
  const back = "0 g 0 G 1 w 0 j [] 0 d 0 Tr /F1 10 Tf [600] TJ";
  assert.match(textOf(r.content), new RegExp(`Td ${esc(head)} \\[\\(AB\\)\\] TJ ${esc(back)} \\[ -30000 \\(CD\\)\\] TJ`));
  assert.deepEqual(r.after.glyphs.slice(0, 2).map((g) => [g.state.size, g.state.mode, g.state.fill, g.paint.stroke]), [0, 1].map(() => [15, 2, "DeviceRGB|rg 1 0 0", "DeviceRGB|RG 1 0 0"]));
  for (let k = 2; k < m.read.glyphs.length; k++) {
    const was = m.read.glyphs[k]!, now = r.after.glyphs[k]!;
    assert.ok(Math.hypot(now.x - was.x, now.y - was.y) < 1e-9, `글자 ${k}`);
    assert.deepEqual([now.state, now.paint], [was.state, was.paint]);
  }
});

// ── 줄이 끝난 직후의 펜(과제 4 재검토 m1): 크기는 펜을 옮긴다 — 줄 끝 상태 확인의 원점 견주기(moved)가 지킨다 ──

/** 서식 줄이 쪽의 마지막 글자인 쪽(줄 뒤에 글자가 없어 ② 는 볼 글자가 없다) */
const LAST_LINE = `${PRINTED} BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td ET 0 0 m 300 300 l S`; // 줄 끝이 ET 바로 앞이 아니다(ET 앞이면 원점을 보지 않는다 — 과제 5 확장)

test("크기 줄이 쪽의 마지막 글자여도 펜 보정을 뺀 계획은 format-check(줄 끝 직후의 펜 — 바른 계획은 받는다)", async () => {
  const m = await modelOf(await lineDoc([LAST_LINE], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB" && m.read.glyphs[l.first]!.y === 700);
  const big = edit(m, line, "AB", { scale: 1.5 });
  assert.equal(applyLineFormats(m, [big], relayoutLine).outcomes[0]!.ok, true);
  assert.deepEqual(applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => t.replace(" [600] TJ", "")) }).outcomes, [{ ok: false, reason: "format-check" }]);
  // 보정 값이 틀려도(반만) 같다
  assert.deepEqual(applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => t.replace("[600] TJ", "[300] TJ")) }).outcomes, [{ ok: false, reason: "format-check" }]);
});

test("펜을 옮기지 않아야 하는 서식(색)이 줄 뒤에서 펜을 옮기면 format-check(줄이 쪽의 마지막 글자여도)", async () => {
  const m = await modelOf(await lineDoc([LAST_LINE], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB" && m.read.glyphs[l.first]!.y === 700);
  const red = edit(m, line, "AB", RED);
  assert.equal(applyLineFormats(m, [red], relayoutLine).outcomes[0]!.ok, true);
  assert.deepEqual(applyLineFormats(m, [red], relayoutLine, { plan: rewriting((t) => t.replace(" 0 g", " 0 g [100] TJ")) }).outcomes, [{ ok: false, reason: "format-check" }]);
});

test("글도 바꾸고 크기도 바꾼 편집: 새 글자까지 배율 건 크기, 갈래는 글 갈래 ∪ shifted, 다른 줄 그대로, 합성 패치 = 두 단계", async () => {
  const m = await modelOf(await lineDoc([TWO], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "ABCD", { scale: 1.5 }), edit(m, 1, "CB")], relayoutLine);
  const o = r.outcomes[0]!;
  assert.ok(o.ok, JSON.stringify(r.outcomes));
  assert.deepEqual(o.verdict.tags, ["shifted"]);
  assert.equal(r.outcomes[1]!.ok, true);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => [g.text, g.state.size]), ["A", "B", "C", "D"].map((t) => [t, 15]));
  assert.deepEqual(r.after.glyphs.slice(4, 6).map((g) => [g.text, g.state.size]), [["C", 10], ["B", 10]]);
  assert.deepEqual([r.after.glyphs[0]!.x, r.after.glyphs[0]!.y], [m.read.glyphs[0]!.x, m.read.glyphs[0]!.y]);
  assert.ok(same(applyPatches(m.content, r.patches), r.content));
});

// ── 줄 안 Td·TD(과제 5 확장 — 라운드 1a): tx 에 앞 토막이 늘어난 만큼, 줄 뒤 -ΣΔ 0 Td [N] TJ 로 Tlm·펜 되돌리기 ──

/** 낱말마다 Td·TD 인 줄(0 번) 뒤에 같은 BT 의 Td 줄과 T* 줄이 오는 쪽 */
const WORDS = `BT /F1 10 Tf 100 700 Td (A) Tj 12 0 Td (B) Tj 12 0 TD (C) Tj 0 -20 Td (DD) Tj 20 TL T* (AB) Tj ET ${PRINTED}`;

/** 0 번 줄 밖 글자의 원점·상태가 원본과 같은가 */
function outsideSame(m: PageModel, after: PageModel["read"]): void {
  const l = m.lines[0]!;
  for (let k = 0; k < m.read.glyphs.length; k++) {
    if (k >= l.first && k <= l.last) continue;
    const was = m.read.glyphs[k]!, now = after.glyphs[k]!;
    assert.ok(Math.hypot(now.x - was.x, now.y - was.y) < 1e-9, `글자 ${k}: ${was.x},${was.y} → ${now.x},${now.y}`);
    assert.deepEqual([now.state, now.paint], [was.state, was.paint]);
  }
}

test("크기 + 낱말마다 Td·TD: 받고(갈래 shifted), 낱말 사이 틈도 배율대로(수정 2), 같은 BT 의 뒤 줄(Td·T*) 원점·상태 그대로, PDF.js 도 같은 자리", async () => {
  const doc = await lineDoc([WORDS], fonts);
  const m = await modelOf(doc);
  const l = m.lines[0]!;
  assert.equal(l.last - l.first, 2, "A·B·C 가 한 줄");
  const before = await pdfjsTextX(doc);
  const r = applyLineFormats(m, [edit(m, 0, l.text, { scale: 1.5 })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false }]);
  assert.match(textOf(r.content), / \/F1 15 Tf \(A\) Tj 18 0 Td \(B\) Tj 18 0 TD \(C\) Tj \/F1 10 Tf -12 0 Td \[-600\] TJ 0 -20 Td /);
  assert.deepEqual(r.after.glyphs.slice(0, 3).map((g) => [g.x, g.state.size]), [[100, 15], [118, 15], [136, 15]]); // 줄 첫 글자 기준 1.5 배(틈 6 → 9)
  outsideSame(m, r.after);
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  const after = await pdfjsTextX(doc);
  for (const t of ["DD", "AB"]) assert.ok(Math.abs(after.get(t)! - before.get(t)!) < 1e-6, `PDF.js 의 ${t} 자리 ${before.get(t)} → ${after.get(t)}`);
});

test("크기 + Td: 되돌리기를 빼거나 틀리게 한 계획은 format-check(②·줄 끝 확인)", async () => {
  const m = await modelOf(await lineDoc([WORDS], fonts));
  const big = edit(m, 0, m.lines[0]!.text, { scale: 1.5 });
  const judged = (from: string, to: string) => applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => t.replace(from, to)) }).outcomes;
  const check = [{ ok: false, reason: "format-check" }];
  assert.deepEqual(judged(" -12 0 Td", ""), check); // Tlm 되돌리기를 뺌 — 뒤 줄이 밀린다(②)
  assert.deepEqual(judged("-12 0 Td", "-11 0 Td"), check); // Tlm 을 틀리게
  assert.deepEqual(judged(" [-600] TJ", ""), check); // 펜 되돌리기를 뺌 — 뒤 Td 가 펜을 0 으로 하지만 줄 끝 확인의 원점이 잡는다
  assert.deepEqual(judged("[-600] TJ", "[-300] TJ"), check);
  assert.deepEqual(judged(" -12 0 Td [-600] TJ", ""), check); // 둘 다 뺌
  // tx 를 고치지 않음(Td·TD 의 tx 패치는 수 낱말 하나 — "18") — 되돌리기(−12)가 뒤 줄을 12 만큼 당긴다
  assert.deepEqual(applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => (t === "18" ? "12" : t)) }).outcomes, check);
  // 낱말 하나만 고치지 않아도 같다
  let once = false;
  assert.deepEqual(applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => (t === "18" && !once ? ((once = true), "12") : t)) }).outcomes, check);
});

test("크기 + Td + 색 + 굵게: 받고 뒤 줄 원점·상태 그대로", async () => {
  const m = await modelOf(await lineDoc([WORDS], fonts));
  const r = applyLineFormats(m, [edit(m, 0, m.lines[0]!.text, { color: "#ff0000", scale: 1.5, bold: true })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted", "bold"], erased: 0, overflow: false }, unchanged: false }]);
  assert.match(textOf(r.content), / 0 Tr \/F1 10 Tf -12 0 Td \[-600\] TJ 0 -20 Td /);
  outsideSame(m, r.after);
});

test("크기 + Td 줄이 쪽의 마지막 글자이고 ET 바로 앞: Tf 되적기만(최소 꼴)으로 받고, Tf 되적기를 빼면 format-check", async () => {
  const m = await modelOf(await lineDoc([`${PRINTED} BT /F1 10 Tf 100 700 Td (A) Tj 12 0 Td (B) Tj ET 0 0 m 300 300 l S`], fonts));
  const line = m.lines.findIndex((l) => m.read.glyphs[l.first]!.y === 700);
  const big = edit(m, line, m.lines[line]!.text, { scale: 1.5 });
  const r = applyLineFormats(m, [big], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true, JSON.stringify(r.outcomes));
  assert.match(textOf(r.content), /\(B\) Tj \/F1 10 Tf ET/);
  assert.deepEqual(applyLineFormats(m, [big], relayoutLine, { plan: rewriting((t) => t.replace(" /F1 10 Tf", "")) }).outcomes, [{ ok: false, reason: "format-check" }]);
});

// ── ⑥ 의 "이웃 줄과 이어짐"은 넘침 까닭으로(과제 5 수정 1 — 검토 I1): 다시 묶은 C2 줄이 서식 줄을 품고 더 넓으면 format-overflow ──

test("크기: 같은 기준선에서 내용 차례로 뒤에 오는 줄과 1.5em 안으로 다가가면 format-overflow(겹치지 않아도), 멀면 받는다 — 검토자 재현", async () => {
  // AB 100~112, CD 130(틈 18). ×1.1: 끝 113.2, 틈 16.8 > 16.5 → 받음. ×1.2: 끝 114.4, 틈 15.6 < 18 → 다시 묶으면 ABCD 한 줄
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (AB) Tj ET BT /F1 10 Tf 130 700 Td (CD) Tj ET ${PRINTED}`], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB");
  const judged = (scale: number) => applyLineFormats(m, [edit(m, line, "AB", { scale })], relayoutLine).outcomes[0];
  assert.deepEqual(judged(1.1), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false });
  for (const k of [1.2, 2, 3]) assert.deepEqual(judged(k), { ok: false, reason: "format-overflow" }, `×${k}`);
});

test("크기: 차례가 반대(이웃 줄을 먼저 찍음)면 이어지지 않아 넘침 판정(overflow)으로 받는다", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 130 700 Td (CD) Tj ET BT /F1 10 Tf 100 700 Td (AB) Tj ET ${PRINTED}`], fonts));
  const line = m.lines.findIndex((l) => l.text === "AB");
  const judged = (scale: number) => applyLineFormats(m, [edit(m, line, "AB", { scale })], relayoutLine).outcomes[0];
  assert.deepEqual(judged(1.2), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(judged(3), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: true }, unchanged: false });
});

test("크기 + 줄 안 Td(과제 5 확장·수정 2): 뒤 줄과 이어지면 format-overflow, 줄이 갈라지거나 공백만 달라진 ⑥ 실패는 format-check 그대로", async () => {
  // A 100~106, B 112~118(Td 12), CD 140(틈 22). 틈도 배율(수정 2). ×1.2: B 114.4~121.6, 틈 18.4 > 18 → 받음. ×1.5: B 118~127, 틈 13 < 22.5 → 이어짐
  const near = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (A) Tj 12 0 Td (B) Tj ET BT /F1 10 Tf 140 700 Td (CD) Tj ET ${PRINTED}`], fonts));
  const at = near.lines.findIndex((l) => near.read.glyphs[l.first]!.x === 100 && near.read.glyphs[l.first]!.y === 700);
  const judged = (m: PageModel, i: number, scale: number, plan?: typeof planFormat) =>
    applyLineFormats(m, [edit(m, i, m.lines[i]!.text, { scale })], relayoutLine, plan === undefined ? {} : { plan }).outcomes[0];
  assert.equal(near.lines[at]!.last - near.lines[at]!.first, 1, "A·B 가 한 줄");
  assert.equal(judged(near, at, 1.2)!.ok, true);
  assert.deepEqual(judged(near, at, 1.5), { ok: false, reason: "format-overflow" });
  // 틈도 배율이라 em 대비 비율이 그대로여서 줄이 저절로 갈라지지 않는다(A 100~106, B 116 — ×0.5 받음). 갈라짐은 tx 를 멀리 고친 계획으로 만든다
  // (줄 끝이 ET 앞이라 되돌리기가 없다 — tx 하나만 바꾸면 ②·줄 끝 확인은 지나고 ⑥ 만 걸린다)
  const apart = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (A) Tj 16 0 Td (B) Tj ET ${PRINTED}`], fonts));
  const i = apart.lines.findIndex((l) => apart.read.glyphs[l.first]!.y === 700);
  assert.equal(apart.lines[i]!.last - apart.lines[i]!.first, 1, "A·B 가 한 줄");
  assert.equal(judged(apart, i, 0.5)!.ok, true);
  assert.deepEqual(judged(apart, i, 0.5, rewriting((t) => (t === "8" ? "40" : t))), { ok: false, reason: "format-check" });
  // A 100~106, B 109(틈 3 = 0.3em → "A B"). ×2 는 받는다(틈 6 = 0.3em). tx 를 18 → 13 으로 고친 계획은 틈 1 < 0.2em 이라 "AB" — 범위는 같고 글만 다르다
  const spaced = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (A) Tj 9 0 Td (B) Tj ET ${PRINTED}`], fonts));
  const j = spaced.lines.findIndex((l) => spaced.read.glyphs[l.first]!.y === 700);
  assert.equal(spaced.lines[j]!.text, "A B");
  assert.equal(judged(spaced, j, 2)!.ok, true);
  assert.deepEqual(judged(spaced, j, 2, rewriting((t) => (t === "18" ? "13" : t))), { ok: false, reason: "format-check" });
});

// ── 과제 5 수정 2: 낱말 틈도 배율로 — 다시 연 줄 글에 공백이 남고, PDF.js 가 낱말 시작을 기대 자리에 그린다 ──

/** 설치본 PDF.js 글자층의 (글, x, 너비) 모두(빈 글 빼고, 나온 차례) */
async function pdfjsItems(doc: PDFDocument): Promise<[string, number, number][]> {
  const task = getDocument({ data: await doc.save({ useObjectStreams: false }), verbosity: 0 });
  const pdf = await task.promise;
  try {
    const content = await (await pdf.getPage(1)).getTextContent();
    return content.items.flatMap((it) => ("str" in it && it.str.trim() !== "" ? [[it.str, it.transform[4] as number, it.width] as [string, number, number]] : []));
  } finally {
    await task.destroy();
  }
}

for (const [k, xs] of [[1.5, [100, 113.5, 127]], [0.5, [100, 104.5, 109]]] as const) {
  test(`크기 ×${k} + 틈 0.3em 낱말마다 Td: 받고, 다시 읽은 줄 글 "A B C"(공백 그대로), 낱말 시작 x = ${xs.join("·")}, PDF.js 도 같은 자리·공백, 다음 줄 그대로`, async () => {
    // A·B·C(600) 가 Td 9 로(틈 3 = 0.3em). 줄 첫 글자 기준 k 배 → 낱말 시작 100 + 9k·i
    const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td (A) Tj 9 0 Td (B) Tj 9 0 Td (C) Tj 0 -20 Td (DD) Tj ET ${PRINTED}`], fonts);
    const m = await modelOf(doc);
    assert.equal(m.lines[0]!.text, "A B C");
    const before = await pdfjsItems(doc);
    const r = applyLineFormats(m, [edit(m, 0, "A B C", { scale: k })], relayoutLine);
    assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false }]);
    assert.equal(groupLines(r.after, m.deps.rotate)[0]!.text, "A B C");
    assert.deepEqual(r.after.glyphs.slice(0, 3).map((g) => g.x), xs);
    outsideSame(m, r.after);
    const leaf = doc.getPage(0).node;
    writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
    const after = await pdfjsItems(doc);
    // PDF.js 는 세 낱말을 한 글 조각으로 묶고 틈을 공백으로 읽는다(getTextContent 에 묶지 않는 선택이 없다 — 설치본 6.5.438 api.d.ts).
    // 그래서 조각의 시작 x = 첫 낱말, 너비 = 마지막 낱말 끝(C 시작 + 0.6·10k) − 첫 낱말 시작으로 대조한다(가운데 낱말은 엔진 다시 읽기가 본다)
    const line = after.find(([s]) => s.replace(/\s+/g, " ") === "A B C");
    assert.ok(line !== undefined, JSON.stringify(after));
    assert.ok(Math.abs(line[1] - xs[0]) < 1e-6 && Math.abs(line[2] - (xs[2] + 6 * k - xs[0])) < 1e-6, JSON.stringify(line));
    const dd = (items: [string, number, number][]) => items.find(([s]) => s === "DD")?.[1];
    assert.ok(Math.abs(dd(after)! - dd(before)!) < 1e-6);
  });
}

test("크기 + 틈 0.3em + 색 + 굵게: 받고 줄 글 공백 그대로, 뒤 줄 원점·상태 그대로", async () => {
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (A) Tj 9 0 Td (B) Tj 9 0 TD (C) Tj 0 -20 Td (DD) Tj ET ${PRINTED}`], fonts));
  const r = applyLineFormats(m, [edit(m, 0, "A B C", { color: "#ff0000", bold: true, scale: 1.5 })], relayoutLine);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: ["shifted", "bold"], erased: 0, overflow: false }, unchanged: false }]);
  assert.match(textOf(r.content), / 13\.5 0 Td \(B\) Tj 13\.5 0 TD \(C\) Tj 0 g 0 G 1 w 0 j \[\] 0 d 0 Tr \/F1 10 Tf -9 0 Td \[-600\] TJ /);
  assert.equal(groupLines(r.after, m.deps.rotate)[0]!.text, "A B C");
  outsideSame(m, r.after);
});
