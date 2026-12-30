// src/engine/paragraph-shape.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_MAX_LINES } from "../core/paragraph-limits.ts";
import { looksJustified, plainLine, shapeOf } from "./paragraph-shape.ts";
import { chainAt } from "./paragraph-chain.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const model = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }), F2: simpleFont(c, { widths: W, embedded: true }) })));
/** 세 줄 문단(간격 12) + 멀리 떨어진 한 줄 */
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";

test("chainAt: 같은 조각·크기·왼쪽 끝·고른 간격의 줄을 위 → 아래로 묶는다", async () => {
  const m = await model(PARA);
  assert.deepEqual(chainAt(m, 0), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 1), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 2), [0, 1, 2]);
  assert.deepEqual(chainAt(m, 3), [3]); // 멀리 떨어진 줄은 혼자
});

test("chainAt: 간격이 0.5pt 넘게 다르면 끊고, 첫 줄 들여쓰기는 받는다", async () => {
  const m = await model("BT /F1 10 Tf 110 700 Td (AAA) Tj -10 -12 Td (BBB) Tj 0 -12 Td (CCC) Tj 0 -12.7 Td (ABC) Tj ET");
  assert.deepEqual(chainAt(m, 1), [0, 1, 2]);
});

test("chainAt: 조각이 다른 줄·왼쪽 끝이 1pt 넘게 다른 본문 줄은 묶지 않는다", async () => {
  const font = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td (BBB) Tj /F2 10 Tf 0 -12 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(font, 0), [0, 1]);
  const left = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td (BBB) Tj 1.2 -12 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(left, 0), [0, 1]);
});

test("shapeOf: 문단의 왼쪽 끝·오른쪽 끝·간격·본뜰 글자", async () => {
  const m = await model(PARA);
  const r = shapeOf(m, [0, 1, 2]);
  assert.ok(r.ok);
  assert.equal(r.shape.left, 100);
  assert.equal(r.shape.firstLeft, 100);
  assert.equal(r.shape.pitch, 12);
  assert.equal(r.shape.right, 142); // "AAA BBB" = 7 글자 × 6pt
  assert.equal(r.shape.base, m.read.glyphs[m.lines[2]!.first]);
});

test("shapeOf: 줄이 둘 미만·없는 줄·차례가 아래 → 위면 shape", async () => {
  const m = await model(PARA);
  for (const lines of [[0], [0, 9], [2, 1, 0], [0, 0]]) assert.deepEqual(shapeOf(m, lines), { ok: false, reason: "shape" });
});

test("shapeOf: 줄마다 Tw 가 다르면 justified, 줄 안에서 상태가 섞이면 mixed", async () => {
  const tw = await model("BT /F1 10 Tf 100 700 Td 1 Tw (AAA BBB) Tj 0 -12 Td 2 Tw (CCC AAA) Tj 0 -12 Td 0 Tw (BBB) Tj ET");
  assert.deepEqual(shapeOf(tw, [0, 1, 2]), { ok: false, reason: "justified" });
  const mixed = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 1 0 0 rg (B) Tj 0 g 0 -12 Td (CCC) Tj ET"); // 한 줄 안에서 채움색이 바뀐다
  const r = shapeOf(mixed, [0, 1]);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.reason, "mixed");
});

test("looksJustified: 마지막 줄을 뺀 줄이 둘 이상이고 80% 이상이 0.5pt 안일 때만", () => {
  assert.equal(looksJustified([200, 150]), false); // 뺀 줄이 하나(D20)
  assert.equal(looksJustified([200, 200.3, 120]), true);
  assert.equal(looksJustified([200, 190, 120]), false);
  assert.equal(looksJustified([200, 200, 200, 200, 180, 90]), true); // 4/5
  assert.equal(looksJustified([200, 200, 200, 180, 90]), false); // 3/4
});

