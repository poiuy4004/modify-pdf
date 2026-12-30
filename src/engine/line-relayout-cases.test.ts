// 다시 놓기의 덧붙인 시험(과제 8 — 관리자 지시 3~6): 장평·Tm 배율·돈 쪽, 꼬리의 명령, 줄 끝 되돌림의 여러 꼴, 내용 스트림 경계, 머리 유지, 다른 사전
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLineEdits, commitPlans, linePageInfo, pageModel, relayoutLine } from "./line-apply.ts";
import { planLineEdit } from "./line-plan.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { lineDoc, modelOf, readPage, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { groupLines } from "./line-group.ts";
import { foldSpaces } from "./line-verify-text.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900, Z: 600, " ": 300 }, 32, 126);
const PRINTED = "BT /F1 10 Tf 50 50 Td (ABCW ) Tj ET";
const docOf = (streams: readonly string[]) => lineDoc([streams], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
const model = async (body: string) => modelOf(await docOf([`BT /F1 10 Tf 100 700 Td ${body} ET ${PRINTED}`]));
const run = async (body: string, text: string, line = 0) => {
  const m = await model(body);
  return { m, r: applyLineEdits(m, [{ line, print: m.lines[line]!.print, text }], relayoutLine) };
};
const verdict = (r: ReturnType<typeof applyLineEdits>) => (r.outcomes[0]!.ok ? r.outcomes[0]!.verdict : r.outcomes[0]!.reason);
const round = (x: number) => Math.round(x * 1000) / 1000;
const xs = (r: ReturnType<typeof applyLineEdits>, n: number) => r.after.glyphs.slice(0, n).map((g) => [g.text, round(g.x), round(g.y)]);

test("장평 50: 폭 차도 절반 — 뒤 글자를 1.5pt 민다", async () => {
  const { r } = await run("50 Tz (ABA) Tj", "AWA");
  assert.deepEqual(verdict(r), { tags: ["shifted"], erased: 0, overflow: false });
  assert.deepEqual(xs(r, 3), [["A", 100, 700], ["W", 103, 700], ["A", 107.5, 700]]);
});

test("Tm 배율 2: 숫자는 글자 공간 단위, 줄 안의 Td 는 Tlm 배율로 나눠 옮긴다", async () => {
  const { r } = await run("2 0 0 2 100 700 Tm (AB) Tj 12 0 Td (A) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4), [["A", 100, 700], ["W", 112, 700], ["B", 130, 700], ["A", 142, 700]]); // 뒤의 A: 124 → 142(W 전진 18pt)
  assert.match(textOf(r.content), /\(AWB\) Tj 21 0 Td \(A\) Tj/); // 18pt / 배율 2 = 9 → 12 + 9
});

test("돈 쪽(/Rotate 90 + 돌린 CTM): 진행 방향(+y)으로 밀고 Td 는 CTM 역으로 옮긴다", async () => {
  const base = await modelOf(await docOf(["q 0 1 -1 0 612 0 cm BT /F1 10 Tf 100 300 Td (AB) Tj 12 0 Td (A) Tj ET Q", PRINTED]));
  // 쪽 회전이 없으면 이 줄은 돈 글(과제 5 가 막는다)
  assert.equal(base.lines[0]!.block, "rotated");
  const m = pageModel(base.content, { ...base.deps, rotate: 90 })!;
  assert.equal(m.lines[0]!.block, null);
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AWBA" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4), [["A", 312, 100], ["W", 312, 106], ["B", 312, 115], ["A", 312, 121]]);
  assert.match(textOf(r.content), /21 0 Td \(A\) Tj/);
});

test("돌린 글 줄은 다시 놓기 전에 막힌다(과제 5)", async () => {
  const { r } = await run("0 1 -1 0 100 700 Tm (ABA) Tj", "AWA");
  assert.equal(verdict(r), "blocked");
});

test("꼬리의 q·Q·cm 은 bad-layout, 표시 내용(BDC·EMC)은 받는다", async () => {
  assert.equal(verdict((await run("(AB) Tj q Q (A) Tj", "AWBA")).r), "bad-layout");
  assert.equal(verdict((await run("(AB) Tj 1 0 0 1 0 0 cm (A) Tj", "AWBA")).r), "bad-layout");
  const { r } = await run("/Span <</MCID 0>> BDC (AB) Tj EMC (A) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4).map(([, x]) => x), [100, 106, 115, 121]);
});

test("꼬리의 Do 는 받는다(폼은 바깥 펜을 쓰지 않는다)", async () => {
  // Do 는 자원이 없어 그리지 못해도 읽기는 넘긴다 — 명령 훑기가 Do 를 막지 않고, 뒤 글자를 민다
  const { r } = await run("(AB) Tj /X0 Do (A) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4).map(([, x]) => x), [100, 106, 115, 121]);
});

test("줄 끝 되돌림: T* 앞에 되돌리는 Td 를 끼운다", async () => {
  const { r } = await run("20 TL (AB) Tj 12 0 Td (A) Tj T* (C) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 5)[4], ["C", 112, 680]);
  assert.match(textOf(r.content), /21 0 Td \(A\) Tj +-9 0 Td T\*/);
});

test("줄 끝 되돌림: ' 앞에 되돌리는 Td 를 끼운다", async () => {
  const { r } = await run("20 TL (AB) Tj 12 0 Td (A) Tj (C) '", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 5)[4], ["C", 112, 680]);
  assert.match(textOf(r.content), /Tj -9 0 Td\(C\) '/); // 끼운 낱말 뒤가 구분 글자 "(" 라 공백을 더하지 않는다(tokenPatch)
});

test("줄 끝 되돌림: TD 는 tx 만 고치고 ty(→ TL)는 그대로", async () => {
  const { r } = await run("(AB) Tj 12 0 Td (A) Tj -12 -20 TD (C) Tj T* (B) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 6).slice(4), [["C", 100, 680], ["B", 100, 660]]);
  assert.match(textOf(r.content), /-21 -20 TD/);
});

test("내용 스트림 경계를 건너는 꼬리: 패치는 명령 안에서만이라 스트림을 합쳐 적고, 다시 읽으면 줄 밖은 그대로", async () => {
  const doc = await docOf(["BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td", "(A) Tj -12 -20 Td (C) Tj ET", PRINTED]);
  const m = await modelOf(doc);
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AWBA" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf)!, r.patches);
  const back = (await readPage(doc))!;
  assert.deepEqual(back.glyphs.slice(0, 5).map((g) => [g.text, round(g.x), round(g.y)]), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700], ["C", 100, 680]]);
});

test("머리 유지 + 꼬리 다시 놓기: 앞의 같은 폭 치환은 원점 유지(replaced 약속), 뒤에서부터 다시 놓는다", async () => {
  const m = await model("(AB) Tj (AB) Tj");
  const p = planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "ACAWB" }, relayoutLine);
  assert.ok(p.ok && p.plan !== null);
  const plan = p.ok ? p.plan! : null;
  assert.deepEqual([...plan!.replaced.keys()], [1]);
  assert.equal(plan!.replaced.get(1)!.text, "C");
  assert.deepEqual(plan!.moved, [3, 3]);
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "ACAWB" }], relayoutLine);
  assert.deepEqual(xs(r, 5).map(([t, x]) => [t, x]), [["A", 100], ["C", 106], ["A", 112], ["W", 118], ["B", 127]]);
  assert.match(textOf(r.content), /\(AC\) Tj \(AWB\) Tj/);
});

