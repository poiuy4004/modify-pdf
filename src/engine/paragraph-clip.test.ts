// src/engine/paragraph-clip.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageModel } from "./line-apply.ts";
import { clipAt, rowInClip } from "./paragraph-clip.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";
const GROW = "AAA BBB CCC AA BBB AAA CCC"; // 한 줄 는다(늘어난 줄 기준선 664)
const SAME = "AAA BBB CC BB BBB"; // 줄 수 그대로 — 둘째 줄만 다시 찍는다
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

test("클립 사각형 밖으로 늘어나면 clipped 로 거절한다(D34) — 안이면 받는다", async () => {
  const clipped = await doc(`q 90 670 200 45 re W n ${PARA} Q`); // 클립 y 670~715 — 늘어난 줄의 기준선 664 는 밖
  assert.deepEqual(planParagraph(clipped, input(clipped, [0, 1, 2], GROW), FREE), { ok: false, reason: "clipped" });
  const same = planParagraph(clipped, input(clipped, [0, 1, 2], SAME), FREE); // 줄 수 그대로 — 클립 안
  assert.ok(same.ok && same.plan !== null);
  const roomy = await doc(`q 90 600 200 115 re W n ${PARA} Q`);
  const grown = planParagraph(roomy, input(roomy, [0, 1, 2], GROW), FREE);
  assert.ok(grown.ok && grown.plan !== null && grown.plan.verdict.grown === 1);
});

test("사각형이 아닌 클립이면 늘어나는 편집만 거절한다(D34)", async () => {
  const m = await doc(`q 90 600 m 300 600 l 300 720 l 90 720 l h W n ${PARA} Q`);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], GROW), FREE), { ok: false, reason: "clipped" });
  const same = planParagraph(m, input(m, [0, 1, 2], SAME), FREE);
  assert.ok(same.ok && same.plan !== null);
});

test("기운 CTM 아래의 re 클립(사용자 공간 사각형으로 읽지 못함)도 늘어나는 편집을 거절한다 — 안전 쪽", async () => {
  // 45° 돌린 CTM 에서 re 로 클립을 걸고, 역회전으로 CTM 을 되돌린 뒤 글을 쓴다(글은 돌지 않는다)
  const r = Math.SQRT1_2;
  const m = await doc(`q ${r} ${r} ${-r} ${r} 0 0 cm -1000 -1000 3000 3000 re W n ${r} ${-r} ${r} ${r} 0 0 cm ${PARA} Q`);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], GROW), FREE), { ok: false, reason: "clipped" });
});

test("클립 사각형에 일부만 걸친 줄도 clipped(D34) — 가로로 오른쪽이 넘침 / 기준선은 안이나 판정 상자 아래가 넘침", async () => {
  const narrow = await doc(`q 90 600 45 115 re W n ${PARA} Q`); // 클립 x 90~135 — 다시 나눈 둘째 줄의 오른쪽이 밖, 기준선은 안
  assert.deepEqual(planParagraph(narrow, input(narrow, [0, 1, 2], "AAA BBB CCC AAA BBB"), FREE), { ok: false, reason: "clipped" });
  const shallow = await doc(`q 90 663 200 52 re W n ${PARA} Q`); // 클립 y 663~715 — 늘어난 줄 기준선 664 는 안, 상자 아래는 밖
  assert.deepEqual(planParagraph(shallow, input(shallow, [0, 1, 2], GROW), FREE), { ok: false, reason: "clipped" });
});

test("원래 줄 상자가 이미 클립 밖으로 나가 있던 만큼은 세로로 받는다(D34 — 줄 수 그대로), 그보다 더 나가면 clipped", async () => {
  const tight = await doc(`q 90 675 200 35 re W n ${PARA} Q`); // 클립 y 675~710 — 원래 마지막 줄(기준선 676)의 상자 아래(673.8)가 이미 밖
  const same = planParagraph(tight, input(tight, [0, 1, 2], SAME), FREE);
  assert.ok(same.ok && same.plan !== null);
  // 마지막 줄을 다시 찍는다(기준선 676 — 상자 아래 673.8 은 클립 아래 변 675 의 여유 0.5pt 밖이지만, 원래 줄이 나가 있던 만큼이라 받는다)
  const last = planParagraph(tight, input(tight, [0, 1, 2], "AAA BBB CCC AA CCC"), FREE);
  assert.ok(last.ok && last.plan !== null && last.plan.edits.some((e) => e.line === 2 && e.text === "" && e.stamp !== undefined));
  assert.deepEqual(planParagraph(tight, input(tight, [0, 1, 2], GROW), FREE), { ok: false, reason: "clipped" }); // 늘어난 줄은 원래 나가 있던 것보다 더 아래
});

test("가로는 넓히지 않는다(D34): 원래 첫 줄이 이미 클립 오른쪽 밖이어도, 다시 찍는 줄은 클립 안이어야 한다", async () => {
  const m = await doc(`q 90 600 50 115 re W n ${PARA} Q`); // 클립 x 90~140 — 원래 첫 줄(100~142)이 이미 2pt 밖
  const untouched = planParagraph(m, input(m, [0, 1, 2], SAME), FREE); // 첫 줄은 그대로(찍지 않음), 둘째 줄(100~130)만 찍는다
  assert.ok(untouched.ok && untouched.plan !== null);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA CCC CCC AA BBB"), FREE), { ok: false, reason: "clipped" }); // 첫 줄을 다시 찍는다(100~142)
});

test("clipAt: 없음·사각형·cm 아래 사각형·Q 로 되돌림·선 경로·읽지 못함", () => {
  const body = bytes("q 10 20 30 40 re W n BT ET Q BT ET q 2 0 0 2 5 5 cm 0 0 10 10 re W n BT ET Q q 0 0 m 10 0 l 0 10 l h W n BT ET Q");
  const at = (k: number): number => { let i = -1; for (let j = 0; j <= k; j++) i = new TextDecoder().decode(body).indexOf("BT", i + 1); return i; };
  assert.deepEqual(clipAt(body, at(0)), { kind: "rect", box: [10, 20, 40, 60] });
  assert.deepEqual(clipAt(body, at(1)), { kind: "none" });
  assert.deepEqual(clipAt(body, at(2)), { kind: "rect", box: [5, 5, 25, 25] });
  assert.deepEqual(clipAt(body, at(3)), { kind: "complex" });
  assert.deepEqual(clipAt(bytes("q 0 0 10 10 re W n BT ET [ 1 2"), 100), { kind: "complex" }); // 구문 오류
  assert.deepEqual(clipAt(bytes(`${"q ".repeat(300)}BT ET`), 10_000), { kind: "complex" }); // q 중첩 상한
  const huge = "q 1e300 0 0 1e300 0 0 cm 1e300 0 0 1e300 0 0 cm 0 0 1 1 re W n BT ET Q";
  assert.deepEqual(clipAt(bytes(huge), huge.indexOf("BT")), { kind: "complex" }); // 넘친 CTM 은 모름
});

test("rowInClip: 네 변 모두 여유 안이어야 한다", () => {
  const room = [0, 0, 100, 100] as const;
  assert.equal(rowInClip(room, [-0.5, -0.5, 100.5, 100.5], 0.5), true);
  assert.equal(rowInClip(room, [-0.6, 0, 10, 10], 0.5), false);
  assert.equal(rowInClip(room, [0, -0.6, 10, 10], 0.5), false);
  assert.equal(rowInClip(room, [0, 0, 100.6, 10], 0.5), false);
  assert.equal(rowInClip(room, [0, 0, 10, 100.6], 0.5), false);
});
