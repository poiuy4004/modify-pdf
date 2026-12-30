// 크기 거절 비율 재기(4단계 B 과제 5 Step 0)의 순수 셈: 줄 갈래(엔진의 scanSpan·sizeBlockers 를 그대로 쓰는지)와 문서·전체 셈.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addPage, classifyLine, comboKey, newCounts, summarize, withRates } from "./line-size-probe.mjs";
import { lineDoc, modelOf, simpleFont, widthsOf } from "../../src/engine/test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600 }, 32, 126);
const fonts = (c) => ({ F1: simpleFont(c, { widths: W }) });
const model = async (content) => modelOf(await lineDoc([content], fonts));
const only = (m) => { assert.equal(m.lines.length, 1); return m.lines[0]; };

test("classifyLine: 줄 안 Td 만이면 ok(확장 전이면 거절 — before), Tm·BT·ET 는 size, 줄 안 gs 는 other(원인 gs), 자리 명령이 없으면 ok", async () => {
  const td = await model("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td (C) Tj ET");
  assert.deepEqual(classifyLine(td, only(td)), { kind: "ok", blockers: [], moves: ["Td"], before: true, cause: null });
  // 줄 안 cm 은 색 범위가 받으므로(과제 12a) other 가 아니다 — 이 줄은 BT/ET 로 크기가 막힌다
  const cm = await model("BT /F1 10 Tf 100 700 Td (AB) Tj ET 1 0 0 1 0 0 cm BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.equal(classifyLine(cm, only(cm)).kind, "size");
  const gs = await model("BT /F1 10 Tf 100 700 Td (AB) Tj ET /G0 gs BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.deepEqual(classifyLine(gs, only(gs)), { kind: "other", blockers: [], moves: [], before: false, cause: "gs" });
  const ok = await model("BT /F1 10 Tf 100 700 Td (AB) Tj 0 Tc (C) Tj ET");
  assert.deepEqual(classifyLine(ok, only(ok)), { kind: "ok", blockers: [], moves: [], before: false, cause: null });
  const et = await model("BT /F1 10 Tf 100 700 Td (AB) Tj ET BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.deepEqual(classifyLine(et, only(et)), { kind: "size", blockers: ["ET", "BT"], moves: ["Td"], before: true, cause: null });
  // 범위는 받지만 계획이 거절(끝 글자 장평 0 — 보정을 셈할 수 없다)
  const plan = await model("BT /F1 10 Tf 100 700 Td 0 Tz (AB) Tj 100 Tz ET");
  assert.equal(classifyLine(plan, only(plan)).kind, "plan");
});

test("addPage: 고칠 수 없는 줄(block)은 세지 않고, 읽지 못한 쪽은 따로 센다. 연산자별은 줄 수", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td (C) Tj 0 -20 Td 12 0 Td (A) Tj 3 Tr (B) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET");
  const blocked = m.lines.filter((l) => l.block !== null).length;
  assert.ok(blocked >= 1, "보이지 않는 글자가 든 줄은 block 이 있어야 한다");
  const c = addPage(addPage(newCounts(), m), null);
  assert.equal(c.pages, 2);
  assert.equal(c.unreadablePages, 1);
  assert.equal(c.lines, m.lines.length);
  assert.equal(c.editable, m.lines.length - blocked);
  assert.equal(c.size + c.plan + c.ok + c.other, c.editable);
  assert.deepEqual([c.size, c.sizeBefore, c.movesAccepted], [0, 1, 1]); // 줄 안 Td 줄은 이제 받는다(확장 전이면 거절)
  assert.deepEqual(c.byOp, {});
  assert.deepEqual(c.byCombo, {});
  assert.deepEqual(c.otherByCause, {});
});

test("withRates·summarize: 비율과 전체(SKIP 문서는 수에 넣지 않는다), 분모 0 이면 null", () => {
  const a = { ...newCounts(), pages: 2, lines: 10, editable: 8, size: 2, plan: 1, ok: 4, other: 1, sizeBefore: 4, movesAccepted: 2, byOp: { Td: 2, Tm: 1 }, byCombo: { Td: 1, "BT+ET+Tm": 1 }, otherByCause: { cm: 1 } };
  const b = { ...newCounts(), pages: 1, lines: 4, editable: 2, size: 0, ok: 2, other: 0, sizeBefore: 1, byOp: {}, otherByCause: { cm: 2, Do: 1 } };
  const s = summarize([{ name: "a", counts: withRates(a) }, { name: "b", counts: withRates(b) }, { name: "c", skip: "열지 못함" }]);
  assert.deepEqual([s.docs, s.skipped, s.editable, s.size, s.plan, s.ok, s.other, s.sizeBefore, s.movesAccepted], [2, 1, 10, 2, 1, 6, 1, 5, 2]);
  assert.equal(s.sizeRate, 0.2);
  assert.equal(s.refusedRate, 0.3);
  assert.equal(s.sizeBeforeRate, 0.5);
  assert.equal(s.sizeOfFormattable, 2 / 9);
  assert.deepEqual(s.otherByCause, { cm: 3, Do: 1 });
  assert.deepEqual(s.byOp, { Td: 2, Tm: 1 });
  assert.deepEqual(s.byCombo, { Td: 1, "BT+ET+Tm": 1 });
  assert.equal(withRates(newCounts()).sizeRate, null);
});

test("comboKey: 크기를 막은 연산자 묶음의 열쇠(정렬해 + 로 잇는다)", () => {
  assert.equal(comboKey(["Td", "ET", "BT"]), "BT+ET+Td");
  assert.equal(comboKey(["Tm"]), "Tm");
});