test("다른 사전의 글자를 넣으면 그 자리에서 폰트를 바꿨다 되돌리고 뒤를 민다", async () => {
  // 찍힌 글자 집합은 줄의 글자에서 고른다(과제 6·7) — 줄 안에 F2 의 Z 가 있다
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td (AB) Tj /F2 10 Tf (Z) Tj ET`], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", widths: W, embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", widths: W, embedded: true }),
  }));
  const m = await modelOf(doc);
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AZBZ" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\(A\) Tj \/F2 10 Tf \[<5A>\] TJ \/F1 10 Tf \(B\) Tj \/F2 10 Tf \(Z\) Tj/);
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], ["Z", 106], ["B", 112], ["Z", 118]]);
});

test("띄어 쓰지 않은 TJ: 조각 앞에 새 글자의 조각과 숫자를 끼운다(표본 gimhae 꼴)", async () => {
  // 이 꼴에서 끼우는 숫자 25 는 "()" 뒤라 앞 숫자와 맞닿지 않는다 — 붙은 숫자 회귀는 과제 8 수정 1(C1)의 띄우기 시험들이 지킨다
  // (보강 5 검토 Minor 1 — 과제 16 에서 이름과 주석을 고침)
  // C 앞에 W 넣기: W 는 C 의 원래 자리(앞 경계 틈 0.5pt 유지 — 보강 5), W→C 는 새 쌍이라 줄의 영문 쌍(0·0.5pt)의 중앙값 0.25pt 를 이어받는다.
  // 조각 "(C)" 앞에 W 조각과 숫자를 끼운다(보강 5 전에는 "C 를 W 로" 치환이 이 꼴을 냈다 — 이제 치환은 원래 자리를 지켜 숫자가 없다)
  const { r } = await run("[(AB)-50(C)]TJ", "ABWC");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.match(textOf(r.content), /\[\(AB\) -50 \(W\)-50\(\) 25 \(C\)\]TJ/);
  assert.deepEqual(xs(r, 4).map(([, x]) => x), [100, 106, 112.5, 121.75]);
});

test("띄어 쓰지 않은 ' 앞에 끼우는 되돌림 Td 는 앞 낱말과 붙지 않는다", async () => {
  const { r } = await run("20 TL (AB) Tj 12 0 Td (A)Tj(C)'", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 5)[4], ["C", 112, 680]);
});

test("편집 뒤 확인은 옮긴 범위 새 글자들의 글을 계획한 글과 견준다(과제 8 보강)", async () => {
  const m = await model("(ABCA) Tj");
  const p = planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "ACA" }, relayoutLine);
  assert.ok(p.ok && p.plan !== null);
  const plan = p.ok ? p.plan! : null;
  assert.deepEqual(plan!.movedText, ["C", "A"]);
  assert.equal(commitPlans(m, [plan!]).ok, true);
  // 손으로 만든 틀린 계획: B 대신 C 를 지운다 — 글자 수·옮긴 범위 밖 원점은 맞고 글만 "ABA" 로 틀리다
  const at = textOf(m.content).indexOf("(ABCA)") + 3;
  const wrong = { ...plan!, patches: [{ start: at, end: at + 1, bytes: new Uint8Array(0) }] };
  assert.deepEqual(commitPlans(m, [wrong]), { ok: false, line: 0, reason: "verify" });
});

// 글자 묶음(BT…ET) 경계를 건너는 꼬리(과제 8 보강) ─────────────────────────────────────────────

test("두 글자 묶음에 걸친 줄의 가운데를 지우면 새 묶음의 첫 Td 를 옮긴다", async () => {
  const { r } = await run("(ABC) Tj ET BT 118 700 Td (AB) Tj", "ACAB");
  assert.deepEqual(verdict(r), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], ["C", 106], ["A", 112], ["B", 118]]);
  assert.match(textOf(r.content), /ET BT 112 700 Td \(AB\) Tj/);
});

test("두 글자 묶음에 걸친 줄에 넣으면 새 묶음의 첫 Td 를 민다, 그 묶음 안의 뒤 Td 는 되돌린다", async () => {
  const { r } = await run("(AB) Tj ET BT 112 700 Td (A) Tj 0 -20 Td (C) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 5), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700], ["C", 112, 680]]);
  assert.match(textOf(r.content), /ET BT 121 700 Td \(A\) Tj -9 -20 Td \(C\) Tj/);
});

test("두 글자 묶음에 걸친 줄 전부를 지운다", async () => {
  const { r } = await run("(AB) Tj ET BT 112 700 Td (A) Tj ET BT 100 680 Td (C) Tj", "");
  assert.deepEqual(verdict(r), { tags: ["erased"], erased: 3, overflow: false });
  assert.deepEqual(xs(r, 1), [["C", 100, 680]]);
});

test("새 글자 묶음의 첫 자리 명령이 Tm 이면 Tm 의 e 를 옮긴다", async () => {
  const { r } = await run("(AB) Tj ET BT 1 0 0 1 112 700 Tm (A) Tj", "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4).map(([, x]) => x), [100, 106, 115, 121]);
  assert.match(textOf(r.content), /BT 1 0 0 1 121 700 Tm/);
});

test("경계 사이의 q·Q·cm·그리기·색·글자 상태·표시 내용은 건너고, Do·gs 는 bad-layout(보강 2)", async () => {
  const ok = await run("(AB) Tj ET 0 g 0 Tc /P BMC EMC q 1 0 0 1 0 0 cm 0 0 5 5 re f 1 w Q BT 112 700 Td (A) Tj", "AWBA");
  assert.deepEqual(xs(ok.r, 4).map(([, x]) => x), [100, 106, 115, 121]);
  // 묶음 안에서는 받는 Do 도 묶음 사이에서는 받지 않는다(그린 결과를 모른다). gs 는 폰트·상태를 바꿀 수 있다
  assert.equal(verdict((await run("(AB) Tj ET /X0 Do BT 112 700 Td (A) Tj", "AWBA")).r), "bad-layout");
  assert.equal(verdict((await run("(AB) Tj ET /G0 gs BT 112 700 Td (A) Tj", "AWBA")).r), "bad-layout");
});

/** 한글 문서 꼴: 글자 묶음마다 q … BT … ET Q 로 감싼다 */
const wrapped = async (blocks: readonly string[], between = "") =>
  modelOf(await docOf([blocks.map((b, i) => `${i > 0 ? between : ""}q BT /F1 10 Tf ${b} ET Q`).join(" "), PRINTED]));
const edit1 = (m: Awaited<ReturnType<typeof modelOf>>, text: string) => applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text }], relayoutLine);

test("q … BT … ET Q 로 감싼 묶음에 걸친 줄: 가운데 지우기·넣기·줄 전부 지우기(보강 2)", async () => {
  const m = await wrapped(["100 700 Td (ABC) Tj", "118 700 Td (AB) Tj", "100 680 Td (C) Tj"]);
  const del = edit1(m, "ACAB");
  assert.deepEqual(verdict(del), { tags: ["erased", "shifted"], erased: 1, overflow: false });
  assert.deepEqual(xs(del, 5), [["A", 100, 700], ["C", 106, 700], ["A", 112, 700], ["B", 118, 700], ["C", 100, 680]]);
  assert.match(textOf(del.content), /ET Q q BT \/F1 10 Tf 112 700 Td \(AB\) Tj/);
  const ins = edit1(m, "AWBCAB");
  assert.equal(ins.outcomes[0]!.ok, true);
  assert.deepEqual(xs(ins, 7).map(([t, x]) => [t, x]), [["A", 100], ["W", 106], ["B", 115], ["C", 121], ["A", 127], ["B", 133], ["C", 100]]);
  const all = edit1(m, "");
  assert.deepEqual(verdict(all), { tags: ["erased"], erased: 5, overflow: false });
  assert.deepEqual(xs(all, 1), [["C", 100, 680]]);
});

test("묶음 사이 Q q 0.5 0 0 0.5 0 0 cm: 둘째 묶음의 Td 는 그 묶음의 CTM 배율로 δ / 0.5 를 더한다(보강 2)", async () => {
  const m = await modelOf(await docOf(["q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q 0.5 0 0 0.5 0 0 cm BT /F1 20 Tf 224 1400 Td (A) Tj ET Q", PRINTED]));
  assert.equal(m.lines[0]!.text, "ABA");
  const r = edit1(m, "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700]]);
  assert.match(textOf(r.content), /BT \/F1 20 Tf 242 1400 Td \(A\) Tj/); // 9pt / 0.5 = 18 → 224 + 18
});

test("새 묶음 안 첫 자리 명령과 찍기 사이에 cm 이 끼면 bad-layout(보강 2)", async () => {
  const m = await wrapped(["100 700 Td (AB) Tj", "112 700 Td 1 0 0 1 0 0 cm (A) Tj"]);
  assert.equal(m.lines[0]!.text, "ABA");
  assert.equal(verdict(edit1(m, "AWBA")), "bad-layout");
});

test("새 글자 묶음이 자리 명령 없이 바로 찍으면(원점 = CTM 원점) bad-layout", async () => {
  const m = await modelOf(await docOf(["q 1 0 0 1 100 700 cm BT /F1 10 Tf -12 0 Td (AB) Tj ET BT (A) Tj ET Q", PRINTED]));
  assert.equal(m.lines[0]!.text, "ABA");
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AWBA" }], relayoutLine);
  assert.equal(verdict(r), "bad-layout");
});

test("CTM 배율 0.5 쪽: 새 묶음의 Td 는 CTM 만 거친 절대 자리라 δ / 0.5 를 더한다", async () => {
  const m = await modelOf(await docOf(["q 0.5 0 0 0.5 0 0 cm BT /F1 20 Tf 200 1400 Td (AB) Tj ET BT 224 1400 Td (A) Tj ET Q", PRINTED]));
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AWBA" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700]]);
  assert.match(textOf(r.content), /BT 242 1400 Td \(A\) Tj/);
});

// 띄어 쓰지 않은 원본에서 끼운 낱말의 앞뒤(검토 C1 — 과제 8 수정 1) ─────────────────────────────────────

const unspaced = async (body: string, text: string) => {
  const { r } = await run(body, text);
  assert.equal(r.outcomes[0]!.ok, true, body);
  return { head: textOf(r.content).split(" ET BT /F1 10 Tf 50 50")[0]!, at: xs(r, 5).map(([t, x]) => `${t}@${x}`).join(" ") };
};

test("줄 끝 펜 되돌림 숫자는 뒤 숫자와 띄운다: [(AB)-3000(C)]TJ 의 줄 끝 지우기·넣기(검토 C1)", async () => {
  const del = await unspaced("[(AB)-3000(C)]TJ", "A");
  assert.equal(del.head, "BT /F1 10 Tf 100 700 Td [(A) -600 -3000(C)]TJ");
  assert.equal(del.at, "A@100 C@142 A@50 B@56 C@62");
  const ins = await unspaced("[(AB)-3000(C)]TJ", "ABW");
  assert.equal(ins.head, "BT /F1 10 Tf 100 700 Td [(ABW) 900 -3000(C)]TJ");
});

test("띄어 쓰지 않은 원본의 다른 방출 지점: Td 피연산자 바꾸기, T* 앞 Td 끼우기, 숫자 지우기(검토 C1)", async () => {
  assert.equal((await unspaced("(AB)Tj 12 0 Td(A)Tj", "AWBA")).head, "BT /F1 10 Tf 100 700 Td (AWB)Tj 21 0 Td(A)Tj");
  assert.equal((await unspaced("20 TL(AB)Tj 12 0 Td(A)Tj T*(C)Tj", "AWBA")).head, "BT /F1 10 Tf 100 700 Td 20 TL(AWB)Tj 21 0 Td(A)Tj -9 0 Td T*(C)Tj");
  const drop = await unspaced("[(A)-50(B)-30(C)]TJ", "AC");
  assert.equal(drop.head, "BT /F1 10 Tf 100 700 Td [(A)-50()(C)]TJ");
  assert.equal(drop.at, "A@100 C@106.5 A@50 B@56 C@62");
});

// 검토 Minor 1·2 를 죽이는 시험(과제 8 수정 1) ─────────────────────────────────────────────────────

test("차를 흡수하는 Tm 의 틀은 CTM 선형만이다: CTM 0.5 + Tm 배율 2 에서 e 에 δ / 0.5 를 더한다(검토 Minor 1)", async () => {
  // Tm 은 Tlm 을 통째로 바꾸므로 e 는 CTM 만 거친다 — 찍기 틀(Tlm·CTM = 1)로 나누면 233 이 된다
  const m = await modelOf(await docOf(["q 0.5 0 0 0.5 0 0 cm BT /F1 10 Tf 2 0 0 2 200 1400 Tm (AB) Tj ET BT /F1 10 Tf 2 0 0 2 224 1400 Tm (A) Tj ET Q", PRINTED]));
  assert.equal(m.lines[0]!.text, "ABA");
  const r = edit1(m, "AWBA");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700]]);
  assert.match(textOf(r.content), /2 0 0 2 242 1400 Tm \(A\) Tj/);
});

test("앞 묶음의 Td 가 차를 흡수한 뒤 다음 묶음(BT)·Tm 에서 줄 끝 되돌림은 그 묶음에서 민 만큼만(검토 Minor 1 — 탐침 T6)", async () => {
  const bt = await run("(AB) Tj 12 0 Td (A) Tj ET BT 118 700 Td (B) Tj -18 -20 Td (C) Tj", "AWBAB");
  assert.equal(bt.r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(bt.r, 6), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700], ["B", 127, 700], ["C", 100, 680]]);
  assert.match(textOf(bt.r.content), /21 0 Td \(A\) Tj ET BT 127 700 Td \(B\) Tj -27 -20 Td/);
  const tm = await run("(AB) Tj 12 0 Td (A) Tj 1 0 0 1 118 700 Tm (B) Tj -18 -20 Td (C) Tj", "AWBAB");
  assert.equal(tm.r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(tm.r, 6), [["A", 100, 700], ["W", 106, 700], ["B", 115, 700], ["A", 121, 700], ["B", 127, 700], ["C", 100, 680]]);
  assert.match(textOf(tm.r.content), /1 0 0 1 127 700 Tm \(B\) Tj -27 -20 Td/);
});

test("넣는 구간이 크기·장평이 섞인 글자를 지우면 mixed-state(검토 Minor 2)", async () => {
  assert.equal(verdict((await run("(A) Tj /F1 12 Tf (B) Tj", "W")).r), "mixed-state");
  assert.equal(verdict((await run("(A) Tj 50 Tz (B) Tj", "W")).r), "mixed-state");
});

test("이어받은 간격이 앞 글자 전진의 절반보다 더 겹치면 bad-layout(검토 Minor 2)", async () => {
  // A 뒤 간격 −4pt(TJ 400) < −0.5 × 6pt — 새 쌍 A→C 가 이것을 이어받는다
  assert.equal(verdict((await run("[(A) 400 (B) (A) 400 (B)] TJ", "ABABAC")).r), "bad-layout");
  // −2pt(TJ 200)는 받는다
  assert.equal((await run("[(A) 200 (B) (A) 200 (B)] TJ", "ABABAC")).r.outcomes[0]!.ok, true);
});

// 넓은 자간 줄(과제 10 표본 "부 록" → "부부록" — 과제 8 보강 3) ─────────────────────────────────────────

/** 결과를 같은 회전으로 다시 묶은 줄 0 의 글 */
const reread = (r: ReturnType<typeof applyLineEdits>) => groupLines(r.after)[0]!.text;

test("넓은 자간 줄에 글자를 넣어도 새 쌍은 낱말 틈 문턱 아래 간격을 이어받는다 — 다시 묶은 글이 편집 글과 같다(보강 3)", async () => {
  // 모든 쌍이 3pt(0.3em ≥ 가상의 공백 문턱 0.2em) 벌어진 줄: 글은 "A B", "A B C"
  const ins = await run("[(A) -300 (B)] TJ", "AAB");
  assert.equal(ins.r.outcomes[0]!.ok, true);
  assert.equal(reread(ins.r), "AAB");
  const mid = await run("[(A) -300 (B) -300 (C)] TJ", "A B WC");
  assert.equal(mid.r.outcomes[0]!.ok, true);
  assert.equal(reread(mid.r), "A B WC");
  // 가상의 공백을 지우면 그 쌍은 붙는다(전과 같음)
  const del = await run("[(A) -300 (B) -300 (C)] TJ", "ABC");
  assert.equal(reread(del.r), "ABC");
  // 0.6em 줄의 공백을 모두 지우고 넣기(전에는 0.6em 을 이어받아 bad-layout)
  const all = await run("[(A) -600 (B) -600 (A) -600 (B) -600 (A)] TJ", "ABCABA");
  assert.equal(all.r.outcomes[0]!.ok, true);
  assert.equal(reread(all.r), "ABCABA");
});

test("살아남은 가상의 공백 바로 뒤에 넣어도 그 틈을 지킨다(보강 3 — 전에는 꼬리가 공백 뒤에서 시작해 틈이 사라졌다)", async () => {
  // 보통 간격 줄 "A B"(틈 3pt) → "A WB": 구간은 B 앞에서 시작한다
  const { r } = await run("(A) Tj 9 0 Td (B) Tj", "A WB");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(reread(r), "A WB");
  assert.deepEqual(xs(r, 3).map(([t, x]) => [t, x]), [["A", 100], ["W", 109], ["B", 118]]);
});

test("다시 묶은 줄 글 확인(보강 3): 계획의 편집 글과 다시 묶은 글이 다르면 commitPlans 가 bad-layout 으로 알린다", async () => {
  const m = await model("[(A) -300 (B)] TJ");
  const planned = planLineEdit(m, { line: 0, print: m.lines[0]!.print, text: "AAB" }, relayoutLine);
  assert.ok(planned.ok && planned.plan !== null && planned.plan.text === "AAB");
  const p = planned.ok ? planned.plan! : null;
  assert.equal(commitPlans(m, [p!]).ok, true);
  assert.deepEqual(commitPlans(m, [{ ...p!, text: "A AB" }]), { ok: false, line: 0, reason: "bad-layout", actual: "AAB" });
});

test("공백 글자를 지우면 그 앞 틈(문턱 이상)을 지키지 않고 규칙 틈으로 붙인다(보강 3 — 표본 \"기록 진보당사건\")", async () => {
  // B 끝 112 → 공백 글자 115(틈 3pt = 0.3em) → C 118. 공백 글자를 지우면 전에는 C 가 115 에 남아 다시 묶으면 "AB C"
  const { r } = await run("(AB) Tj 15 0 Td ( ) Tj (C) Tj", "ABC");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(reread(r), "ABC");
  assert.deepEqual(xs(r, 3).map(([t, x]) => [t, x]), [["A", 100], ["B", 106], ["C", 112]]);
});

test("지운 글자 앞 커닝이 음수여도 살아남은 가상의 공백은 줄지 않는다(보강 3 — 표본 \"EXECUTIV SUMMARY\")", async () => {
  // A → B 커닝 −1pt, B 끝 111 → C 113.5(틈 2.5pt). B 를 지우면 전에는 틈이 −1 + 2.5 = 1.5pt(< 0.2em)로 줄어 "AC"
  const { r } = await run("[(A) 100 (B)] TJ 13.5 0 Td (C) Tj", "A C");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(reread(r), "A C");
  assert.deepEqual(xs(r, 2).map(([t, x]) => [t, x]), [["A", 100], ["C", 108.5]]);
});

// 모든 계획의 그물·접힌 공백(과제 8 보강 4) ─────────────────────────────────────────────────────────

const outcome = (r: ReturnType<typeof applyLineEdits>) => r.outcomes[0]!;
/** 공백 글자가 쪽 어디에도 찍히지 않은 문서(친 공백은 가상의 공백 — 틈으로 낸다) */
const runGap = async (body: string, text: string) => {
  const m = await modelOf(await docOf([`BT /F1 10 Tf 100 700 Td ${body} ET BT /F1 10 Tf 50 50 Td (ABCW) Tj ET`]));
  return applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text }], relayoutLine);
};

test("원점 유지 계획도 그물에 걸린다: 공백 글자를 같은 폭 글자로 바꿔 가상의 공백이 새로 생기면 bad-layout(보강 4 — 검토 I1)", async () => {
  const WX = widthsOf({ A: 600, B: 600, x: 300, " ": 300 }, 32, 126);
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td [(A ) -1000 (B)] TJ ET BT /F1 10 Tf 50 50 Td (ABx ) Tj ET`], (c) => ({ F1: simpleFont(c, { widths: WX, embedded: true }) })));
  assert.equal(m.lines[0]!.text, "A B");
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AxB" }], relayoutLine);
  assert.equal(verdict(r), "bad-layout"); // 원점 유지로는 "Ax B" 가 된다
});

