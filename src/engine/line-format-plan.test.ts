// 줄 하나의 서식 계획 — 색(4단계 B 과제 3 — 계획 D6, 검사 F2·F3): 끼워 넣기·가르기 패치를 내용 문자열로 견준다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { scanSpan } from "./line-format-span.ts";
import { planFormat } from "./line-format-plan.ts";
import { boldWidth } from "./line-format-bold.ts";
import { BOLD_LINE_JOIN, BOLD_STROKE_EM } from "./line-limits.ts";
import { fmt } from "./content-ops.ts";
import { applyPatches } from "./line-patch.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { writtenSize } from "./line-format-size.ts";
import type { PageModel } from "./line-apply.ts";
import type { LineFormat } from "../core/line-format.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600, "(": 600, ")": 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const RED: LineFormat = { color: "#ff0000" };
const page = async (body: string): Promise<PageModel> => modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td ${body} ET`], fonts));

/** 글자 [first, last] 에 서식을 계획한다(기본: 첫 줄 전체) */
function plan(m: PageModel, format: LineFormat = RED, first = m.lines[0]!.first, last = m.lines[0]!.last) {
  const sp = scanSpan(m.content, m.read, first, last, { color: format.color !== undefined, bold: format.bold === true, size: format.scale !== undefined });
  assert.ok(sp.ok, "범위를 받아야 한다");
  return planFormat({ content: m.content, read: m.read, span: sp.span, format, kindOf: (n) => m.deps.res.colorSpaceKind(n) });
}
/** 계획을 적용한 내용 */
function applied(m: PageModel, format: LineFormat = RED, first?: number, last?: number): string {
  const r = plan(m, format, first, last);
  assert.ok(r.ok, `받아야 한다: ${JSON.stringify(r)}`);
  assert.deepEqual(r.tags, []);
  return textOf(applyPatches(m.content, r.patches)).replace(/\n$/, ""); // 쪽 내용 끝의 이음 바이트
}

test("한 Tj 줄의 색: 앞에 rg, 뒤에 0 g, 글자 코드 바이트는 그대로", async () => {
  const m = await page("(AB) Tj");
  assert.equal(applied(m), "BT /F1 10 Tf 100 700 Td 1 0 0 rg (AB) Tj 0 g ET");
});

test("색 값은 fmt(넷째 자리 반올림)로 적는다", async () => {
  const m = await page("(AB) Tj");
  assert.equal(applied(m, { color: "#80ff00" }), "BT /F1 10 Tf 100 700 Td 0.502 1 0 rg (AB) Tj 0 g ET");
});

test("TJ 를 두 줄이 나눠 쓰면 가른다", async () => {
  const m = await page("[(AB) -30000 (CD)] TJ");
  assert.equal(m.lines.length, 2);
  assert.equal(applied(m, RED, m.lines[1]!.first, m.lines[1]!.last), "BT /F1 10 Tf 100 700 Td [(AB) -30000 ] TJ 1 0 0 rg [(CD)] TJ 0 g ET");
  assert.equal(applied(m, RED, m.lines[0]!.first, m.lines[0]!.last), "BT /F1 10 Tf 100 700 Td 1 0 0 rg [(AB)] TJ 0 g [ -30000 (CD)] TJ ET");
});

test("조각 안에서 가르기: Tj·TJ·16진, 짝을 잃는 괄호는 이스케이프", async () => {
  assert.equal(applied(await page("(ABC) Tj"), RED, 1, 1), "BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 rg (B) Tj 0 g (C) Tj ET");
  assert.equal(applied(await page("[(ABC)] TJ"), RED, 1, 2), "BT /F1 10 Tf 100 700 Td [(A)] TJ 1 0 0 rg [(BC)] TJ 0 g ET");
  assert.equal(applied(await page("<414243> Tj"), RED, 1, 1), "BT /F1 10 Tf 100 700 Td <41> Tj 1 0 0 rg <42> Tj 0 g <43> Tj ET");
  assert.equal(applied(await page("(A(B)C) Tj"), RED, 1, 2), "BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 rg (\\(B) Tj 0 g (\\)C) Tj ET");
});

test("' 로 찍힌 글자에서 가르면 format-ops, 명령 앞뒤면 받는다", async () => {
  const m = await page("12 TL (ABC) '");
  assert.deepEqual(plan(m, RED, 1, 1), { ok: false, reason: "format-ops" });
  assert.equal(applied(m, RED, 0, 2), "BT /F1 10 Tf 100 700 Td 12 TL 1 0 0 rg (ABC) ' 0 g ET");
});

test("줄 안 1 0 0 rg 뒤에 새 색을 다시 적는다(채움 명령마다)", async () => {
  const m = await page("(A) Tj 1 0 0 rg (B) Tj /DeviceGray cs 0.5 sc (C) Tj");
  assert.equal(m.lines.length, 1);
  assert.equal(
    applied(m, { color: "#00ff00" }),
    "BT /F1 10 Tf 100 700 Td 0 1 0 rg (A) Tj 1 0 0 rg 0 1 0 rg (B) Tj /DeviceGray cs 0 1 0 rg 0.5 sc 0 1 0 rg (C) Tj /DeviceGray cs 0.5 sc ET",
  );
});

test("줄 뒤 되적기는 끝 글자의 채움 지문(장치 연산자 뒤 sc 는 장치 연산자로)", async () => {
  const m = await page("0.25 g 0.75 sc (AB) Tj");
  assert.equal(applied(m), "BT /F1 10 Tf 100 700 Td 0.25 g 0.75 sc 1 0 0 rg (AB) Tj 0.75 g ET");
});

test("모드 1 은 format-mode", async () => {
  assert.deepEqual(plan(await page("1 Tr (AB) Tj")), { ok: false, reason: "format-mode" });
});

test("모드 3 은 format-mode(7·5 도)", async () => {
  for (const mode of [3, 5, 7]) {
    const m = await page(`${mode} Tr (AB) Tj`);
    const sp = scanSpan(m.content, m.read, 0, 1, { color: true, bold: false, size: false });
    assert.ok(sp.ok);
    assert.deepEqual(planFormat({ content: m.content, read: m.read, span: sp.span, format: RED, kindOf: () => "other" }), { ok: false, reason: "format-mode" });
  }
});

test("모드 4 는 받는다(채움 + 잘라내기)", async () => {
  assert.equal(applied(await page("4 Tr (AB) Tj")), "BT /F1 10 Tf 100 700 Td 4 Tr 1 0 0 rg (AB) Tj 0 g ET");
});

test("모드 2: 획 색도 새 색, 줄 뒤에 원래 획 색 되적기", async () => {
  assert.equal(applied(await page("2 Tr (AB) Tj")), "BT /F1 10 Tf 100 700 Td 2 Tr 1 0 0 rg 1 0 0 RG (AB) Tj 0 g 0 G ET");
  assert.equal(applied(await page("6 Tr (AB) Tj")), "BT /F1 10 Tf 100 700 Td 6 Tr 1 0 0 rg 1 0 0 RG (AB) Tj 0 g 0 G ET");
});

test("모드 2 줄 안 RG 뒤에 새 획 색", async () => {
  assert.equal(
    applied(await page("2 Tr 0 0 1 RG (A) Tj 0 1 0 RG (B) Tj")),
    "BT /F1 10 Tf 100 700 Td 2 Tr 0 0 1 RG 1 0 0 rg 1 0 0 RG (A) Tj 0 1 0 RG 1 0 0 RG (B) Tj 0 g 0 1 0 RG ET",
  );
  // 모드 0 줄의 획 명령에는 끼우지 않는다
  assert.equal(applied(await page("(A) Tj 0 1 0 RG (B) Tj")), "BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj 0 1 0 RG (B) Tj 0 g ET");
});

test("모드 2 줄에 모르는 획 상태가 있으면 format-ops", async () => {
  assert.deepEqual(plan(await page("2 Tr (x) w (AB) Tj")), { ok: false, reason: "format-ops" });
  assert.equal(plan(await page("(x) w (AB) Tj")).ok, true); // 모드 0 이면 획 상태를 쓰지 않는다
});

test("/Pattern 은 format-color", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td /Pattern cs /P1 scn (AB) Tj ET"], fonts);
  assert.deepEqual(plan(await modelOf(doc)), { ok: false, reason: "format-color" });
  // 이름 색 공간의 갈래가 pattern
  const named = await lineDoc(["BT /F1 10 Tf 100 700 Td /Cs1 cs /P1 scn (AB) Tj ET"], fonts);
  named.getPage(0).node.Resources()!.set(PDFName.of("ColorSpace"), named.context.obj({ Cs1: "Pattern" }));
  assert.deepEqual(plan(await modelOf(named)), { ok: false, reason: "format-color" });
});

test("되적을 수 없는 채움(cs 만 — PDF.js 는 앞 색을 그대로 쓴다)은 format-color", async () => {
  assert.deepEqual(plan(await page("/DeviceRGB cs (AB) Tj")), { ok: false, reason: "format-color" });
});

test("색이 없는 서식은 패치가 없다", async () => {
  const m = await page("(AB) Tj");
  const sp = scanSpan(m.content, m.read, 0, 1, { color: false, bold: false, size: false });
  assert.ok(sp.ok);
  assert.deepEqual(planFormat({ content: m.content, read: m.read, span: sp.span, format: {}, kindOf: () => "other" }), { ok: true, patches: [], tags: [] });
});

// ── 흉내 굵게(4단계 B 과제 4 — 계획 D7, 검사 F5) ──

/** 굵게 계획을 적용한 내용(갈래는 ["bold"]) */
function appliedBold(m: PageModel, format: LineFormat = { bold: true }, first?: number, last?: number): string {
  const r = plan(m, format, first, last);
  assert.ok(r.ok, `받아야 한다: ${JSON.stringify(r)}`);
  assert.deepEqual(r.tags, ["bold"]);
  return textOf(applyPatches(m.content, r.patches)).replace(/\n$/, "");
}
/** 글자 크기 size 의 획 굵기 원문(BOLD_STROKE_EM 이 재기 뒤 바뀌어도 시험이 따라간다) */
const w = (size: number): string => fmt(BOLD_STROKE_EM * size);
/** 첫 쪽 자원에 /ExtGState 사전을 더한다 */
const withGs = (doc: PDFDocument, gs: Record<string, Record<string, unknown>>): PDFDocument => {
  doc.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), doc.context.obj(gs as never));
  return doc;
};

test("굵게: 앞에 같은 색 획·w·1 j·[] 0 d·2 Tr, 뒤에 원래 획·w·j·d·Tr, 글자 바이트는 그대로", async () => {
  const m = await page("0 0 1 rg (AB) Tj");
  assert.equal(appliedBold(m), `BT /F1 10 Tf 100 700 Td 0 0 1 rg 0 0 1 RG ${w(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET`);
  assert.equal(BOLD_LINE_JOIN, 1);
});

test("굵게: 줄 뒤 되적기는 끝 글자의 원래 획 상태(줄 밖의 RG·w·j·d 원문)", async () => {
  const m = await page("0 1 0 RG 2.5 w 2 j [3 1] 0 d (AB) Tj");
  assert.equal(appliedBold(m), `BT /F1 10 Tf 100 700 Td 0 1 0 RG 2.5 w 2 j [3 1] 0 d 0 G ${w(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 1 0 RG 2.5 w 2 j [3 1] 0 d 0 Tr ET`);
});

test("굵게: 모드 0 이 아니면 format-mode(채움+획 2·채움+잘라내기 4·획만 1·보이지 않음 3)", async () => {
  for (const mode of [1, 2, 3, 4, 5, 6, 7]) assert.deepEqual(plan(await page(`${mode} Tr (AB) Tj`), { bold: true }), { ok: false, reason: "format-mode" }, `모드 ${mode}`);
});

test("굵게: gs 의 LW 를 읽지 못하면 format-ops(획 상태를 모르면 되적을 수 없다)", async () => {
  const doc = withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (AB) Tj ET"], fonts), { G1: { LW: "Bad" } });
  const m = await modelOf(doc);
  assert.equal(m.read.glyphs[0]!.paint.unknown, true);
  assert.deepEqual(plan(m, { bold: true }), { ok: false, reason: "format-ops" });
  // 불투명도를 읽지 못한 것(null)도 모름이다
  const alpha = await modelOf(withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (AB) Tj ET"], fonts), { G1: { CA: "Bad" } }));
  assert.equal(alpha.read.glyphs[0]!.paint.strokeAlpha, null);
  assert.deepEqual(plan(alpha, { bold: true }), { ok: false, reason: "format-ops" });
});

test("굵게: CA 0.5·ca 1 이면 format-mode, 둘이 같으면 받는다", async () => {
  const m = await modelOf(withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (AB) Tj ET"], fonts), { G1: { CA: 0.5, ca: 1 } }));
  assert.deepEqual(plan(m, { bold: true }), { ok: false, reason: "format-mode" });
  const same = await modelOf(withGs(await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (AB) Tj ET"], fonts), { G1: { CA: 0.5, ca: 0.5 } }));
  assert.equal(plan(same, { bold: true }).ok, true);
});

test("굵게+색: 획 색은 새 색, 차례는 채움 → 획 색 → w j d Tr, 뒤는 채움 되적기 → 획 되적기 → w j d Tr", async () => {
  const m = await page("(AB) Tj");
  assert.equal(
    appliedBold(m, { color: "#ff0000", bold: true }),
    `BT /F1 10 Tf 100 700 Td 1 0 0 rg 1 0 0 RG ${w(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 g 0 G 1 w 0 j [] 0 d 0 Tr ET`,
  );
  // 줄 안 채움 명령 뒤에는 새 채움 색만 다시 적는다(획 색은 줄 앞의 새 색 그대로)
  assert.equal(
    appliedBold(await page("(A) Tj 0 1 0 rg (B) Tj"), { color: "#ff0000", bold: true }),
    `BT /F1 10 Tf 100 700 Td 1 0 0 rg 1 0 0 RG ${w(10)} w 1 j [] 0 d 2 Tr (A) Tj 0 1 0 rg 1 0 0 rg (B) Tj 0 1 0 rg 0 G 1 w 0 j [] 0 d 0 Tr ET`,
  );
});

test("굵게: 줄 안 채움 명령 뒤마다 그 채움과 같은 획 명령(색 서식이 없을 때)", async () => {
  const m = await page("(A) Tj 1 0 0 rg (B) Tj /DeviceGray cs 0.5 sc (C) Tj");
  assert.equal(m.lines.length, 1);
  assert.equal(
    appliedBold(m),
    `BT /F1 10 Tf 100 700 Td 0 G ${w(10)} w 1 j [] 0 d 2 Tr (A) Tj 1 0 0 rg 1 0 0 RG (B) Tj /DeviceGray cs 0.5 sc /DeviceGray CS 0.5 SC (C) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET`,
  );
});

test("굵게: 줄 안 Tf 뒤에 그 크기의 w", async () => {
  const m = await page("(A) Tj /F1 12 Tf (B) Tj");
  assert.equal(m.lines.length, 1);
  assert.equal(appliedBold(m), `BT /F1 10 Tf 100 700 Td 0 G ${w(10)} w 1 j [] 0 d 2 Tr (A) Tj /F1 12 Tf ${w(12)} w (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET`);
});

test("굵게: 획 굵기는 사용자 공간의 글자 크기(Tf × √|det Tm|), 줄 안 Tm 뒤에도 다시 적는다", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 2 0 0 2 100 700 Tm (A) Tj 1.5 0 0 1.5 112 700 Tm (B) Tj ET"], fonts));
  assert.equal(m.lines.length, 1);
  assert.equal(appliedBold(m), `BT /F1 10 Tf 2 0 0 2 100 700 Tm 0 G ${w(20)} w 1 j [] 0 d 2 Tr (A) Tj 1.5 0 0 1.5 112 700 Tm ${w(15)} w (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET`);
  assert.equal(boldWidth(10, [2, 0, 0, 2, 100, 700]), BOLD_STROKE_EM * 20);
  assert.equal(boldWidth(-10, [0, 3, -3, 0, 0, 0]), BOLD_STROKE_EM * 30);
});

test("굵게: 줄 안 획 명령(G·RG·K·CS·SC·SCN·w·J·j·M·d)은 format-ops", async () => {
  for (const op of ["0 G", "0 0 0 RG", "0 0 0 1 K", "/DeviceGray CS", "0 SC", "0 SCN", "2 w", "1 J", "1 j", "4 M", "[] 0 d"]) {
    const m = await page(`(A) Tj ${op} (B) Tj`);
    assert.deepEqual(scanSpan(m.content, m.read, 0, 1, { color: false, bold: true, size: false }), { ok: false, reason: "format-ops" }, op);
  }
});

test("굵게: 무늬 채움은 format-color(같은 색 획을 만들 수 없다)", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td /Pattern cs /P1 scn (AB) Tj ET"], fonts);
  assert.deepEqual(plan(await modelOf(doc), { bold: true }), { ok: false, reason: "format-color" });
  // cs 만 있는 채움(PDF.js 는 색을 바꾸지 않는다)도 같은 색 획을 적을 수 없다
  assert.deepEqual(plan(await page("/DeviceRGB cs (AB) Tj"), { bold: true }), { ok: false, reason: "format-color" });
});

test("원래 획 색을 되적을 수 없으면(CS 만) 굵게·모드 2 색 모두 format-color(같은 원인은 한 까닭 — 과제 4 수정 1)", async () => {
  assert.deepEqual(plan(await page("/DeviceRGB CS (AB) Tj"), { bold: true }), { ok: false, reason: "format-color" });
  assert.deepEqual(plan(await page("2 Tr /DeviceRGB CS (AB) Tj")), { ok: false, reason: "format-color" });
});

test("굵게: 적을 획 굵기가 넷째 자리 반올림으로 0 이 되는 아주 작은 글자는 format-mode(0 w 는 가장 가는 선이라 비례하지 않는다)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 0.0001 0 0 0.0001 100 700 Tm (AB) Tj ET"], fonts));
  assert.deepEqual(plan(m, { bold: true }), { ok: false, reason: "format-mode" });
});

// ── Type 3 줄(과제 3 검토 Minor 2 — 4단계 B 과제 4): 색은 글리프 절차가 모두 d1 일 때만, 굵게는 받지 않는다 ──

/** Type 3 폰트: A·B·C 글리프 절차(원문)와 Differences 이름. 글리프 공간 1000 단위, 폭 600 */
function type3Font(c: Parameters<Parameters<typeof lineDoc>[1]>[0], procs: Readonly<Record<string, string>>): ReturnType<typeof simpleFont> {
  const charProcs: Record<string, ReturnType<typeof simpleFont>> = {};
  for (const [name, body] of Object.entries(procs)) charProcs[name] = c.register(c.stream(body));
  return c.register(c.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000], Resources: {},
    CharProcs: charProcs, Encoding: { Type: "Encoding", Differences: [65, "A", "B", "C"] }, FirstChar: 65, LastChar: 67, Widths: [600, 600, 600],
  }));
}
const D1 = "600 0 0 0 600 700 d1 0 0 600 700 re f";
const D0 = "600 0 d0 0 1 0 rg 0 0 600 700 re f";
const type3Page = async (procs: Readonly<Record<string, string>>, body = "(AB) Tj") =>
  modelOf(await lineDoc([`BT /T3 10 Tf 100 700 Td ${body} ET`], (c) => ({ T3: type3Font(c, procs) })));

test("Type 3 줄의 색: 글자의 글리프 절차가 모두 d1 이면 받는다", async () => {
  const m = await type3Page({ A: D1, B: D1 });
  assert.equal(m.lines.length, 1);
  assert.equal(applied(m), "BT /T3 10 Tf 100 700 Td 1 0 0 rg (AB) Tj 0 g ET");
});

test("Type 3 줄의 색: d0 글리프(절차가 스스로 색을 정할 수 있다)·절차가 없는 글자·d1 이 첫 명령이 아님은 format-mode", async () => {
  const cases: Readonly<Record<string, string>>[] = [{ A: D1, B: D0 }, { A: D1 }, { A: D1, B: `q Q ${D1}` }, { A: D1, B: "600 0 0 0 600 d1" }];
  for (const procs of cases) {
    assert.deepEqual(plan(await type3Page(procs)), { ok: false, reason: "format-mode" }, JSON.stringify(procs));
  }
});

test("Type 3 줄의 굵게는 format-mode(PDF.js 는 Type 3 에 렌더 모드를 쓰지 않는다 — d1 이어도)", async () => {
  assert.deepEqual(plan(await type3Page({ A: D1, B: D1 }), { bold: true }), { ok: false, reason: "format-mode" });
});

test("굵게: 줄 안 BT(글자 행렬을 단위 행렬로) 뒤에도 그 뒤 글자 크기의 w 를 다시 적는다(과제 4 수정 1 — 검토 Minor 2)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 2 0 0 2 100 700 Tm (A) Tj ET BT 112 700 Td (B) Tj ET"], fonts));
  assert.equal(m.lines.length, 1);
  assert.equal(appliedBold(m), `BT /F1 10 Tf 2 0 0 2 100 700 Tm 0 G ${w(20)} w 1 j [] 0 d 2 Tr (A) Tj ET BT ${w(10)} w 112 700 Td (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET`);
});

// ── 크기(4단계 B 과제 5 — 계획 D8, 검사 F6·F7): 앞에 배율 건 Tf, 줄 안 Tf 는 크기 피연산자만, 뒤에 원래 Tf(원본 값 그대로)와 펜 보정 ──

const SCALE15: LineFormat = { scale: 1.5 };
/** 서식 계획(갈래 tags)을 적용한 내용 */
function appliedTags(m: PageModel, format: LineFormat, tags: readonly string[], first?: number, last?: number): string {
  const r = plan(m, format, first, last);
  assert.ok(r.ok, `받아야 한다: ${JSON.stringify(r)}`);
  assert.deepEqual(r.tags, tags);
  return textOf(applyPatches(m.content, r.patches)).replace(/\n$/, "");
}
/** 적용한 내용을 다시 읽은 글자들 */
const reread = (m: PageModel, text: string) => {
  const r = readGlyphs(Uint8Array.from(`${text}\n`, (c) => c.charCodeAt(0)), m.deps.res);
  assert.ok(r !== null);
  return r.glyphs;
};
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("크기 1.5: 앞 /F1 15 Tf, 뒤 /F1 10 Tf [N] TJ, 다음 줄 원점 그대로(갈래 shifted)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td (CD) Tj ET"], fonts));
  assert.equal(m.lines.length, 2);
  // Δ(천분의 일) = 600·(15 − 10)·2 = 6000 → N = 6000 / (10·1) = 600
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf (AB) Tj /F1 10 Tf [600] TJ 0 -20 Td (CD) Tj ET");
  const g = reread(m, out);
  assert.deepEqual(g.map((x) => x.state.size), [15, 15, 10, 10]);
  assert.deepEqual([g[0]!.x, g[0]!.y], [m.read.glyphs[0]!.x, m.read.glyphs[0]!.y]); // 첫 글자 원점 그대로
  for (const k of [2, 3]) assert.deepEqual([g[k]!.x, g[k]!.y], [m.read.glyphs[k]!.x, m.read.glyphs[k]!.y]);
});

test("반올림이 일어나는 크기(9.96264 × 1.2): 앞 Tf 는 exact 값, 뒤 되적기는 9.96264 그대로, 같은 BT 다음 줄 원점·크기 그대로(사전 검토 I1)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 9.96264 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET"], fonts));
  assert.equal(m.lines.length, 2);
  const big = writtenSize(9.96264, 1.2);
  assert.equal(big.text, String(9.96264 * 1.2)); // exact — 넷째 자리 반올림이 아니다
  const out = appliedTags(m, { scale: 1.2 }, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  const n = (600 * (big.value - 9.96264) * 2) / 9.96264;
  assert.equal(out, `BT /F1 9.96264 Tf 100 700 Td /F1 ${big.text} Tf [(AB)] TJ /F1 9.96264 Tf [${n}] TJ [ -30000 (CD)] TJ ET`);
  const g = reread(m, out);
  assert.deepEqual(g.map((x) => x.state.size), [big.value, big.value, 9.96264, 9.96264]);
  for (const k of [2, 3]) { near(g[k]!.x, m.read.glyphs[k]!.x); near(g[k]!.y, m.read.glyphs[k]!.y); }
});

test("크기: 줄 안 Tf 는 크기 피연산자만 배율, N 은 글자마다 제 크기로", async () => {
  const m = await page("(A) Tj /F1 12 Tf (B) Tj 0 -20 Td");
  assert.equal(m.lines.length, 1);
  // Δ = 600·5 + 600·6 = 6600 → N = 6600 / 12 = 550 (줄 뒤 Td 가 있어 펜 보정을 적는다 — ET 바로 앞이면 최소 꼴)
  assert.equal(appliedTags(m, SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj /F1 18 Tf (B) Tj /F1 12 Tf [550] TJ 0 -20 Td ET");
});

test("크기: 줄 안 TJ 숫자도 늘어난 만큼 셈한다(앞뒤 숫자는 끼우는 자리 안에 있을 때만)", async () => {
  // Δ = 600·5·2 − (−200)·5 = 7000 → N = 700
  assert.equal(appliedTags(await page("[(A) -200 (B)] TJ 0 -20 Td"), SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf [(A) -200 (B)] TJ /F1 10 Tf [700] TJ 0 -20 Td ET");
  // 줄이 명령 전체: 앞뒤 숫자도 배율 건 크기로 실행된다 — Δ = 6000 − (−100)·5 − 50·5 = 6250
  assert.equal(appliedTags(await page("[-100 (AB) 50] TJ 0 -20 Td"), SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf [-100 (AB) 50] TJ /F1 10 Tf [625] TJ 0 -20 Td ET");
  // 두 줄이 나눠 쓰는 TJ: 가른 자리 밖의 −30000 은 원래 크기로 실행된다
  const m = await page("[(AB) -30000 (CD) 50] TJ 0 -20 Td");
  assert.equal(m.lines.length, 2);
  const [l0, l1] = m.lines;
  const second = appliedTags(m, SCALE15, ["shifted"], l1!.first, l1!.last);
  assert.equal(second, "BT /F1 10 Tf 100 700 Td [(AB) -30000 ] TJ /F1 15 Tf [(CD) 50] TJ /F1 10 Tf [575] TJ 0 -20 Td ET");
  const first = appliedTags(m, SCALE15, ["shifted"], l0!.first, l0!.last);
  assert.equal(first, "BT /F1 10 Tf 100 700 Td /F1 15 Tf [(AB)] TJ /F1 10 Tf [600] TJ [ -30000 (CD) 50] TJ 0 -20 Td ET");
  const g = reread(m, first);
  for (const k of [2, 3]) near(g[k]!.x, m.read.glyphs[k]!.x);
});

test("크기를 줄이는 배율: N 은 음수", async () => {
  assert.equal(appliedTags(await page("(AB) Tj 0 -20 Td"), { scale: 0.5 }, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 5 Tf (AB) Tj /F1 10 Tf [-600] TJ 0 -20 Td ET");
});

test("크기: ET/BT·Tm·T* 를 걸친 줄은 format-ops(색은 받는다) — 줄 안 Td·TD 만 있는 줄은 받는다(과제 5 확장)", async () => {
  for (const [body, size] of [
    ["(AB) Tj ET BT /F1 10 Tf 112 700 Td (C) Tj", false], ["(AB) Tj 1 0 0 1 112 700 Tm (C) Tj", false], ["(AB) Tj 0 TL T* 12 0 Td (C) Tj", false],
    ["(AB) Tj 12 0 Td (C) Tj", true], ["(AB) Tj 12 0 TD (C) Tj", true],
  ] as const) {
    const m = await page(body);
    assert.equal(m.lines.length, 1, body);
    const at = (s: boolean) => scanSpan(m.content, m.read, 0, 2, { color: !s, bold: false, size: s }).ok;
    assert.deepEqual([at(false), at(true)], [true, size], body);
  }
});

// ── 줄 안 Td·TD(과제 5 확장 — 라운드 1a): 토막마다 tx 에 앞 토막이 늘어난 만큼 더하고, 줄 뒤에서 Tlm·펜을 원본으로 되돌린다 ──

test("크기 + 낱말마다 Td: tx 에 앞 토막의 늘어난 전진과 늘어난 틈을 더하고(ty 그대로), 줄 뒤 -S 0 Td 와 [N] TJ 로 Tlm·펜을 되돌린다", async () => {
  // A(600)·B·C 가 Td 12 로 떨어진 줄. 토막마다 Δ = 0.6·(15 − 10) = 3, 틈 = 12 − 6 = 6 → tx' = 12 + 3 + 0.5·6 = 18(수정 2), S = 12. P = 6 → N = −600
  const m = await page("(A) Tj 12 0 Td (B) Tj 12 0 Td (C) Tj 0 -20 Td (D) Tj");
  assert.equal(m.lines.length, 2);
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj 18 0 Td (B) Tj 18 0 Td (C) Tj /F1 10 Tf -12 0 Td [-600] TJ 0 -20 Td (D) Tj ET");
  const g = reread(m, out);
  assert.deepEqual(g.map((x) => x.x), [100, 118, 136, 124]); // 줄 첫 글자 기준 1.5 배(낱말 틈 6 → 9), 다음 줄 D 는 원본 자리(124)
  assert.deepEqual(g.map((x) => x.y), [700, 700, 700, 680]);
  near(g[3]!.x, m.read.glyphs[3]!.x);
});

test("크기 + TD: tx 만 고치고 ty(그래서 TL = −ty)는 그대로, 같은 BT 다음 줄(T*)의 원점 그대로", async () => {
  const m = await page("(A) Tj 12 0 TD (B) Tj 0 -20 Td 20 TL T* (C) Tj");
  assert.equal(m.lines.length, 2);
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj 18 0 TD (B) Tj /F1 10 Tf -6 0 Td [-600] TJ 0 -20 Td 20 TL T* (C) Tj ET");
  const g = reread(m, out);
  near(g[2]!.x, m.read.glyphs[2]!.x);
  near(g[2]!.y, m.read.glyphs[2]!.y);
});

test("크기 + Td: 토막의 TJ 숫자·줄 안 Tf 도 그 토막의 Δ 에 들고, 줄이 TJ 가운데서 끝나면 같은 TJ 의 뒤 글자 원점 그대로", async () => {
  // 토막 0: A(600) + 숫자 −200 → 전진 8, Δ = 3 + 1 = 4, 틈 = 12 − 8 = 4 → tx' = 12 + 4 + 2 = 18. 토막 1: Tf 12 로 B → P = 7.2 → N = −1000·7.2/12 = −600
  const m = await page("[(A) -200] TJ 12 0 Td /F1 12 Tf [(B) -30000 (CD)] TJ");
  assert.equal(m.lines.length, 2);
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf [(A) -200] TJ 18 0 Td /F1 18 Tf [(B)] TJ /F1 12 Tf -6 0 Td [-600] TJ [ -30000 (CD)] TJ ET");
  const g = reread(m, out);
  for (const k of [2, 3]) { near(g[k]!.x, m.read.glyphs[k]!.x); near(g[k]!.y, m.read.glyphs[k]!.y); }
});

test("크기: 줄 끝이 ET 바로 앞이면 Tf 되적기만(최소 꼴 — 글자 행렬·펜은 ET 에서 버려진다), 줄 안 Td 가 있어도 없어도", async () => {
  assert.equal(appliedTags(await page("(A) Tj 12 0 Td (B) Tj"), SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj 18 0 Td (B) Tj /F1 10 Tf ET");
  assert.equal(appliedTags(await page("(AB) Tj"), SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf (AB) Tj /F1 10 Tf ET");
  // ET 앞이라도 줄 끝이 찍기 명령 가운데면(뒤 글자가 같은 명령에 남는다) 최소 꼴이 아니다
  const m = await page("[(AB) -30000 (CD)] TJ");
  assert.match(appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last), / \/F1 10 Tf \[600\] TJ \[ -30000 \(CD\)\] TJ ET$/);
  // ET 와 이름이 비슷한 낱말(ETx 같은 것은 없지만 EMC 등)은 ET 가 아니다
  assert.match(appliedTags(await page("/P BMC (AB) Tj EMC"), SCALE15, ["shifted"]), /\/F1 10 Tf \[600\] TJ EMC ET$/);
});

test("색 + 크기: 앞 = 채움 → Tf, 뒤 = 채움 되적기 → Tf 되적기 → 펜 보정", async () => {
  assert.equal(
    appliedTags(await page("(AB) Tj 0 -20 Td"), { color: "#ff0000", scale: 1.5 }, ["shifted"]),
    "BT /F1 10 Tf 100 700 Td 1 0 0 rg /F1 15 Tf (AB) Tj 0 g /F1 10 Tf [600] TJ 0 -20 Td ET",
  );
});

test("굵게 + 크기: 획 굵기는 배율을 건(실제로 쓴) 크기로 — 줄 앞과 줄 안 Tf 뒤 모두(D7, 사전 검토 M9)", async () => {
  const m = await page("(A) Tj /F1 12 Tf (B) Tj 0 -20 Td");
  assert.equal(
    appliedTags(m, { bold: true, scale: 1.5 }, ["shifted", "bold"]),
    `BT /F1 10 Tf 100 700 Td 0 G ${w(15)} w 1 j [] 0 d 2 Tr /F1 15 Tf (A) Tj /F1 18 Tf ${w(18)} w (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr /F1 12 Tf [550] TJ 0 -20 Td ET`,
  );
});

test("크기: 펜 보정을 셈할 수 없으면(끝 글자 장평 0) format-ops", async () => {
  const m = await page("0 Tz (AB) Tj 100 Tz");
  assert.deepEqual(plan(m, SCALE15), { ok: false, reason: "format-ops" });
});

test("크기: 줄 안 Tf 뒤의 TJ 숫자는 그 Tf 의 크기로 셈한다", async () => {
  // Δ = 600·5 + 600·6 − (−200)·6 = 7800 → N = 7800 / 12 = 650
  const m = await page("(A) Tj /F1 12 Tf [(B) -200] TJ 0 -20 Td");
  assert.equal(m.lines.length, 1);
  assert.equal(appliedTags(m, SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj /F1 18 Tf [(B) -200] TJ /F1 12 Tf [650] TJ 0 -20 Td ET");
});

test("크기: 줄 안에 읽지 못하는 Tf(피연산자 하나)가 있으면 format-ops", async () => {
  const m = await page("(A) Tj /F1 Tf /F1 12 Tf (B) Tj");
  assert.equal(m.lines.length, 1);
  assert.deepEqual(plan(m, SCALE15), { ok: false, reason: "format-ops" });
});

// ── 과제 5 수정 1(검토 Minor 1·2): 시험 빈틈 ──

test("크기: 줄 밖 장평(50 Tz)이면 TJ 숫자의 늘어난 양도 장평을 곱한다", async () => {
  // ×2, 크기 10 → 20, Th 0.5. Δ = 600·10·0.5·2 − (−200)·10·0.5 = 6000 + 1000 = 7000 → N = 7000 / (10·0.5) = 1400
  const m = await page("50 Tz [(A) -200 (B)] TJ 0 -20 Td");
  assert.equal(m.lines.length, 1);
  assert.equal(appliedTags(m, { scale: 2 }, ["shifted"]), "BT /F1 10 Tf 100 700 Td 50 Tz /F1 20 Tf [(A) -200 (B)] TJ /F1 10 Tf [1400] TJ 0 -20 Td ET");
});

test("크기: 줄 안 Tf 가 글꼴을 바꾸면 되적기는 끝 글자의 글꼴·크기(/F2 12 Tf), 앞은 첫 글자의 글꼴", async () => {
  const two = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }), F2: simpleFont(c, { widths: W }) });
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj /F2 12 Tf (B) Tj 0 -20 Td ET"], two));
  assert.equal(m.lines.length, 1);
  // Δ = 600·5 + 600·6 = 6600 → N = 6600 / 12 = 550
  assert.equal(appliedTags(m, SCALE15, ["shifted"]), "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj /F2 18 Tf (B) Tj /F2 12 Tf [550] TJ 0 -20 Td ET");
});

// ── 과제 5 수정 2: 낱말 사이 Td 틈도 배율로(tx' = tx + Δ + (k − 1)·틈) — 줄 첫 글자 기준으로 고르게 키운 꼴 ──

test("크기 + Td 틈 0.3em: ×1.5 면 틈도 1.5 배(tx' = 1.5·9 = 13.5), 다시 읽은 줄 글에 공백이 남는다", async () => {
  // A 100~106, B 109(틈 3). Δ = 3, 틈 = 9 − 6 = 3 → tx' = 9 + 3 + 1.5 = 13.5, S = 4.5, P = 6 → N = −600
  const m = await page("(A) Tj 9 0 Td (B) Tj 0 -20 Td (C) Tj");
  assert.equal(m.lines[0]!.text, "A B");
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf (A) Tj 13.5 0 Td (B) Tj /F1 10 Tf -4.5 0 Td [-600] TJ 0 -20 Td (C) Tj ET");
  const g = reread(m, out);
  assert.deepEqual(g.map((x) => x.x), [100, 113.5, 109]);
});

test("크기 + Td 틈: ×0.5 면 틈도 반(tx' = 4.5), 첫 글자가 찍기 가운데여도 그 펜에서 틈을 센다", async () => {
  const m = await page("(A) Tj 9 0 Td (B) Tj 0 -20 Td (C) Tj");
  assert.equal(appliedTags(m, { scale: 0.5 }, ["shifted"], m.lines[0]!.first, m.lines[0]!.last),
    "BT /F1 10 Tf 100 700 Td /F1 5 Tf (A) Tj 4.5 0 Td (B) Tj /F1 10 Tf 4.5 0 Td [-600] TJ 0 -20 Td (C) Tj ET");
  // 서식 첫 글자 B 가 (XB) 의 가운데: lead = 5(X 의 폭 500 — 기본값). 틈 = 21 − 5 − 6 = 10 → ×1.5: tx' = 21 + 3 + 5 = 29(C 129, B 끝 114 → 틈 15)
  const mid = await page("(XB) Tj 21 0 Td (C) Tj 0 -20 Td (D) Tj");
  assert.equal(appliedTags(mid, SCALE15, ["shifted"], 1, 2),
    "BT /F1 10 Tf 100 700 Td (X) Tj /F1 15 Tf (B) Tj 29 0 Td (C) Tj /F1 10 Tf -8 0 Td [-600] TJ 0 -20 Td (D) Tj ET");
});

test("크기 + Td 틈: 첫 글자 펜(lead)은 첫 Td 의 틈에서만 뺀다(둘째 Td 는 앞 토막이 펜 0 에서 시작)", async () => {
  // lead 5. 첫 Td: 틈 = 21 − 5 − 6 = 10 → 29. 둘째 Td: 틈 = 9 − 6 = 3 → 9 + 3 + 1.5 = 13.5. S = 8 + 4.5 = 12.5, P = 6
  const m = await page("(XB) Tj 21 0 Td (C) Tj 9 0 Td (D) Tj 0 -20 Td (A) Tj");
  assert.equal(appliedTags(m, SCALE15, ["shifted"], 1, 3),
    "BT /F1 10 Tf 100 700 Td (X) Tj /F1 15 Tf (B) Tj 29 0 Td (C) Tj 13.5 0 Td (D) Tj /F1 10 Tf -12.5 0 Td [-600] TJ 0 -20 Td (A) Tj ET");
});

test("크기 + 음수 틈(겹쳐 놓은 낱말 — 0.5em 안으로 되돌아가는 Td): 틈도 배율로 늘어 em 대비 같은 비율로 받는다", async () => {
  // AB 100~112, C 109(틈 −3 = −0.3em). ×1.5: Δ = 6, 틈 −3 → tx' = 9 + 6 − 1.5 = 13.5 → C 113.5, AB 끝 118 → 틈 −4.5 = −0.3em
  const m = await page("(AB) Tj 9 0 Td (C) Tj 0 -20 Td (D) Tj");
  assert.equal(m.lines[0]!.last - m.lines[0]!.first, 2);
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td /F1 15 Tf (AB) Tj 13.5 0 Td (C) Tj /F1 10 Tf -4.5 0 Td [-600] TJ 0 -20 Td (D) Tj ET");
  near(reread(m, out)[3]!.x, m.read.glyphs[3]!.x);
});

test("크기 + Td + 줄 밖 장평(50 Tz): 줄 끝 펜 보정 N 은 끝 장평으로 나눈다 — 같은 TJ 의 뒤 글자 원점 그대로(과제 5 재검토 m3)", async () => {
  // A(600)·Th 0.5: 전진 3, Δ = 0.6·5·0.5 = 1.5, 틈 = 6 − 3 = 3 → tx' = 6 + 1.5 + 1.5 = 9, S = 3. 끝 토막 B: P = 600·10·0.5 = 3000
  // → N = −3000 / (10·0.5) = −600(장평 항을 빼면 −300 이 되어 C 가 1.5 왼쪽으로 온다)
  const m = await page("50 Tz (A) Tj 6 0 Td [(B) -30000 (C)] TJ");
  assert.equal(m.lines.length, 2);
  const out = appliedTags(m, SCALE15, ["shifted"], m.lines[0]!.first, m.lines[0]!.last);
  assert.equal(out, "BT /F1 10 Tf 100 700 Td 50 Tz /F1 15 Tf (A) Tj 9 0 Td [(B)] TJ /F1 10 Tf -3 0 Td [-600] TJ [ -30000 (C)] TJ ET");
  const g = reread(m, out);
  near(g[2]!.x, m.read.glyphs[2]!.x);
  near(g[2]!.y, m.read.glyphs[2]!.y);
});

// ── 과제 12a(조정자 판정 (가)): 형제 q/Q 블록·균형 q/Q — 다시 들어가는 q 뒤에 줄 앞 명령, 깊이 −1 에는 끼우지 않는다 ──

const raw = async (content: string): Promise<PageModel> => modelOf(await lineDoc([content], fonts));
function appliedRaw(m: PageModel, format: LineFormat, tags: string[] = []): string {
  const r = plan(m, format);
  assert.ok(r.ok, `받아야 한다: ${JSON.stringify(r)}`);
  assert.deepEqual(r.tags, tags);
  return textOf(applyPatches(m.content, r.patches)).replace(/\n$/, "");
}

test("형제 블록의 색: 다시 들어가는 q 뒤에 새 색, 깊이 −1 의 채움 명령 뒤에는 끼우지 않는다, 되적기는 끝 블록 안", async () => {
  const m = await raw("q BT /F1 10 Tf 100 700 Td (A) Tj ET Q 0 0 1 rg q 1 0 0 1 6 0 cm BT /F1 10 Tf 100 700 Td (B) Tj ET Q");
  assert.equal(m.lines.length, 1);
  assert.equal(appliedRaw(m, RED),
    "q BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj ET Q 0 0 1 rg q 1 0 0 rg 1 0 0 1 6 0 cm BT /F1 10 Tf 100 700 Td (B) Tj 0 0 1 rg ET Q");
});

test("형제 블록 안의 원본 색은 그 뒤에 새 색을 다시 적는다(블록 여럿)", async () => {
  const m = await raw("q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q 0 1 0 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q q BT /F1 10 Tf 112 700 Td (C) Tj ET Q");
  assert.equal(appliedRaw(m, RED),
    "q BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj ET Q q 1 0 0 rg 0 1 0 rg 1 0 0 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q q 1 0 0 rg BT /F1 10 Tf 112 700 Td (C) Tj 0 g ET Q");
});

test("균형 q/Q 의 색: 블록 안 원본 색 뒤에만 다시 적고 q 뒤에는 끼우지 않는다", async () => {
  const m = await raw("BT /F1 10 Tf 100 700 Td (A) Tj ET q 0 0 1 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.equal(appliedRaw(m, RED),
    "BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj ET q 0 0 1 rg 1 0 0 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj 0 g ET");
});

test("형제 블록의 굵게: 다시 들어가는 q 뒤에 그 블록 첫 글자의 획 색·굵기(글자 행렬로만 — cm 과 무관), 깊이 −1 의 Tf 뒤에는 끼우지 않는다", async () => {
  const m = await raw("q BT /F1 10 Tf 100 700 Td (A) Tj ET Q /F1 7 Tf q 2 0 0 2 0 0 cm BT /F1 5 Tf 53 350 Td (B) Tj ET Q");
  assert.equal(m.lines.length, 1);
  const w = (size: number) => fmt(BOLD_STROKE_EM * size);
  assert.equal(appliedRaw(m, { bold: true }, ["bold"]),
    `q BT /F1 10 Tf 100 700 Td 0 G ${w(10)} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr (A) Tj ET Q /F1 7 Tf q 0 G ${w(5)} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr 2 0 0 2 0 0 cm BT /F1 5 Tf ${w(5)} w 53 350 Td (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET Q`);
});

test("형제 블록의 굵게: 블록 끝의 채움 명령 뒤에는 다음 블록 글자의 획을 적지 않는다(다시 들어가는 q 가 그 블록의 줄 앞 명령을 다시 적는다)", async () => {
  const m = await raw("q BT /F1 10 Tf 100 700 Td (A) Tj 0 0 1 rg ET Q q BT /F1 10 Tf 106 700 Td (B) Tj ET Q");
  const w = fmt(BOLD_STROKE_EM * 10);
  assert.equal(appliedRaw(m, { bold: true }, ["bold"]),
    `q BT /F1 10 Tf 100 700 Td 0 G ${w} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr (A) Tj 0 0 1 rg ET Q q 0 G ${w} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr BT /F1 10 Tf ${w} w 106 700 Td (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr ET Q`);
});

test("형제 블록 줄에서 채움+획 모드(2·6) 글자와 채움만(0·4) 글자가 섞이면 색은 format-mode(획 색을 블록마다 따로 정하지 않는다 — 표본 문서에서 찾은 꼴)", async () => {
  const m = await raw("q 0 G 0 g BT /F1 10 Tf 2 Tr 1 w 100 700 Td (AB) Tj ET Q q 0 G 0 g BT /F1 10 Tf 112 700 Td (C) Tj ET Q");
  assert.deepEqual(plan(m, RED), { ok: false, reason: "format-mode" });
  // 모드 2 가 블록 바깥(범위 앞)에서 정해져 모든 블록이 이으면 섞이지 않아 받는다 — 획 색도 다시 들어가는 q 뒤에 함께 적는다
  const all = await raw("BT 2 Tr ET q 0 G 0 g BT /F1 10 Tf 1 w 100 700 Td (AB) Tj ET Q q 0 G 0 g BT /F1 10 Tf 112 700 Td (C) Tj ET Q");
  assert.match(appliedRaw(all, RED), /ET Q q 1 0 0 rg 1 0 0 RG 0 G 1 0 0 RG 0 g 1 0 0 rg BT/);
});