// ---- 검토 반영(과제 1 수정 1): 문턱 안쪽은 받고 바로 바깥은 거절한다 ----
test("chainAt: 왼쪽 끝 0.6pt 차·간격 12.3 은 허용치 안이라 받는다(문턱 바로 밖 1.2pt·12.7 은 거절 — 위 시험)", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td (BBB) Tj 0.6 -12.3 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(m, 0), [0, 1, 2]);
});

test("chainAt: 첫 줄 들여쓰기는 4em(40pt) 이내면 받고 45pt 면 거절한다(줄이 겹치게 길다)", async () => {
  const ok = await model("BT /F1 10 Tf 135 700 Td (AAA BBB) Tj -35 -12 Td (AAA BBB CCC) Tj 0 -12 Td (CCC AAA BBB) Tj ET");
  assert.deepEqual(chainAt(ok, 2), [0, 1, 2]);
  const over = await model("BT /F1 10 Tf 145 700 Td (AAA BBB) Tj -45 -12 Td (AAA BBB CCC) Tj 0 -12 Td (CCC AAA BBB) Tj ET");
  assert.deepEqual(chainAt(over, 2), [1, 2]);
});

test("shapeOf: 오른쪽 끝이 고른 줄(꼴로 본 양쪽 맞춤)은 Tw 가 같아도 justified", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AAAAA) Tj 0 -12 Td (BBBBB) Tj 0 -12 Td (CC) Tj ET");
  assert.deepEqual(shapeOf(m, [0, 1, 2]), { ok: false, reason: "justified" });
});

test("shapeOf: 글자 크기(Tf)만 달라 유효 크기는 같은 줄, 잘라내기 세대가 다른 줄은 mixed", async () => {
  // 위 줄 Tf 10 × Tm 배율 2, 아래 줄 Tf 20 × 배율 1 — 유효 크기는 20 으로 같고 Tf 크기만 다르다
  const size = await model("BT /F1 10 Tf 2 0 0 2 100 700 Tm (AAA) Tj ET BT /F1 20 Tf 1 0 0 1 100 676 Tm (BBB) Tj ET");
  const r = shapeOf(size, [0, 1]);
  assert.equal(!r.ok && r.reason, "mixed");
  const clip = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj ET 0 0 600 800 re W n BT /F1 10 Tf 100 688 Td (BBB) Tj ET");
  const c = shapeOf(clip, [0, 1]);
  assert.equal(!c.ok && c.reason, "mixed");
});

test("shapeOf: 막힌 줄은 blocked 와 줄 번호·까닭, 줄 안 기준선이 어긋난 줄은 shape, 같은 글꼴을 두 이름으로 쓴 줄은 unnamed-font", async () => {
  const blocked = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -12 Td 3 Tr (BBB) Tj ET");
  assert.deepEqual(shapeOf(blocked, [0, 1]), { ok: false, reason: "blocked", line: 1, block: "invisible" });
  const skew = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 1 0 0 1 118 700.5 Tm (BBB) Tj 0 -12 Td (CCC) Tj ET");
  assert.equal(plainLine(skew, skew.lines[0]!), "shape");
  assert.deepEqual(shapeOf(skew, [0, 1]), { ok: false, reason: "shape", line: 0 });
  // 한 글꼴 사전을 /F1·/F3 두 이름으로 건 쪽 — 상태(글꼴 신원)는 같고 이름만 달라 이름을 믿을 수 없다
  const alias = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (AAA) Tj /F3 10 Tf (BBB) Tj 0 -12 Td /F1 10 Tf (CCC) Tj ET"], (c) => {
    const f = simpleFont(c, { widths: W, embedded: true });
    return { F1: f, F3: f };
  }));
  assert.equal(plainLine(alias, alias.lines[0]!), "unnamed-font");
  assert.deepEqual(shapeOf(alias, [0, 1]), { ok: false, reason: "unnamed-font", line: 0 });
});