test("친 공백이 다시 읽으면 접히는 편집: 접은 글로 다시 계획해 남는 글(text)을 싣는다, 접은 글이 원본이면 그대로(보강 4 — 검토 I2)", async () => {
  const same = { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true, text: "A B" };
  for (const text of ["A  B", " A B", "A B "]) assert.deepEqual(outcome(await runGap("[(A) -400 (B)] TJ", text)), same, JSON.stringify(text));
  // 끝 글자를 지워 끝 공백이 남는 편집: 지움으로 받고 남는 글은 "A B"
  const del = await runGap("[(A) -400 (B) -400 (C)] TJ", "A B ");
  assert.deepEqual(outcome(del), { ok: true, verdict: { tags: ["erased"], erased: 2, overflow: false }, unchanged: false, text: "A B" }); // "A B" 로 계획한 판정(공백 + C)
  assert.deepEqual(outcome(await runGap("[(A) -400 (B) -400 (C)] TJ", "A B")), { ok: true, verdict: { tags: ["erased"], erased: 2, overflow: false }, unchanged: false });
  assert.equal(reread(del), "A B");
  // 공백 둘 + 넣기: 접은 글 "A WB" 로 다시 계획한다
  const ins = await runGap("[(A) -400 (B)] TJ", "A  WB");
  assert.deepEqual(outcome(ins), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false, text: "A WB" });
  assert.equal(reread(ins), "A WB");
});

