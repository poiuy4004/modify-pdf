import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, commitPlans, linePageInfo, pageModel } from "./line-apply.ts";
import { planLineEdit, type LinePlan, type Relayout, type Replacement } from "./line-plan.ts";
import type { PageModel } from "./line-apply.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { verifyOrigins } from "./line-verify.ts";
import { applyPatches } from "./line-patch.ts";
import { isCodePatch, keepPatchesAll } from "./line-keep.ts";
import { PatchLedger } from "./line-conflict.ts";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { lineDoc, modelOf, noRelayout, simpleFont, textOf, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, E: 600.4, W: 900, "(": 600, ")": 600, "[": 600 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCEW\\(\\)[) Tj ET";
const model = async (body: string) => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const edit = (m: Awaited<ReturnType<typeof model>>, text: string, line = 0) => ({ line, print: m.lines[line]!.print, text });
/** 손으로 만드는 계획의 약속: 글자 k 의 폰트에서 1바이트 코드 code(글 text) */
const rep = (m: PageModel, k: number, code: number, text = String.fromCharCode(code)): [number, Replacement] => {
  const font = m.read.glyphs[k]!.font, unit = { code, bytes: 1 };
  return [k, { text, font, unit, width: font.width(unit)! }];
};

test("원점 유지: 바뀐 글자의 바이트 하나만 달라진다", async () => {
  const m = await model("[(AB) -20 <41>] TJ");
  const r = applyLineEdits(m, [edit(m, "ACA")], noRelayout);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false }]);
  assert.equal(textOf(r.content), textOf(m.content).replace("[(AB)", "[(AC)"));
  assert.equal(r.patches.length, 1);
  assert.equal(r.patches[0]!.end - r.patches[0]!.start, 1);
});

test("16진 조각의 글자를 바꿔도 표기가 그대로다", async () => {
  const m = await model("[(AB) -20 <41>] TJ");
  const r = applyLineEdits(m, [edit(m, "ABC")], noRelayout);
  assert.equal(textOf(r.content), textOf(m.content).replace("<41>]", "<43>]"));
});

test("같은 글자로 되쓰면 내용 바이트가 같다", async () => {
  const m = await model("(AB\\101) Tj");
  const r = applyLineEdits(m, [edit(m, "ABA")], noRelayout);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true }]);
  assert.deepEqual(r.content, m.content);
  assert.deepEqual(r.patches, []);
});

test("폭 차 0.4 는 조정값으로 지워 뒤 글자의 원점이 그대로다", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const r = applyLineEdits(m, [edit(m, "AEA")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\[\(AE\) 0\.4 \(A\)\] TJ/);
  assert.deepEqual(r.after.glyphs.slice(0, 4).map((g) => [g.text, Math.round(g.x * 1e4) / 1e4]), [["A", 100], ["E", 106], ["A", 112], ["C", 100]]);
});

