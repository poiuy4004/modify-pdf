// 문단 도장(5단계 D 과제 6 — 계획 D2·D4·D5·D6·D33): 새 줄을 ET 뒤 q BT … ET Q 로 찍고, 줄 엔진의 확인 넷이 찍은 글자를 셈에 넣는다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { PARAGRAPH_STAMP_TOL_PT } from "../core/paragraph-limits.ts";
import { applyLineEdits, relayoutLine } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { checkEdits } from "./line-requests.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { flowParagraph } from "./paragraph-flow.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { anchorOf, buildStamp, type StampPlan } from "./paragraph-stamp.ts";
import { lineDoc, modelOf, textOf } from "./test-support/line-docs.ts";
import { carry, erase, PARA, stampAt, stampDoc as doc, stampFonts as fonts } from "./test-support/paragraph-stamp-docs.ts";

test("도장: 가운데 줄을 지우고 새 줄을 찍으면 받아지고, 다시 묶은 줄에 그 글이 있다", async () => {
  const m = await doc(PARA);
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB"))], relayoutLine);
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  assert.equal(r.after.glyphs.length, m.read.glyphs.length - 6 + 5); // "CCC AA" 6 글자를 지우고 "CC BB" 5 글자를 찍는다(이 폭표에는 공백 글자가 있다)
  const lines = groupLines(r.after, m.deps.rotate);
  assert.deepEqual(lines.map((l) => l.text).sort(), ["AAA BBB", "ABC", "BBB", "CC BB"].sort());
  assert.match(textOf(r.content), /ET q BT \/F1 10 Tf 0 Tc 0 Tw 100 Tz 0 Ts 0 Tr 0 g 1 0 0 1 100 688 Tm \[<43><43><20><42><42>\] TJ ET Q/);
});

test("도장: 마지막 줄이 그대로여도(계획이 도장뿐) 실린다, 뒤 블록 글자의 원점은 그대로", async () => {
  const m = await doc(PARA);
  const r = applyLineEdits(m, [erase(m, 0), carry(m, 2, stampAt(m, [0, 1, 2], 0, "BBB AAA"))], relayoutLine);
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  const tail = r.after.glyphs.at(-1)!, was = m.read.glyphs.at(-1)!;
  assert.deepEqual([tail.text, tail.x, tail.y], [was.text, was.x, was.y]);
});

test("도장 확인: 기대 원점이 어긋난 도장은 그 줄을 verify 로 거절한다", async () => {
  const m = await doc(PARA);
  const good = stampAt(m, [0, 1, 2], 1, "CC BB");
  const bad: StampPlan = { ...good, glyphs: good.glyphs.map((g, i) => (i === 0 ? { ...g, x: g.x + 1 } : g)) };
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, bad)], relayoutLine);
  assert.deepEqual(r.outcomes[1], { ok: false, reason: "verify" });
});

test("도장 확인: 줄 글 기대가 다르면(다시 묶은 줄이 다르면) 거절한다", async () => {
  const m = await doc(PARA);
  const good = stampAt(m, [0, 1, 2], 1, "CC BB");
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, { ...good, lines: [{ text: "CC  BB", count: good.count }] })], relayoutLine);
  assert.equal(r.outcomes[1]!.ok, false);
});

test("도장: 같은 ET 자리의 두 도장은 실은 줄 번호 차례로 놓이고 둘 다 받아진다(D5)", async () => {
  // 한 BT 블록에 두 문단(간격이 달라 따로 묶인다)
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET");
  const a = stampAt(m, [0, 1], 1, "AA"), b = stampAt(m, [2, 3], 3, "BB");
  assert.equal(a.at, b.at);
  const r = applyLineEdits(m, [{ ...erase(m, 1), stamp: a }, { ...erase(m, 3), stamp: b }], relayoutLine); // 두 문단 모두 마지막 줄을 지우며 도장을 싣는다
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  assert.deepEqual(groupLines(r.after, m.deps.rotate).map((l) => l.text), ["AAA BBB", "BBB AAA", "AA", "BB"]);
});

test("도장: 줄 패치가 같은 자리에 끼워 넣으면(차례가 모호) 그 도장의 줄을 verify 로 거절한다(D5)", async () => {
  const m = await doc(PARA);
  const good = stampAt(m, [0, 1, 2], 1, "CC BB");
  // 같은 자리의 끼워 넣기를 줄 패치로 흉내 낸다(실제 계획에서는 드물다 — stampClash 의 갈래를 고정한다)
  const clash: StampPlan = { ...good };
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, clash)], (model, line, segs, enc) => {
    const p = relayoutLine(model, line, segs, enc);
    return p.ok && p.plan !== null ? { ok: true, plan: { ...p.plan, patches: [...p.plan.patches, { start: good.patch.start, end: good.patch.start, bytes: new Uint8Array([0x20]) }] } } : p;
  });
  assert.deepEqual(r.outcomes[1], { ok: false, reason: "verify" });
});