test("접지 않아도 되는 편집은 text 를 싣지 않는다: 공백 글자 둘은 그대로 남는다, NBSP·U+3000 은 접지 않는다(보강 4)", async () => {
  const two = (await run("(A B) Tj", "A  B")).r; // 공백 글자가 찍힌 문서: 친 공백은 공백 글자
  assert.equal(outcome(two).ok, true);
  assert.equal("text" in outcome(two), false);
  assert.equal(reread(two), "A  B");
  assert.equal(foldSpaces("  A  B  "), "A B");
  assert.equal(foldSpaces("A  B　　"), "A  B　　");
});

test("linePageInfo 는 친 글이 아니라 판정이 남긴 글(text)을 줄 글로 낸다(보강 4 검토 Minor 1 — 과제 16)", async () => {
  const m = await modelOf(await docOf([`BT /F1 10 Tf 100 700 Td [(A) -400 (B)] TJ ET BT /F1 10 Tf 50 50 Td (ABCW) Tj ET`]));
  const edits = [{ line: 0, print: m.lines[0]!.print, text: "A  WB" }];
  const r = applyLineEdits(m, edits, relayoutLine);
  const info = linePageInfo(m, edits, r, { rotation: 0, annots: [] });
  assert.equal(info.lines[0]!.text, "A WB"); // 친 글 "A  WB" 가 아니다
});