test("shapeOf: 줄 수 상한(200)을 넘으면 shape", async () => {
  // 오른쪽 끝이 제각각이어야(양쪽 맞춤으로 보이지 않아야) 상한만 시험된다
  const rows = Array.from({ length: PARAGRAPH_MAX_LINES + 5 }, (_, i) => `(${"A".repeat(1 + (i % 3))}) Tj T*`).join(" ");
  const m = await model(`BT /F1 2 Tf 3 TL 100 700 Td ${rows} ET`);
  const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  assert.equal(shapeOf(m, upTo(PARAGRAPH_MAX_LINES)).ok, true);
  assert.deepEqual(shapeOf(m, upTo(PARAGRAPH_MAX_LINES + 1)), { ok: false, reason: "shape" });
});

// 과제 2 고침 1(조정자): 줄마다 Tm 가로 배율이 다른(글꼴 늘이기식 양쪽 맞춤) 줄은 같은 상태가 아니다 — 실제 표본(arxiv 3쪽)의 1.016·1.02
const TM_SCALES = (a: number, b: number): string => `BT /F1 10 Tf ${a} 0 0 1 100 700 Tm (AAA BBB) Tj ET BT /F1 10 Tf ${b} 0 0 1 100 688 Tm (CCC) Tj ET`;

test("shapeOf: 줄마다 글 행렬의 선형 부분(Tm·CTM)이 다르면 mixed, 같으면 받는다", async () => {
  const diff = shapeOf(await model(TM_SCALES(1.016, 1.02)), [0, 1]);
  assert.equal(!diff.ok && diff.reason, "mixed");
  const same = shapeOf(await model(TM_SCALES(1.02, 1.02)), [0, 1]);
  assert.equal(same.ok, true, JSON.stringify(same));
});

test("chainAt: 글 행렬의 가로 배율이 다른 줄은 잇지 않는다(같으면 잇는다)", async () => {
  assert.deepEqual(chainAt(await model(TM_SCALES(1.016, 1.02)), 0), [0]);
  assert.deepEqual(chainAt(await model(TM_SCALES(1.02, 1.02)), 0), [0, 1]);
});

// 과제 2 고침 2(검토 M1): Tm 은 같고 CTM 가로 배율만 다른 두 줄도 mixed — 열쇠가 CTM 을 무시하면 이 시험이 실패해야 한다
test("shapeOf: Tm 이 같고 CTM 가로 배율만 다른 줄(1.016·1.02)은 mixed", async () => {
  const m = await model("q 1.016 0 0 1 0 0 cm BT /F1 10 Tf 100 700 Td (AAA BBB) Tj ET Q q 1.02 0 0 1 0 0 cm BT /F1 10 Tf 100 688 Td (CCC) Tj ET Q");
  const r = shapeOf(m, [0, 1]);
  assert.equal(!r.ok && r.reason, "mixed");
});

// 크기 0·음수 줄은 줄 묶기가 먼저 막는다(untrusted·rotated) — 그래서 shapeOf 로는 plainLine 의 새 검사가 가려진다.
// 막힘이 없다고 가정한 줄(block: null)로 plainLine 을 직접 불러 그 검사 자체를 본다
const unblocked = (m: Awaited<ReturnType<typeof model>>) => ({ ...m.lines[0]!, block: null });

test("plainLine·shapeOf: 크기 0 줄은 문단에 들지 못한다(전진이 0 이라 줄 나눔이 무너진다)", async () => {
  const m = await model("BT /F1 0 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj ET");
  assert.equal(m.read.glyphs[0]!.sizePt, 0);
  assert.equal(plainLine(m, unblocked(m)), "shape");
  const s = shapeOf(m, [0, 1]);
  assert.equal(!s.ok && s.reason, "blocked");
});

test("plainLine·shapeOf: 음수 크기 줄은 문단에 들지 못한다", async () => {
  const m = await model("BT /F1 -10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj ET");
  assert.ok(m.read.glyphs[0]!.state.size < 0);
  assert.equal(plainLine(m, unblocked(m)), "shape"); // sizePt·unitPt 는 절댓값이라 양수 — Tf 크기 부호로 막는다
  const s = shapeOf(m, [0, 1]);
  assert.equal(!s.ok && s.reason, "blocked");
});
