import { test } from "node:test";
import assert from "node:assert/strict";
import { keepPatches, keepPatchesAll } from "./line-keep.ts";
import { pdfName } from "./line-keep-syntax.ts";
import { encodeChar } from "./line-encode.ts";
import { applyPatches } from "./line-patch.ts";
import { lineDoc, modelOf, noRelayout, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { planLineEdit } from "./line-plan.ts";
import type { PageModel } from "./line-apply.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, E: 600.4, Z: 600, Y: 600, "(": 600, ")": 600 }, 32, 126);
/** F1·F2 는 같은 글꼴(Nanum)의 두 사전. 넷째 줄 밖에서 A·B·C·E 는 F1 로, Z·Y 는 F2 로 찍혀 있다 */
const model = async (body: string, w2 = W) => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET BT /F1 10 Tf 50 50 Td (ABCE\\(\\)) Tj /F2 10 Tf (ZY) Tj ET`], (c) => ({
  F1: simpleFont(c, { base: "AAAAAA+Nanum", widths: W, embedded: true }),
  F2: simpleFont(c, { base: "BBBBBB+Nanum", widths: w2, embedded: true }),
})));
/** 줄 0 의 i 번째 글자를 char 로 바꾸는 패치를 적용한 내용 */
function change(m: PageModel, i: number, char: string): { patches: ReturnType<typeof keepPatches>; text: string } {
  const line = m.read.glyphs.slice(m.lines[0]!.first, m.lines[0]!.last + 1);
  const pool = m.read.glyphs; // 이 시험은 F2 를 쓰려고 쪽의 모든 글자를 같은 줄처럼 넘긴다
  const to = encodeChar(char, line[i]!, pool, m.deps.set);
  assert.ok(to.ok, `${char} 를 찍을 수 있어야 한다`);
  const patches = keepPatches(m, line[i]!, to.value);
  return { patches, text: textOf(applyPatches(m.content, patches)) };
}
const head = (s: string): string => s.slice(0, s.indexOf(" ET"));

test("같은 사전·같은 폭: 그 코드 바이트 하나만(리터럴)", async () => {
  const m = await model("(ABA) Tj");
  const { patches, text } = change(m, 1, "C");
  const at = textOf(m.content).indexOf("(ABA)") + 2;
  assert.deepEqual(patches.map((p) => [p.start, p.end, textOf(p.bytes)]), [[at, at + 1, "C"]]);
  assert.equal(head(text), "BT /F1 10 Tf 100 700 Td (ACA) Tj");
});

test("같은 사전·같은 폭: 16진 조각은 두 자리만", async () => {
  const m = await model("<41 42 41> Tj");
  const { patches, text } = change(m, 1, "C");
  const at = textOf(m.content).indexOf("<41 42 41>") + 4;
  assert.deepEqual(patches.map((p) => [p.start, p.end, textOf(p.bytes)]), [[at, at + 2, "43"]]);
  assert.equal(head(text), "BT /F1 10 Tf 100 700 Td <41 43 41> Tj");
});

test("같은 사전·폭 차: Tj 는 TJ 로 — 원래 바이트는 그대로 두고 [ ] 와 조정값만 끼운다", async () => {
  const m = await model("(ABA) Tj");
  const { patches, text } = change(m, 1, "E");
  assert.equal(head(text), "BT /F1 10 Tf 100 700 Td [(AE) 0.4 (A)] TJ");
  // 패치: [ 넣기, B → E, ") 0.4 (" 넣기, ] 넣기, Tj → TJ
  assert.deepEqual(patches.map((p) => textOf(p.bytes)), ["[", "E", ") 0.4 (", "]", "TJ"]);
});

test("같은 사전·폭 차: TJ 는 그 조각만 가른다", async () => {
  const m = await model("[(ABA) -20 (A)] TJ");
  assert.equal(head(change(m, 1, "E").text), "BT /F1 10 Tf 100 700 Td [(AE) 0.4 (A) -20 (A)] TJ");
});

test("같은 사전·폭 차: 조각 끝 글자면 조각 뒤에 조정값", async () => {
  const m = await model("[(AB) -20 (A)] TJ");
  assert.equal(head(change(m, 1, "E").text), "BT /F1 10 Tf 100 700 Td [(AE) 0.4 -20 (A)] TJ");
  const m2 = await model("(AB) Tj");
  assert.equal(head(change(m2, 1, "E").text), "BT /F1 10 Tf 100 700 Td [(AE) 0.4] TJ");
});

test("다른 사전: 가운데·맨 앞·맨 끝·하나뿐", async () => {
  const cases: [string, number, string][] = [
    ["(ABA) Tj", 1, "(A) Tj /F2 10 Tf [<5A>] TJ /F1 10 Tf (A) Tj"],
    ["(BA) Tj", 0, "/F2 10 Tf [<5A>] TJ /F1 10 Tf (A) Tj"],
    ["(AB) Tj", 1, "(A) Tj /F2 10 Tf [<5A>] TJ /F1 10 Tf"],
    ["(B) Tj", 0, "/F2 10 Tf [<5A>] TJ /F1 10 Tf"],
    ["[(ABA)] TJ", 1, "[(A)] TJ /F2 10 Tf [<5A>] TJ /F1 10 Tf [(A)] TJ"],
    ["[-20 (BA)] TJ", 0, "[-20 ()] TJ /F2 10 Tf [<5A>] TJ /F1 10 Tf [(A)] TJ"],
    ["<424142> Tj", 1, "<42> Tj /F2 10 Tf [<5A>] TJ /F1 10 Tf <42> Tj"],
  ];
  for (const [body, i, want] of cases) {
    const m = await model(body);
    assert.equal(head(change(m, i, "Z").text), `BT /F1 10 Tf 100 700 Td ${want}`, body);
  }
});

test("다른 사전·폭 차: 새 글자 뒤에 조정값", async () => {
  const m = await model("(ABA) Tj", widthsOf({ Z: 600.4, Y: 600 }, 32, 126, 600));
  assert.equal(head(change(m, 1, "Z").text), "BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf [<5A> 0.4] TJ /F1 10 Tf (A) Tj");
});

test("다른 사전으로 이웃한 두 글자는 한 번에 바꿨다 되돌린다", async () => {
  const m = await model("(ABBA) Tj");
  const line = m.read.glyphs.slice(0, 4);
  const z = encodeChar("Z", line[1]!, m.read.glyphs, m.deps.set), y = encodeChar("Y", line[2]!, m.read.glyphs, m.deps.set);
  assert.ok(z.ok && y.ok);
  const patches = keepPatchesAll(m, [{ target: line[1]!, to: z.value }, { target: line[2]!, to: y.value }]);
  assert.ok(patches !== null);
  assert.equal(head(textOf(applyPatches(m.content, patches))), "BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf [<5A> <59>] TJ /F1 10 Tf (A) Tj");
});

test("안전하게 적을 수 없으면(가르는 자리를 괄호 짝 다시 적기가 넘는다) 원점 유지를 하지 않는다", async () => {
  // ( 를 폭이 0.4 큰 E 로: 짝 ) 까지 다시 적어야 하는데 E 바로 뒤에서 조각을 갈라야 한다
  const m = await model("(A(B)C) Tj");
  const g = m.read.glyphs[1]!;
  const to = encodeChar("E", g, m.read.glyphs, m.deps.set);
  assert.ok(to.ok);
  assert.throws(() => keepPatches(m, g, to.value), RangeError);
  // 계획기는 이 구간을 다시 놓기로 넘긴다
  assert.deepEqual(planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "AEB)C" }, noRelayout), { ok: false, reason: "bad-layout" });
});

test("폰트 자원 이름은 이름 표기로 적는다(구분 글자·공백·# 는 #xx, 0xff 를 넘으면 적지 않는다)", () => {
  assert.equal(pdfName("F1"), "/F1");
  assert.equal(pdfName("A B#(/)"), "/A#20B#23#28#2F#29");
  assert.equal(pdfName("é"), "/#E9");
  assert.equal(pdfName("가"), null);
});

test("같은 사전이라도 코드 길이가 다르면 둘째 갈래(글자 뒤에서 가르고 조정값)", async () => {
  const m = await model("(ABA) Tj");
  const g = m.read.glyphs[1]!;
  // 꾸민 코드(2바이트) — 갈래 고르기만 본다
  const patches = keepPatches(m, g, { font: g.font, fontName: "F1", unit: { code: 0x4343, bytes: 2 }, width: 600 });
  assert.equal(head(textOf(applyPatches(m.content, patches))), "BT /F1 10 Tf 100 700 Td [(ACC) 0 (A)] TJ");
});

test("tokenPatch: 정규 글자끼리 맞닿는 쪽만 띄운다, 지우기는 남는 앞뒤가 붙으면 공백 하나(과제 8 수정 1)", async () => {
  const { tokenPatch } = await import("./line-keep-syntax.ts");
  const c = Uint8Array.from("(A)-30 Tj", (ch) => ch.charCodeAt(0));
  const t = (s: number, e: number, text: string) => textOf(tokenPatch(c, s, e, text).bytes);
  assert.equal(t(3, 3, "-600"), "-600 "); // ")" 뒤·"-30" 앞
  assert.equal(t(6, 6, "5"), " 5"); // "-30" 뒤(앞을 띄운다)·공백 앞(뒤는 그대로)
  assert.equal(t(3, 3, ") 5 ("), ") 5 ("); // 구분 글자로 시작·끝나면 그대로
  assert.equal(t(3, 6, ""), ""); // ")" 와 " " 사이 — 붙을 것이 없다
  assert.equal(textOf(tokenPatch(Uint8Array.from("1x2", (ch) => ch.charCodeAt(0)), 1, 2, "").bytes), " "); // x 를 지우면 1·2 가 붙는다
});

test("4단계 C(수정 1 m3): 새 조각(덮개 LineFont, 이름 MPFg1·2바이트 코드)으로 바꾸면 그 자리에서만 폰트를 바꿨다 되돌린다 — 크기는 바탕 크기", async () => {
  const { registerOwned, embeddedLines, pageOf, planGlyphs, choice } = await import("./test-support/glyph-plan-docs.ts");
  const { resetRegistry } = await import("./font-registry.ts");
  resetRegistry();
  await registerOwned("sans-400");
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} ET`);
  const m = await modelOf(doc);
  const { g } = await planGlyphs(m, [{ line: 0, print: m.lines[0]!.print, text: "가나라", font: choice("sans-400") }], pageOf(doc));
  const nf = g.model.glyph!.fonts.get("owned:sans-400")!;
  const code = [...nf.codeOf.values()][0]!;
  const target = g.model.read.glyphs[1]!; // 나 — 가운데 글자
  const out = textOf(applyPatches(g.model.content, keepPatches(g.model, target, { font: nf.font, fontName: nf.name, unit: { code, bytes: 2 }, width: nf.font.width({ code, bytes: 2 })! })));
  const hex = code.toString(16).toUpperCase().padStart(4, "0");
  // 바뀌지 않은 앞·뒤 글자의 코드 바이트(<0001>·<0003>)는 그대로, 가운데만 새 조각으로 바꿨다 되돌린다
  assert.equal(out, `BT 50 700 Td /${target.fontName} 20 Tf <0001> Tj /MPFg1 20 Tf [<${hex}>] TJ /${target.fontName} 20 Tf <0003> Tj ET\n`);
  resetRegistry();
});