// 바뀐 구간의 경계 틈(과제 8 보강 5 — 스펙 3.2·8.1-7②) ─────────────────────────────────────────────────────

test("폭이 다른 한 글자 치환: 바꾼 글자 원점은 그대로, 뒤 글자는 정확히 폭 차만큼(경계 틈 유지 — 보강 5)", async () => {
  // A→B 틈 0.3pt, B→C 틈 0: B(6pt)를 W(9pt)로 — W 는 106.3 그대로, C 는 112.3 + 3
  const one = (await run("[(A)-30(B)(C)]TJ", "AWC")).r;
  assert.deepEqual(xs(one, 3).map(([t, x]) => [t, x]), [["A", 100], ["W", 106.3], ["C", 115.3]]);
  // 양쪽 맞춤처럼 틈마다 0.5pt: 뒤 틈도 원래 0.5pt
  const just = (await run("[(A) -50 (B) -50 (C)] TJ", "AWC")).r;
  assert.deepEqual(xs(just, 3).map(([t, x]) => [t, x]), [["A", 100], ["W", 106.5], ["C", 116]]);
});

test("여러 글자로 바꾸기: 앞·뒤 경계 틈은 원래대로, 새 글자끼리만 간격 규칙(보강 5)", async () => {
  // B 를 WW 로: 첫 W 는 B 자리(106.3), W→W 는 규칙(이 쪽의 영문 쌍 0), 둘째 W 끝 → C 는 원래 B→C 틈 0.5pt
  const { r } = await run("[(A)-30(B)-50(C)]TJ", "AWWC");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], ["W", 106.3], ["W", 115.3], ["C", 124.8]]);
});

