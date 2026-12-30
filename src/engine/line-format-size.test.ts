// 줄 크기의 펜 보정과 Tf 피연산자 바꾸기(4단계 B 과제 5 — 계획 D8, 검사 F7).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Glyph } from "./line-glyphs.ts";
import type { SpanOp } from "./line-format-span.ts";
import { scaledTf, sizeCorrection, writtenSize } from "./line-format-size.ts";
import { applyPatches } from "./line-patch.ts";
import { textOf } from "./test-support/line-docs.ts";

/** Glyph 가운데 펜 보정이 읽는 필드만 채운 글자(폭 w, 크기 size, 장평 hScale) */
const glyph = (w: number | null, size: number, hScale = 1): Glyph =>
  ({ unit: { code: 65, bytes: 1 }, font: { width: () => w }, state: { size, hScale } }) as unknown as Glyph;
const twoGlyphs = (w1: number, w2: number, size: number): Glyph[] => [glyph(w1, size), glyph(w2, size)];
const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

test("펜 보정: 글자 폭 합과 TJ 숫자의 늘어난 양", () => {
  // 크기 10, 장평 1, 글자 폭 600·600, 줄 안 TJ 숫자 −200, k = 1.5
  // Δ = (0.6·10·0.5)·2 − (−0.2·10·0.5) = 6 + 1 = 7 → N = 7·1000/(10·1) = 700
  assert.equal(sizeCorrection(twoGlyphs(600, 600, 10), [{ value: -200, size: 10, hScale: 1 }], 1.5, { size: 10, hScale: 1 }), 700);
});

test("펜 보정: 늘어난 크기는 k·Tfs 가 아니라 실제로 쓴 문자열을 다시 읽은 값(사전 검토 I1)", () => {
  const k = 1.2, v = 9.96264;
  const w = writtenSize(v, k);
  assert.equal(w.value, Number(w.text));
  assert.doesNotMatch(w.text, /e/i); // 지수 표기 없음
  // 글자 하나(폭 1000), 끝 크기 v: N = 1000·(쓴 값 − v)/v
  assert.equal(sizeCorrection([glyph(1000, v)], [], k, { size: v, hScale: 1 }), (1000 * (w.value - v)) / v);
});

test("펜 보정: 글자마다 제 크기·장평, 끝 글자의 크기·장평으로 나눈다", () => {
  // 크기 10·장평 0.5 글자(폭 500) + 크기 20·장평 0.5 글자(폭 1000), k = 2, 끝 = 20·0.5
  // Δ(천분의 일) = 500·10·0.5 + 1000·20·0.5 = 2500 + 10000 → N = 12500 / (20·0.5) = 1250
  assert.equal(sizeCorrection([glyph(500, 10, 0.5), glyph(1000, 20, 0.5)], [], 2, { size: 20, hScale: 0.5 }), 1250);
});

test("펜 보정: 줄이는 배율이면 음수, 폭을 모르는 글자·끝 크기 0 이면 null(format-ops)", () => {
  assert.equal(sizeCorrection(twoGlyphs(600, 600, 10), [], 0.5, { size: 10, hScale: 1 }), -600);
  assert.equal(sizeCorrection([glyph(null, 10)], [], 2, { size: 10, hScale: 1 }), null);
  assert.equal(sizeCorrection(twoGlyphs(600, 600, 10), [], 2, { size: 0, hScale: 1 }), null);
  assert.equal(sizeCorrection(twoGlyphs(600, 600, 10), [], 2, { size: 10, hScale: 0 }), null);
});

test("scaledTf: 크기 피연산자 자리만 exact(v × k) 로 바꾼다(이름·연산자 바이트는 그대로)", () => {
  const c = "BT /F1 9.96264 Tf ET";
  const at = c.indexOf("9.96264");
  const op: SpanOp = { op: "Tf", start: c.indexOf("/F1"), end: c.indexOf("Tf") + 2, at: [[c.indexOf("/F1"), c.indexOf("/F1") + 3], [at, at + 7]] };
  const p = scaledTf(op, bytes(c), 1.2);
  assert.ok(p !== null);
  assert.deepEqual([p.start, p.end], [at, at + 7]);
  assert.equal(textOf(applyPatches(bytes(c), [p])), `BT /F1 ${writtenSize(9.96264, 1.2).text} Tf ET`);
  assert.equal(scaledTf({ ...op, at: [op.at[0]!] }, bytes(c), 1.2), null); // 피연산자가 모자람
  const named: SpanOp = { ...op, at: [op.at[0]!, op.at[0]!] }; // 크기 자리가 수가 아님
  assert.equal(scaledTf(named, bytes(c), 1.2), null);
});