test("한 줄의 두 구간을 함께 고친다", async () => {
  const m = await model("(ABABA) Tj");
  const r = applyLineEdits(m, [edit(m, "ACACA")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(textOf(r.content), textOf(m.content).replace("(ABABA)", "(ACACA)"));
  assert.equal(r.patches.length, 2); // 떨어진 두 편집은 따로(사이의 바뀌지 않은 A 는 다시 적지 않는다 — 수정 1)
});

test("다른 사전의 글자: 그 자리에서만 폰트를 바꿨다 되돌린다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(doc);
  const r = applyLineEdits(m, [edit(m, "AZAZ")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\(A\) Tj \/F2 10 Tf \[<5A>\] TJ \/F1 10 Tf \(A\) Tj/);
  assert.deepEqual(r.after.glyphs.map((g) => [g.text, g.fontName, g.x]), [["A", "F1", 100], ["Z", "F2", 105], ["A", "F1", 110], ["Z", "F2", 115]]);
});

test("원점을 움직이는 계획은 되돌리고 거절한다", async () => {
  // 계획기를 거치지 않은 잘못된 계획: B(600)를 W(900)로 바꾸는 패치인데 "원점 유지"라고 한다 — 되읽기·폭 검사는 이 계획을 보지 않는다
  const m = await model("(ABA) Tj");
  const good = planLineEdit(m, edit(m, "ACA"), noRelayout);
  assert.ok(good.ok && good.plan !== null);
  const p = good.ok ? good.plan! : null;
  const bad: LinePlan = { ...p!, patches: [{ ...p!.patches[0]!, bytes: Uint8Array.of(0x57) }], replaced: new Map([rep(m, 1, 0x57)]) };
  assert.deepEqual(commitPlans(m, [bad]), { ok: false, line: 0, reason: "verify" });
  assert.equal(commitPlans(m, [p!]).ok, true);
});

test("글만 다른 계획도 거절한다(바꾼 글자가 약속한 글이 아니다)", async () => {
  const m = await model("(ABA) Tj");
  const good = planLineEdit(m, edit(m, "ACA"), noRelayout);
  const p = good.ok ? good.plan! : null;
  assert.deepEqual(commitPlans(m, [{ ...p!, replaced: new Map([rep(m, 1, 0x43, "B")]) }]), { ok: false, line: 0, reason: "verify" });
});

test("거절된 편집은 빼고 나머지를 적용한다", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (ABA) Tj");
  const r = applyLineEdits(m, [edit(m, "AZA", 0), edit(m, "ACA", 1)], noRelayout);
  assert.deepEqual(r.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["glyph-missing", "ok"]);
  assert.equal(r.after.glyphs.map((g) => g.text).join("").slice(0, 6), "ABAACA");
});

test("읽지 못하는 내용은 모형이 없다", async () => {
  const m = await model("(ABA) Tj");
  assert.equal(pageModel(Uint8Array.from("BT (A Tj", (c) => c.charCodeAt(0)), m.deps), null);
});

test("확인에 실패한 줄만 verify 로 거절하고 나머지로 다시 한다", async () => {
  // 둘째 줄에 잘못된 다시 놓기(원점을 움직이는 패치를 "그대로"라 하는)를 넣는다 — 첫 줄은 그대로 적용된다
  const m = await model("(ABA) Tj 0 -20 Td (ABA) Tj");
  const liar: Relayout = (mm, line) => {
    const g = mm.read.glyphs[line.first + 1]!;
    const piece = mm.read.shows[g.show]!.pieces[g.piece]! as { at: Int32Array };
    const at = piece.at[2 * g.offset]!;
    const plan: LinePlan = { line: line.n, patches: [{ start: at, end: at + 1, bytes: Uint8Array.of(0x57) }], tags: [], erased: 0, moved: null, delta: 0, replaced: new Map([rep(mm, g.k, 0x57)]) };
    return { ok: true, plan };
  };
  const r = applyLineEdits(m, [edit(m, "ACA", 0), edit(m, "AWA", 1)], liar);
  // "AWA" 는 W(900)로 폭이 달라 다시 놓기로 간다 → 거짓 계획 → 확인에서 걸린다
  assert.deepEqual(r.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "verify"]);
  assert.equal(r.after.glyphs.map((g) => g.text).join("").slice(0, 6), "ACAABA");
});