test("지킨 경계 틈이 가상의 공백 문턱에 닿으면 간격 규칙으로(보강 5 예외 — 공백 글자를 다른 글자로 바꿈)", async () => {
  // B 끝 112 → 공백 글자 115(틈 3pt = 0.3em). 공백 글자를 W 로 바꾸면 원래 앞 틈을 지킬 때 "AB WC" 가 된다 — 규칙 틈(0)으로 붙인다.
  // 뒤 경계(W → C)는 원래 공백 글자 → C 틈 0
  const { r } = await run("(AB) Tj 15 0 Td ( ) Tj (C) Tj", "ABWC");
  assert.equal(r.outcomes[0]!.ok, true);
  assert.equal(reread(r), "ABWC");
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], ["B", 106], ["W", 112], ["C", 121]]);
});

test("앞 구간 지우기 + 뒤 구간 넣기만: 뒤 경계는 간격 규칙이고 앞 구간의 묵은 지운 글자 틈을 쓰지 않는다(보강 5 검토 Minor 2 — 과제 16)", async () => {
  // "." 폭 1pt: B 를 지우고 "." 뒤에 W 를 넣는다. 묵은 지운 글자 B 의 끝(112)에서 Z(113)까지 1pt(0.1em — 가상의 공백 문턱 아래)를
  // 뒤 경계 틈으로 잘못 지키면 Z 가 117 에 간다. 규칙(줄의 쌍이 모두 0)이면 W 끝 116 에 붙는다
  const WD = widthsOf({ A: 600, B: 600, W: 900, Z: 600, ".": 100 }, 32, 126);
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td (AB.Z) Tj ET BT /F1 10 Tf 50 50 Td (ABWZ.) Tj ET`], (c) => ({ F1: simpleFont(c, { widths: WD, embedded: true }) })));
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "A.WZ" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true, JSON.stringify(r.outcomes[0]));
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], [".", 106], ["W", 107], ["Z", 116]]);
});

test("가상의 공백을 지우고 그 자리에 공백 글자(NBSP)를 넣으면 넣은 글자의 앞 틈은 간격 규칙(unspace 제외 — 과제 16 수정 1, 검토 m2)", async () => {
  // 줄 글 "AB C"(B 끝 112 → C 117, 가상의 공백 5pt). 가상의 공백을 NBSP 로 바꾸면 NBSP 는 B 끝에 붙고(112) C 는 NBSP 끝(115).
  // 제외가 없으면 지운 가상의 공백 뒤 새 글자가 원래 앞 틈(B→C 5pt)을 이어받아 NBSP 가 117 에 간다 — 오른쪽 글자가 공백 글자라
  // virtualSpace 가 그 틈을 가리지 않는다(line-group.ts SPACES)
  const WN = widthsOf({ A: 600, B: 600, C: 600, W: 900, " ": 300, " ": 300 }, 32, 160);
  const tu = ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    "1 begincodespacerange <00> <FF> endcodespacerange",
    "5 beginbfchar <41> <0041> <42> <0042> <43> <0043> <57> <0057> <A0> <00A0> endbfchar",
    "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");
  const m = await modelOf(await lineDoc([`BT /F1 10 Tf 100 700 Td [(AB)-500(C)]TJ ET BT /F1 10 Tf 50 50 Td (ABCW\xa0) Tj ET`],
    (c) => ({ F1: simpleFont(c, { widths: WN, last: 160, embedded: true, toUnicode: tu }) })));
  assert.equal(m.lines[0]!.text, "AB C");
  const r = applyLineEdits(m, [{ line: 0, print: m.lines[0]!.print, text: "AB C" }], relayoutLine);
  assert.equal(r.outcomes[0]!.ok, true, JSON.stringify(r.outcomes[0]));
  assert.deepEqual(xs(r, 4).map(([t, x]) => [t, x]), [["A", 100], ["B", 106], [" ", 112], ["C", 115]]);
});
