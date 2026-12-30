// 서식 거절의 q/Q 몫 재기(4단계 B 과제 12a)의 순수 셈: 줄 갈래(엔진의 scanSpan·spanQShape·planFormat 을 그대로 쓰는지)와 두 무게의 전체.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addPage, classifyFormat, evenPick, judgeFormat, newCounts, rates, summarize } from "./line-qq-probe.mjs";
import { pageCommands } from "../../src/engine/line-format-span.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "../../src/engine/test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600 }, 32, 126);
const fonts = (c) => ({ F1: simpleFont(c, { widths: W }) });
const model = async (content) => modelOf(await lineDoc([content], fonts));
const of = (m, key) => classifyFormat(m, m.lines[0], pageCommands(m.content), key);

test("classifyFormat: 받지 않는 걸친 q/Q 는 qq(꼴), 형제 블록은 색·굵게 ok(꼴 both)·크기 qq, 그 밖 명령은 other(원인), q/Q 가 없으면 ok(none)", async () => {
  const down = await model("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.deepEqual(of(down, "color"), { kind: "qq", sub: "down", shape: "down" });
  const both = await model("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q BT /F1 10 Tf 112 700 Td (C) Tj ET Q");
  assert.deepEqual(of(both, "bold"), { kind: "ok", sub: "both", shape: "both" }); // 과제 12a — 형제 블록
  assert.deepEqual(of(both, "size"), { kind: "qq", sub: "both", shape: "both" });
  const gs = await model("BT /F1 10 Tf 100 700 Td (AB) Tj ET /G0 gs BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.deepEqual(of(gs, "color"), { kind: "other", sub: "gs", shape: "none" });
  const plain = await model("BT /F1 10 Tf 100 700 Td (ABC) Tj ET");
  for (const key of ["color", "bold", "size"]) assert.deepEqual(of(plain, key), { kind: "ok", sub: "none", shape: "none" });
});

test("addPage·rates·summarize: 서식마다 갈래 셈, 줄 무게와 문서 무게(문서마다 ÷ 고칠 수 있는 줄)", async () => {
  const m = await model("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET");
  const c = addPage(addPage(newCounts(), m), null);
  assert.deepEqual([c.pages, c.unreadablePages, c.editable], [2, 1, 2]);
  assert.deepEqual(c.needs.color, { ok: { none: 1 }, qq: { down: 1 }, other: {}, plan: {} });
  const r = rates(c.needs.color, c.editable);
  assert.deepEqual([r.refused, r.refusedRate, r.qq, r.qqShare, r.balancedShare, r.shapes.down], [1, 0.5, 1, 1, 0, 1]);
  const other = { ...newCounts(), editable: 4, needs: { color: { ok: { none: 4 }, qq: {}, other: {}, plan: {} }, bold: { ok: {}, qq: {}, other: {}, plan: {} }, size: { ok: {}, qq: {}, other: {}, plan: {} } } };
  const s = summarize([{ name: "a", counts: c }, { name: "b", counts: other }, { name: "c", skip: "열지 못함" }]);
  assert.deepEqual([s.docs, s.skipped, s.editable], [2, 1, 6]);
  assert.equal(s.byLine.color.refusedRate, 1 / 6);
  assert.equal(s.byDoc.color.refusedRate, 0.5 / 2); // 문서 a 0.5, 문서 b 0
});

test("evenPick·judgeFormat: 고르게 고르기, 실제 서식 단계의 판정(받음 ok·거절 까닭)", async () => {
  assert.deepEqual(evenPick(3, 10), [0, 1, 2]);
  assert.deepEqual(evenPick(20, 4), [0, 5, 10, 15]);
  const m = await model("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q BT /F1 10 Tf 112 700 Td (C) Tj ET Q BT /F1 10 Tf 50 50 Td (ABC) Tj ET");
  const line = m.lines.findIndex((l) => m.read.glyphs[l.first].y === 700);
  assert.deepEqual(["color", "bold", "size"].map((k) => judgeFormat(m, line, k)), ["ok", "ok", "format-ops"]);
});