test("괄호 짝의 한쪽을 바꾸면 짝까지 맞게 적는다", async () => {
  const m = await model("(A\\(B\\)C) Tj 0 -20 Td (A(B)C) Tj");
  const r = applyLineEdits(m, [edit(m, "A[B)C", 1)], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(textOf(r.content), textOf(m.content).replace("(A(B)C)", "(A[B\\)C)"));
  assert.equal(r.after.glyphs.slice(5, 10).map((g) => g.text).join(""), "A[B)C");
});

test("폰트를 바꾸는 자리가 짝지은 괄호 사이를 가르면 괄호를 이스케이프한다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A(B)C) Tj /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(doc);
  const r = applyLineEdits(m, [edit(m, "A(Z)CZ")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.ok(textOf(r.content).includes("(A\\() Tj /F2 10 Tf [<5A>] TJ /F1 10 Tf (\\)C) Tj"), textOf(r.content));
  assert.equal(r.after.glyphs.map((g) => g.text).join(""), "A(Z)CZ");
});

test("한 찍기 명령을 두 줄이 나눠 쓸 때 한 줄이 명령을 가르면 다른 줄은 conflict", async () => {
  // TJ 의 큰 띄기(2em)가 한 명령을 두 줄로 가른다: 줄 0 = "ZA"(Z 는 F2, A 는 TJ 의 첫 글자), 줄 1 = "B"(같은 TJ)
  const make = () => lineDoc(["BT /F2 10 Tf 100 700 Td (Z) Tj /F1 10 Tf [(A) -2000 (B)] TJ ET BT /F1 10 Tf 50 50 Td (ABC) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(await make());
  assert.deepEqual(m.lines.slice(0, 2).map((l) => l.text), ["ZA", "B"]);
  // 줄 0 의 A → Z(F2): A 는 TJ 의 맨 앞이라 명령 머리부터 갈라 적는다. 줄 1 의 B → C 는 같은 명령 안의 코드 바이트
  const a = applyLineEdits(m, [edit(m, "ZZ", 0), edit(m, "C", 1)], noRelayout);
  assert.deepEqual(a.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "conflict"]);
  assert.equal(a.after.glyphs.map((g) => g.text).join("").slice(0, 3), "ZZB");
  const b = applyLineEdits(m, [edit(m, "C", 1), edit(m, "ZZ", 0)], noRelayout);
  assert.deepEqual(b.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "conflict"]);
  assert.equal(b.after.glyphs.map((g) => g.text).join("").slice(0, 3), "ZAC");
});

test("같은 줄의 편집이 둘이면 뒤의 것은 conflict", async () => {
  const m = await model("(ABA) Tj");
  const r = applyLineEdits(m, [edit(m, "ACA"), edit(m, "AEA")], noRelayout);
  assert.deepEqual(r.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "conflict"]);
});

test("편집 뒤 다시 읽은 쪽은 새 바이트를 읽은 것이다", async () => {
  const m = await model("(ABA) Tj");
  const r = applyLineEdits(m, [edit(m, "ACA")], noRelayout);
  assert.deepEqual(r.after.glyphs.map((g) => g.text), readGlyphs(r.content, m.deps.res)!.glyphs.map((g) => g.text));
});

const VIEW0 = { rotation: 0 as const, annots: [] };

test("linePageInfo: 편집 없는 쪽은 원본 글·갈래 없음·위에서 아래 차례", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const info = linePageInfo(m, [], null, VIEW0);
  assert.equal(info.block, null);
  assert.deepEqual(info.lines.map((l) => [l.line, l.text, l.verdict, l.order, l.size, l.fontName, l.block]), [
    [0, "ABA", null, 0, 10, "TestSans", null],
    [1, "C", null, 1, 10, "TestSans", null],
    [2, "ABCEW()[", null, 2, 10, "TestSans", null],
  ]);
  assert.deepEqual(info.lines[0]!.box, m.lines[0]!.box);
});

test("linePageInfo: 받아들인 편집은 새 글과 갈래, 거절된 편집은 원본", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (ABA) Tj");
  const edits = [edit(m, "ACA", 0), edit(m, "AZA", 1)];
  const r = applyLineEdits(m, edits, noRelayout);
  const info = linePageInfo(m, edits, r, VIEW0);
  assert.deepEqual(info.lines.slice(0, 2).map((l) => [l.text, l.verdict]), [["ACA", { tags: [], erased: 0, overflow: false }], ["ABA", null]]);
});

test("linePageInfo: 쪽 회전 90 이면 읽는 차례가 달라진다", async () => {
  // 줄 0 은 (100, 700), 줄 2 는 (50, 50). 90 도 돌린 쪽에서 보이는 아래 방향은 +x — 왼쪽(작은 x)의 줄이 먼저다
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const info = linePageInfo(m, [], null, { rotation: 90, annots: [] });
  assert.deepEqual(info.lines.map((l) => l.order), [2, 1, 0]);
});

