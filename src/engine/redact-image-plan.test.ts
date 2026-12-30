// 그림 그리기 판정(5단계 B2 과제 6a — 계획 D3·D9·D10·D31·D34·D35) 시험. 훑은 항목을 손으로 만들어 judgeDraws·imageNeedsOf 를 부른다.
// 모든 좌표는 사용자 공간. 그림 Im 은 [100, 100, 140, 140](CTM [40 0 0 40 100 100]).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFRef } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "../core/coords.ts";
import { REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";
import { isEngineError } from "./errors.ts";
import { CopyBudget, imageNeedsOf, judgeDraws, mergeNeeds, probeKey, sourceKey, type DecodeBook, type DrawPlace } from "./redact-image-plan.ts";
import type { ImageOutcome } from "./redact-image-store.ts";
import type { ScanItem } from "./redact-scan.ts";

const quadOf = (b: Box) => [{ x: b[0], y: b[1] }, { x: b[2], y: b[1] }, { x: b[2], y: b[3] }, { x: b[0], y: b[3] }] as const;
const ctmOf = (b: Box): Matrix => [b[2] - b[0], 0, 0, b[3] - b[1], b[0], b[1]];
const BOX: Box = [100, 100, 140, 140];

function xobject(start: number, opts: { ref?: PDFRef | null; box?: Box; ctm?: Matrix | null } = {}): ScanItem {
  const box = opts.box ?? BOX;
  const ref = opts.ref === undefined ? PDFRef.of(12, 0) : opts.ref;
  return { kind: "image", start, end: start + 7, name: "Im0", nameAt: [start, start + 4], ref, quad: quadOf(box), ctm: opts.ctm === undefined ? ctmOf(box) : opts.ctm };
}
function inline(start: number, box: Box = BOX): ScanItem {
  return { kind: "inline", start, end: start + 40, header: [start + 2, start + 20], data: [start + 23, start + 37], quad: quadOf(box), ctm: ctmOf(box) };
}
const OK: ImageOutcome = { ok: true, lossy: false, depthChanged: false, bytesBefore: 10, sampleBytes: 64 };
const PLACE: DrawPlace = { target: 0, call: 0, ownStart: 1000 };
const COVER = { id: 1, rect: [90, 90, 150, 150] as Box };
const HALF = { id: 2, rect: [120, 90, 150, 150] as Box };
const budget = (): CopyBudget => new CopyBudget(1024, 1 << 30);
const bookOf = (...entries: [string, ImageOutcome][]): DecodeBook => new Map(entries);
const judge = (items: readonly ScanItem[], open: readonly { id: number; rect: Box }[], book: DecodeBook = new Map(), b = budget()) =>
  judgeDraws(items, open, PLACE, book, b);

test("(1) 영역이 그리기를 다 덮음 → remove(책을 보지 않는다)", () => {
  assert.deepEqual(judge([xobject(0)], [COVER]).get(0), { kind: "remove" });
});

test("(2) 일부만 걸침·책 성공 → rewrite(출처와 걸친 영역 그대로)", () => {
  const v = judge([xobject(0)], [HALF], bookOf(["x12.0", OK]));
  assert.deepEqual(v.get(0), { kind: "rewrite", source: { kind: "xobject", ref: PDFRef.of(12, 0) }, areas: [HALF.rect] });
});

test("(3) 일부·책 실패(decode-failed) → whole(그 까닭)", () => {
  const v = judge([xobject(0)], [HALF], bookOf(["x12.0", { ok: false, reason: "decode-failed" }]));
  assert.deepEqual(v.get(0), { kind: "whole", reason: "decode-failed" });
});

test("(4) 일부·책에 없는 출처 → EngineError internal(조용히 바꾸지 않는다)", () => {
  assert.throws(() => judge([xobject(0)], [HALF]), (e: unknown) => isEngineError(e) && e.code === "internal");
});

test("(5) 영역 A 는 다 덮고 B 는 일부 → remove", () => {
  assert.deepEqual(judge([xobject(0)], [COVER, HALF]).get(0), { kind: "remove" });
});

test("(6) 3단계 새 그림(ownStart 뒤)이 일부만 걸침 → remove", () => {
  assert.deepEqual(judge([xobject(1500)], [HALF]).get(0), { kind: "remove" });
});

test("(7) 예산 2 에 일부 그리기 셋 → 내용 차례로 앞의 둘 rewrite, 셋째 whole(copy-limit)", () => {
  const items = [xobject(0), xobject(10), xobject(20)];
  const v = judge(items, [HALF], bookOf(["x12.0", OK]), new CopyBudget(2, 1 << 30));
  assert.deepEqual([0, 1, 2].map((i) => v.get(i)!.kind), ["rewrite", "rewrite", "whole"]);
  assert.deepEqual(v.get(2), { kind: "whole", reason: "copy-limit" });
});

test("(7′) 표본 바이트 예산이 모자라면 whole(copy-limit) — 모자란 그리기는 예산을 쓰지 않는다", () => {
  const b = new CopyBudget(10, 100);
  assert.equal(b.take(64), true);
  assert.equal(b.take(64), false);
  assert.equal(b.take(36), true);
  assert.equal(b.take(1), false);
});

test("(8) ref 없는 XObject(직접 스트림)가 일부 → whole(unsupported)", () => {
  assert.deepEqual(judge([xobject(0, { ref: null })], [HALF]).get(0), { kind: "whole", reason: "unsupported" });
});

test("(9) imageNeedsOf: 같은 ref 를 두 번 그려도 한 번, 인라인은 target·call·start 로 — 다른 쪽의 같은 자리 인라인 둘은 열쇠 둘", () => {
  const needs = imageNeedsOf([xobject(0), xobject(10), xobject(20, { box: [0, 0, 5, 5] })], [HALF.rect], PLACE);
  assert.deepEqual(needs.map((n) => sourceKey(n.source)), ["x12.0"]);
  const a = imageNeedsOf([inline(345)], [HALF.rect], { target: 0, call: 0, ownStart: 1000 });
  const b = imageNeedsOf([inline(345)], [HALF.rect], { target: 1, call: 0, ownStart: 1000 });
  assert.deepEqual([...a, ...b].map((n) => sourceKey(n.source)), ["i0.0.345", "i1.0.345"]);
  assert.deepEqual(a[0]!.source, { kind: "inline", target: 0, call: 0, start: 345 });
});

test("(9′) imageNeedsOf: 다른 영역이 다 덮어도 일부 걸친 영역이 있으면 낸다(영역 막힘과 상관없이 — D3), 새 그림·ref 없음·CTM 모름은 내지 않는다", () => {
  assert.equal(imageNeedsOf([xobject(0)], [COVER.rect, HALF.rect], PLACE).length, 1);
  assert.equal(imageNeedsOf([xobject(0)], [COVER.rect], PLACE).length, 0);
  assert.equal(imageNeedsOf([xobject(1500)], [HALF.rect], PLACE).length, 0);
  assert.equal(imageNeedsOf([xobject(0, { ref: null })], [HALF.rect], PLACE).length, 0);
  assert.equal(imageNeedsOf([xobject(0, { ctm: null })], [HALF.rect], PLACE).length, 0);
});

test("(16) CTM 을 모르는 그리기가 일부 → whole(unsupported)(D35)", () => {
  assert.deepEqual(judge([xobject(0, { ctm: null })], [HALF]).get(0), { kind: "whole", reason: "unsupported" });
});

test("(16′) 넓이 0 인 CTM(역행렬 없음)이 일부 → whole(unsupported)(D6)", () => {
  const flat = xobject(0, { ctm: [40, 0, 40, 0, 100, 100] });
  assert.deepEqual(judge([flat], [HALF], bookOf(["x12.0", OK])).get(0), { kind: "whole", reason: "unsupported" });
});

test("(17) 16진 크기가 상한을 넘는 인라인 일부 → whole(too-large), 상한 안이면 rewrite", () => {
  const big: ImageOutcome = { ...OK, sampleBytes: REDACT_INLINE_HEX_MAX_BYTES / 2 + 1 };
  assert.deepEqual(judge([inline(5)], [HALF], bookOf(["i0.0.5", big])).get(0), { kind: "whole", reason: "too-large" });
  const fits: ImageOutcome = { ...OK, sampleBytes: REDACT_INLINE_HEX_MAX_BYTES / 2 };
  assert.equal(judge([inline(5)], [HALF], bookOf(["i0.0.5", fits])).get(0)!.kind, "rewrite");
});

// 5단계 B2 과제 10(D34 스위치 지움): 옛 (18) "b1"·(19) "rewrite-xobject" 갈래 시험을 바꿨다 — 막는(blocked) 판정은 없고, XObject·인라인 일부는 모두
// 다시 쓰며, 다 덮은 인라인·XObject 는 책 없이 remove
test("(18) XObject·인라인 일부 → 둘 다 rewrite(막는 판정 없음), 다 덮으면 둘 다 remove(빈 책이어도 internal 아님)", () => {
  const v = judge([xobject(0), inline(100)], [HALF], bookOf(["x12.0", OK], ["i0.0.100", OK]));
  assert.deepEqual([v.get(0)!.kind, v.get(1)!.kind], ["rewrite", "rewrite"]);
  const covered = judge([xobject(0), inline(100)], [COVER]);
  assert.deepEqual([covered.get(0), covered.get(1)], [{ kind: "remove" }, { kind: "remove" }]);
});

test("겹치지 않는 그리기는 판정에 없다", () => {
  assert.equal(judge([xobject(0, { box: [0, 0, 5, 5] })], [HALF]).size, 0);
});

// 과제 12 앞 고침(6b 검토 M3): 45° 돌린 그림 — 단위 정사각형을 (120,100)·(140,120)·(120,140)·(100,120) 의 마름모로 그린다. 그 경계 상자 [100,100,140,140] 의
// 왼쪽 아래 모서리 영역은 상자와만 겹치고 마름모와는 만나지 않는다 — 칸이 비므로 다시 쓰지 않는다(그리기를 건드리지 않고 셈도 없다)
const ROT: Matrix = [20, 20, -20, 20, 120, 100];
const rotated = (start: number): ScanItem => ({
  kind: "image", start, end: start + 7, name: "Im0", nameAt: [start, start + 4], ref: PDFRef.of(12, 0),
  quad: [{ x: 120, y: 100 }, { x: 140, y: 120 }, { x: 120, y: 140 }, { x: 100, y: 120 }], ctm: ROT,
});
const CORNER = { id: 3, rect: [98, 98, 104, 104] as Box };

test("(과제 12 앞 고침) 돌린 그림의 상자 모서리에만 걸친 영역: 판정 없음(다시 쓰지 않음)·풀 출처도 없음", () => {
  assert.equal(judge([rotated(0)], [CORNER], bookOf(["x12.0", OK])).size, 0);
  assert.deepEqual(imageNeedsOf([rotated(0)], [CORNER.rect], PLACE), []);
});

test("(과제 12 앞 고침) 같은 돌린 그림에 실제로 걸친 영역은 그대로 rewrite", () => {
  const v = judge([rotated(0)], [{ id: 4, rect: [100, 110, 112, 130] }], bookOf(["x12.0", OK]));
  assert.equal(v.get(0)?.kind, "rewrite");
});

test("(과제 12 앞 고침 1 — 검토 I5) 걸친 영역 모두의 탐침이 책의 unchanged 에 있으면 판정 없음(그리기 그대로)·예산을 쓰지 않는다, 하나라도 없으면 다시 씀", () => {
  const ctm = ctmOf(BOX), OTHER = { id: 3, rect: [90, 120, 150, 150] as Box };
  const held = (...rects: Box[]): ImageOutcome => ({ ...OK, unchanged: new Set(rects.map((r) => probeKey(ctm, r))) });
  const b = new CopyBudget(1, 1 << 30);
  assert.equal(judge([xobject(0)], [HALF], bookOf(["x12.0", held(HALF.rect)]), b).size, 0);
  assert.equal(b.take(1), true, "판정 없는 그리기는 예산을 쓰지 않았다");
  assert.equal(judge([xobject(0)], [HALF, OTHER], bookOf(["x12.0", held(HALF.rect)])).get(0)?.kind, "rewrite");
  assert.equal(judge([xobject(0)], [HALF, OTHER], bookOf(["x12.0", held(HALF.rect, OTHER.rect)])).size, 0);
});

test("(검토 I5) imageNeedsOf 는 일부 걸친 (그리기, 영역) 마다 탐침을 달고 같은 출처의 탐침을 합친다(mergeNeeds)", () => {
  const needs = imageNeedsOf([xobject(0), xobject(10, { box: [100, 100, 118, 140] })], [HALF.rect, [110, 90, 115, 150]], PLACE);
  assert.equal(needs.length, 1);
  assert.deepEqual(needs[0]!.probes!.map((p) => p.rect), [HALF.rect, [110, 90, 115, 150], [110, 90, 115, 150]]);
  const merged = mergeNeeds([{ source: needs[0]!.source, probes: [{ ctm: ctmOf(BOX), rect: HALF.rect }] }, { source: needs[0]!.source }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.probes!.length, 1);
});