test("도장: 채움이 아닌 렌더 모드(Tr 1)는 unpaintable(D6)", async () => {
  // Tr 3 줄은 줄 묶기가 invisible 로 먼저 막는다 — 막히지 않는 Tr 1 로 본다
  const m1 = await doc("BT /F1 10 Tf 1 Tr 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET");
  const s1 = shapeOf(m1, [0, 1]);
  assert.ok(s1.ok);
  const f = flowParagraph(m1, s1.shape, "AAA");
  assert.ok(f.ok);
  const r = buildStamp(m1, s1.shape.base, anchorOf(m1, m1.lines[1]!)!, [{ x: 100, y: 700, line: f.lines[0]! }]);
  assert.deepEqual(r, { ok: false, reason: "unpaintable" });
});

test("도장: 수치를 깎지 않고 적는다(D33) — 소수 여섯 자리 Tf·Tz·Tc, 긴 줄, 축소 cm 안에서도 받아진다", async () => {
  const bodies = [
    "BT /F1 9.96264 Tf 94.736847 Tz 0.00012 Tc 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET",
    "q 0.24 0 0 0.24 0 0 cm BT /F1 41.66667 Tf 99.99999 Tz 50 TL 400 2900 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET Q",
    `BT /F1 10 Tf 12 TL 1.00004 0 0 1.00004 20 700 Tm (${"AAA ".repeat(19)}BBB) Tj T* (${"CCC ".repeat(19)}AA) Tj T* (BBB) Tj ET`,
  ];
  for (const body of bodies) {
    const m = await doc(body);
    const second = m.lines[1]!.text;
    const stamp = stampAt(m, [0, 1, 2], 1, second.replace("CCC", "CC"));
    const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stamp)], relayoutLine);
    assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true], body);
  }
  // 첫 꼴: 장평·크기·자간이 원본 피연산자 그대로 적힌다(fmt 였으면 94.7368·9.9626·0.0001)
  const m = await doc(bodies[0]!);
  const text = textOf(applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC AA"))], relayoutLine).content);
  assert.match(text, /q BT \/F1 9\.96264 Tf 0\.00012 Tc 0 Tw 94\.736847 Tz 0 Ts/);
  // 장평은 원본 피연산자의 짧은 표기로(hScale × 100 = 50.00399999999999 가 아니라 50.004)
  const m2 = await doc(bodies[0]!.replace("94.736847 Tz", "50.004 Tz"));
  const r2 = applyLineEdits(m2, [erase(m2, 1), carry(m2, 2, stampAt(m2, [0, 1, 2], 1, "CC AA"))], relayoutLine);
  assert.deepEqual(r2.outcomes.map((o) => o.ok), [true, true]);
  assert.match(textOf(r2.content), / 50\.004 Tz 0 Ts/);
  // 셋째 꼴의 전제: Tm 배율 1.00004 를 1e-4 로 깎으면(→ 1) 줄 끝 글자의 원점이 허용 오차보다 더 어긋난다
  const long = await doc(bodies[2]!);
  const end = long.read.glyphs[long.lines[1]!.last]!;
  assert.ok((end.x - 20) * (1 - 1 / 1.00004) > PARAGRAPH_STAMP_TOL_PT);
});

test("도장: 내용 스트림이 둘이고 닻 ET 가 첫 스트림의 마지막 낱말이어도 첫 스트림 끝에 붙어 쓰이고 다시 읽힌다", async () => {
  const pdf = await lineDoc([["BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET", "BT /F1 10 Tf 100 600 Td (ABC) Tj ET"]], fonts);
  const m = await modelOf(pdf);
  const stamp = stampAt(m, [0, 1, 2], 1, "CC BB");
  const leaf = pdf.getPage(0).node;
  const before = readPageContent(pdf.context, leaf)!;
  assert.equal(before.parts.length, 2);
  assert.equal(stamp.patch.start, before.parts[0]!.end, "시험의 전제: 닻이 첫 스트림의 끝(이음 바이트 앞)");
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stamp)], relayoutLine);
  assert.deepEqual(r.outcomes.map((o) => o.ok), [true, true]);
  const secondRaw = before.parts[1]!.raw;
  writePageContent(pdf.context, leaf, before, r.patches);
  // 저장·다시 열기 뒤에도 같은 바이트: 첫 스트림만 새로 쓰고 그 끝이 도장, 둘째 스트림은 원래 객체 그대로
  const again = await PDFDocument.load(await pdf.save({ useObjectStreams: false }), { updateMetadata: false });
  const now = readPageContent(again.context, again.getPage(0).node)!;
  assert.deepEqual(now.bytes, r.content);
  assert.match(textOf(now.bytes.subarray(now.parts[0]!.start, now.parts[0]!.end)), /ET q BT .* TJ ET Q$/);
  const afterLeaf = readPageContent(pdf.context, leaf)!;
  assert.equal(afterLeaf.parts[1]!.raw, secondRaw);
  const reread = readGlyphs(now.bytes, m.deps.res)!;
  assert.deepEqual(groupLines(reread, m.deps.rotate).map((l) => l.text), ["AAA BBB", "BBB", "CC BB", "ABC"]);
});

test("도장은 엔진 안에서만 싣는다: 요청 꼴 검사(checkEdits)는 stamp 키가 든 편집을 받지 않는다", async () => {
  const m = await doc(PARA);
  const stamp = stampAt(m, [0, 1, 2], 1, "CC BB");
  assert.doesNotThrow(() => checkEdits([erase(m, 1)]));
  assert.throws(() => checkEdits([{ ...erase(m, 1), stamp }]));
});