test("linePageInfo: 주석 상자와 겹치는 줄만 overAnnots", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const info = linePageInfo(m, [], null, { rotation: 0, annots: [[105, 695, 110, 705]] });
  assert.deepEqual(info.lines.map((l) => l.overAnnots), [true, false, false]);
});

test("줄 정보의 fill 은 첫 글자 채움색, format 은 아직 null(4단계 B 과제 2)", async () => {
  const red = await model("1 0 0 rg (ABA) Tj 0 -20 Td 0 0 1 rg (C) Tj");
  assert.deepEqual(linePageInfo(red, [], null, VIEW0).lines.map((l) => [l.fill, l.format]), [["#ff0000", null], ["#0000ff", null], ["#0000ff", null]]);
  const plain = await model("(ABA) Tj");
  assert.deepEqual(linePageInfo(plain, [], null, VIEW0).lines.map((l) => l.fill), ["#000000", "#000000"]);
  // 무늬 채움은 색을 말할 수 없다
  const pattern = await model("/Pattern cs /P1 scn (ABA) Tj");
  assert.equal(linePageInfo(pattern, [], null, VIEW0).lines[0]!.fill, null);
});

test("줄 fill 은 줄 첫 글자의 색이다(줄 안에서 색이 바뀌어도 — 수정 1)", async () => {
  const m = await model("1 0 0 rg (AB) Tj 0 0 1 rg (A) Tj");
  assert.equal(linePageInfo(m, [], null, VIEW0).lines[0]!.fill, "#ff0000");
});

/**
 * 내용과 자원 열쇠에 같은 원문 이름(rawName, 7바이트)을 적은 문서의 바이트: 자리표 이름으로 저장한 뒤 바이트에서 같은 길이로 갈아 끼운다
 * (교차 참조·스트림 길이가 그대로). 자원 /ColorSpace 의 값은 /DeviceRGB
 */
async function namedSpaceBytes(rawName: string): Promise<Uint8Array> {
  const HOLD = "CsQQQQQ";
  assert.equal(rawName.length, HOLD.length);
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td /${HOLD} cs 1 0 0 sc (ABA) Tj ET`], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  doc.getPage(0).node.Resources()!.set(PDFName.of("ColorSpace"), doc.context.obj({ [HOLD]: "DeviceRGB" }));
  const bytes = await doc.save({ useObjectStreams: false });
  const text = textOf(bytes);
  assert.equal(text.split(`/${HOLD}`).length, 3); // 내용 하나·열쇠 하나
  return Uint8Array.from(text.replaceAll(`/${HOLD}`, `/${rawName}`), (ch) => ch.charCodeAt(0));
}

/** PDF.js(설치본)가 첫 쪽의 첫 찍기 앞에 둔 채움 색(#rrggbb) */
async function pdfjsFill(bytes: Uint8Array): Promise<string | null> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const pdf = await task.promise;
  try {
    const ops = await (await pdf.getPage(1)).getOperatorList();
    let fill: string | null = null;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] === OPS.setFillRGBColor) fill = ops.argsArray[i][0] as string;
      if (ops.fnArray[i] === OPS.showText) return fill;
    }
    return null;
  } finally {
    await task.destroy();
  }
}

test("이름 색 공간의 #xx 풀기는 PDF.js 와 같다(소문자 16진·#23xx — 수정 1)", async () => {
  for (const raw of ["Cs#4a42", "Cs#4A42", "Cs#2341"]) {
    const bytes = await namedSpaceBytes(raw);
    const m = await modelOf(await PDFDocument.load(bytes, { updateMetadata: false }));
    assert.equal(linePageInfo(m, [], null, VIEW0).lines[0]!.fill, "#ff0000", raw);
    assert.equal(await pdfjsFill(bytes), "#ff0000", raw);
  }
});

test("linePageInfo: 글자가 없는 쪽은 no-text", async () => {
  const m = await modelOf(await lineDoc(["q Q"], (c) => ({ F1: simpleFont(c) })));
  assert.deepEqual(linePageInfo(m, [], null, VIEW0), { lines: [], block: "no-text" });
});

// ── 수정 1: 바꾼 글자의 폰트·코드·전진, 안 바뀐 바이트, 같은 글은 먼저 ──
const twoDicts = (body: string) => lineDoc([`BT /F1 10 Tf 100 700 Td ${body} /F2 10 Tf (Z) Tj ET`], (c) => ({
  F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
}));
/** 계획의 패치 하나를 다른 바이트로 바꾼 계획 */
const withBytes = (p: LinePlan, i: number, text: string): LinePlan =>
  ({ ...p, patches: p.patches.map((q, j) => (j === i ? { ...q, bytes: Uint8Array.from(text, (c) => c.charCodeAt(0)) } : q)) });
const whyOf = (m: PageModel, p: LinePlan) => verifyOrigins(m, readGlyphs(applyPatches(m.content, p.patches), m.deps.res)!, [p])?.why ?? null;

test("같은 사전 계획인데 패치가 다른 사전(폭·대응 같음)으로 바꾸면 거절(검토 재현)", async () => {
  const m = await modelOf(await twoDicts("(ABAC) Tj"));
  const r = planLineEdit(m, edit(m, "ACACZ"), noRelayout);
  assert.ok(r.ok && r.plan !== null && r.plan.patches.length === 1);
  const bad = withBytes(r.plan!, 0, ") Tj /F2 10 Tf (C) Tj /F1 10 Tf (");
  assert.equal(whyOf(m, bad), "state");
  assert.deepEqual(commitPlans(m, [bad]), { ok: false, line: 0, reason: "verify" });
  assert.equal(commitPlans(m, [r.plan!]).ok, true);
});

test("원래 폰트로 되돌리는 Tf 를 빠뜨린 패치는 거절(뒤 글자의 폰트가 바뀜)", async () => {
  const m = await modelOf(await twoDicts("(ABA) Tj"));
  const r = planLineEdit(m, edit(m, "AZAZ"), noRelayout);
  assert.ok(r.ok && r.plan !== null);
  const text = String.fromCharCode(...r.plan!.patches[0]!.bytes);
  assert.ok(text.includes(" /F1 10 Tf"));
  const bad = withBytes(r.plan!, 0, text.replace(" /F1 10 Tf", ""));
  assert.equal(whyOf(m, bad), "state");
  assert.equal(verifyOrigins(m, readGlyphs(applyPatches(m.content, bad.patches), m.deps.res)!, [bad])?.k, 2);
});

test("바꾼 글자의 코드가 약속과 다르면 code, 전진이 약속한 폭과 다르면 advance", async () => {
  const m = await model("(AB) Tj 0 -20 Td (C) Tj"); // B 뒤는 절대 자리(Td) — 원점만 보면 폭 오류가 지나간다
  const r = planLineEdit(m, edit(m, "AC"), noRelayout);
  assert.ok(r.ok && r.plan !== null);
  const [k, c] = [...r.plan!.replaced][0]!;
  // 약속은 C(0x43)인데 같은 글로 읽히는 다른 코드를 적었다고 꾸민다: 약속의 코드만 바꾼다
  assert.equal(whyOf(m, { ...r.plan!, replaced: new Map([[k, { ...c, unit: { code: 0x44, bytes: 1 } }]]) }), "code");
  // W(900)를 적고 약속은 "W, 폭 600" — 줄 끝이라 뒤 글자 원점은 그대로다
  const lie = withBytes(r.plan!, 0, "W");
  assert.equal(whyOf(m, { ...lie, replaced: new Map([[k, { ...c, text: "W", unit: { code: 0x57, bytes: 1 }, width: 600 }]]) }), "advance");
  assert.equal(whyOf(m, { ...lie, replaced: new Map([[k, { ...c, text: "W", unit: { code: 0x57, bytes: 1 }, width: 900 }]]) }), null);
});

test("바뀌지 않은 글자의 바이트는 다시 적지 않는다(떨어진 두 편집은 패치 둘)", async () => {
  const m = await model("(B\\101\\101\\101B) Tj");
  const r = applyLineEdits(m, [edit(m, "CAAAC")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(r.patches.length, 2);
  assert.equal(textOf(r.content), textOf(m.content).replace("(B\\101\\101\\101B)", "(C\\101\\101\\101C)"));
});

test("맞닿은 두 편집은 한 번에(패치 하나)", async () => {
  const m = await model("(ABBA) Tj");
  const r = applyLineEdits(m, [edit(m, "ACCA")], noRelayout);
  assert.equal(r.patches.length, 1);
  assert.equal(textOf(r.content), textOf(m.content).replace("(ABBA)", "(ACCA)"));
});

test("새 글이 원본과 같으면 막힌 줄·합자 줄도 plan null, 바이트 같음", async () => {
  const m = await model("3 Tr (ABA) Tj");
  assert.equal(m.lines[0]!.block, "invisible");
  const r = applyLineEdits(m, [edit(m, "ABA")], noRelayout);
  assert.deepEqual(r.outcomes, [{ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true }]);
  assert.deepEqual(r.content, m.content);
  const lig = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "fi", 2: "x" }, 2) }) })));
  assert.deepEqual(planLineEdit(lig, edit(lig, "fix"), noRelayout), { ok: true, plan: null });
  assert.deepEqual(planLineEdit(lig, edit(lig, "fiy"), noRelayout), { ok: false, reason: "ligature" });
});

test("같은 줄의 둘째 편집은 첫 편집이 unchanged 여도 conflict", async () => {
  const m = await model("(ABA) Tj");
  const r = applyLineEdits(m, [edit(m, "ABA"), edit(m, "ACA")], noRelayout);
  assert.deepEqual(r.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "conflict"]);
  assert.deepEqual(r.content, m.content);
});

test("두 계획의 코드 패치가 맞닿으면 conflict(PatchLedger)", async () => {
  const m = await model("(ABA) Tj");
  const [a, b] = [m.read.glyphs[0]!, m.read.glyphs[1]!];
  const to = (code: number) => ({ font: a.font, fontName: "F1", unit: { code, bytes: 1 }, width: 600 });
  const pa = keepPatchesAll(m, [{ target: a, to: to(0x43) }])!, pb = keepPatchesAll(m, [{ target: b, to: to(0x43) }])!;
  assert.ok(isCodePatch(pa[0]!) && isCodePatch(pb[0]!) && pa[0]!.end === pb[0]!.start);
  const ledger = new PatchLedger(m.read.shows);
  ledger.add(pa);
  assert.equal(ledger.fits(pb), false);
});

// 과제 7 리뷰 Minor(과제 8 에서 덧붙임) ─────────────────────────────────────────────────────────────

test("자간·낱말 간격이 있는 줄에서 공백↔글자 원점 유지: 편집 뒤 확인의 기대 전진이 Tc·Tw 를 셈한다", async () => {
  // 크기 10 × Tm 배율 10 → unitPt 0.1. Tc 1·Tw 2(=200 단위). K 폭 500.4 = 공백 300 + Tw 200 + 0.4 → 폭 차 ±0.4(원점 유지 한도 안)
  // 기대 전진에서 Tc 항을 빼면 0.008pt, Tw 항을 빼면 30pt 가 어긋나 verify 로 거절된다
  const wk = widthsOf({ A: 600, B: 600, K: 500.4, " ": 300 }, 32, 126);
  const doc = await lineDoc(["BT /F1 10 Tf 10 0 0 10 50 500 Tm 1 Tc 2 Tw (A B) Tj 0 -2 Td (AKB) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: wk, embedded: true }) }));
  const m = await modelOf(doc);
  for (const [line, text] of [[0, "AKB"], [1, "A B"]] as const) {
    const r = applyLineEdits(m, [edit(m, text, line)], noRelayout);
    const o = r.outcomes[0]!;
    assert.deepEqual(o.ok ? o.verdict : o.reason, { tags: [], erased: 0, overflow: false }, `${line}: ${text}`);
    const at = (rd: typeof r.after) => rd.glyphs.filter((g) => Math.abs(g.y - (500 - 20 * line)) < 0.01).map((g) => Math.round(g.x * 1e4) / 1e4);
    assert.deepEqual(at(r.after), at(m.read)); // 원점이 모두 그대로
  }
});

test("괄호 짝 묶기 규칙(splitSplices): 맞닿거나 짝으로 이어진 편집만 한 번에", async () => {
  const m = await model("(A(B(C)D)E) Tj 0 -20 Td (A(B)C) Tj");
  const r = applyLineEdits(m, [edit(m, "ACB(A)D)E")], noRelayout);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(textOf(r.content), textOf(m.content).replace("(A(B(C)D)E)", "(ACB\\(A\\)D\\)E)"));
  const r2 = applyLineEdits(m, [edit(m, "ACB)A", 1)], noRelayout);
  assert.equal(r2.outcomes[0]!.ok, true);
  assert.equal(r2.patches.length, 1);
  assert.equal(textOf(r2.content), textOf(m.content).replace("(A(B)C)", "(ACB\\)A)"));
});

test("띄어 쓰지 않은 원본에서 원점 유지 패치의 낱말 앞뒤를 띄운다(과제 8 수정 1 — 검토 C1)", async () => {
  // 조각 끝 뒤 조정값이 뒤 숫자와 붙지 않는다
  const m = await model("[(AB)-20(A)]TJ");
  const r = applyLineEdits(m, [edit(m, "AEA")], noRelayout);
  assert.equal(textOf(r.content), textOf(m.content).replace("[(AB)-20(A)]TJ", "[(AE) 0.4 -20(A)]TJ"));
  // Tj → TJ 바꾸기와 조정값: 뒤 연산자 낱말(Tj→TJ)과 붙지 않는다
  const m2 = await model("(AB)Tj");
  assert.equal(textOf(applyLineEdits(m2, [edit(m2, "AE")], noRelayout).content), textOf(m2.content).replace("(AB)Tj", "[(AE) 0.4 ]TJ"));
  // 다른 사전 덩어리가 명령 끝을 덮으면 뒤 이름(/F2)과 바로 이어도 낱말이 붙지 않는다
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB)Tj/F2 10 Tf(Z)Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m3 = await modelOf(doc);
  const r3 = applyLineEdits(m3, [edit(m3, "AZZ")], noRelayout);
  assert.equal(r3.outcomes[0]!.ok, true);
  assert.ok(textOf(r3.content).includes("(A) Tj /F2 10 Tf [<5A>] TJ /F1 10 Tf/F2 10 Tf(Z)Tj"), textOf(r3.content));
  assert.deepEqual(r3.after.glyphs.map((g) => [g.text, g.fontName, g.x]), [["A", "F1", 100], ["Z", "F2", 105], ["Z", "F2", 110]]);
});

test("linePageInfo: 줄 정보는 줄의 잉크 상자와 윤곽 앎을 싣는다(4단계 B 과제 12b) — 편집 뒤에도 그 줄의 잉크", async () => {
  const m = await model("(ABA) Tj 0 -20 Td (C) Tj");
  const info = linePageInfo(m, [], null, VIEW0);
  assert.deepEqual(info.lines.map((l) => [l.ink, l.inkKnown]), m.lines.map((l) => [l.ink, l.inkKnown]));
  const edits = [edit(m, "ACA", 0)];
  const r = applyLineEdits(m, edits, noRelayout);
  const after = linePageInfo(m, edits, r, VIEW0).lines[0]!;
  for (let k = 0; k < 4; k++) assert.ok(k < 2 ? after.ink[k]! <= after.box[k]! : after.ink[k]! >= after.box[k]!);
});
