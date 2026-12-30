// 과제 17 수정 2회차: 글자 서명의 크기 조절 — 손잡이를 끌면 글자 크기가 비율대로 바뀌고, 끌지 않는 맞은편이 고정된다
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMatrix } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import { frameCorners, type Handle } from "./object-geometry.ts";
import { handlePoint } from "./object-drag.ts";
import type { Frame, TextObject } from "./objects.ts";
import {
  SIGNATURE_TEXT_SLACK_PT, anchoredFrame, fitSignatureToPage, isSignatureText, resizeSignatureText, signatureRoom, signatureSizeForBox, signatureTextFrame,
} from "./signature-text.ts";

const near = (a: number, b: number, msg = "") => assert.ok(Math.abs(a - b) < 1e-9, `${msg} ${a} ≠ ${b}`);
const nearP = (a: { x: number; y: number }, b: { x: number; y: number }, msg = "") => { near(a.x, b.x, msg + " x"); near(a.y, b.y, msg + " y"); };
// 잰 너비 100 + 여유 2, 잰 높이 44.8(32pt × 1.4)
const sig = (angle = 0): TextObject => ({
  kind: "text", frame: { cx: 300, cy: 400, w: 102, h: 44.8, angle }, opacity: 1, text: "홍길동", font: "pen-400", size: 32, color: "#000000",
  align: "left", lineHeight: 1.4, signature: true,
});
const OPP: Record<Handle, Handle | null> = { n: null, s: null, e: null, w: null, ne: "sw", nw: "se", se: "nw", sw: "ne" };
const local = (f: Frame, x: number, y: number) => applyMatrix(frameMatrix(f), { x, y });
/** 손잡이 맞은편 고정점(꼭짓점이면 맞은 꼭짓점, 변이면 맞은 변 가운데) */
function fixedPoint(f: Frame, h: Handle) {
  const o = OPP[h];
  if (o !== null) return handlePoint(f, o);
  return h === "e" ? local(f, -f.w / 2, 0) : h === "w" ? local(f, f.w / 2, 0) : h === "n" ? local(f, 0, -f.h / 2) : local(f, 0, f.h / 2);
}

test("isSignatureText: 서명 표시가 있는 텍스트만", () => {
  assert.equal(isSignatureText(sig()), true);
  const { signature: _s, ...plain } = sig();
  assert.equal(isSignatureText(plain), false);
});

test("끌기: 오른쪽 아래(se)를 바깥으로 — 글자 크기가 비율대로, 너비 = 글 너비×k + 여유(그대로), 높이×k, 왼위 고정", () => {
  const o = sig();
  const hp = handlePoint(o.frame, "se");
  const next = resizeSignatureText(o, "se", { x: hp.x + 100, y: hp.y }, 1);
  const k = 2; // 너비 102 → 202 쪽으로 끌었지만 비율 고정: 글 너비 100 → 200
  near(next.size, 32 * k);
  near(next.frame.w, 100 * k + SIGNATURE_TEXT_SLACK_PT);
  near(next.frame.h, 44.8 * k);
  nearP(fixedPoint(next.frame, "se"), fixedPoint(o.frame, "se"), "왼위");
  assert.equal(next.signature, true);
});

test("네 모서리·네 변 모두 맞은편이 고정되고 비율이 유지된다(돌린 서명 30°·쪽 회전 270° 포함)", () => {
  for (const angle of [0, 30, 270]) {
    for (const h of ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as Handle[]) {
      const o = sig(angle);
      const hp = handlePoint(o.frame, h);
      const out = applyMatrix(frameMatrix({ ...o.frame, cx: 0, cy: 0 }), { x: 0, y: 0 });
      void out;
      // 손잡이 방향(가운데 → 손잡이)으로 30 만큼 바깥으로
      const dx = hp.x - o.frame.cx, dy = hp.y - o.frame.cy, len = Math.hypot(dx, dy);
      const next = resizeSignatureText(o, h, { x: hp.x + (30 * dx) / len, y: hp.y + (30 * dy) / len }, 1);
      assert.ok(next.size > 32, `${angle}° ${h} 커진다`);
      const k = next.size / 32;
      near(next.frame.h, 44.8 * k, `${angle}° ${h} 높이`);
      near(next.frame.w, 100 * k + 2, `${angle}° ${h} 너비`);
      near(next.frame.angle, angle);
      nearP(fixedPoint(next.frame, h), fixedPoint(o.frame, h), `${angle}° ${h} 고정점`);
    }
  }
});

test("글자 크기는 FONT_SIZE_RANGE(4~400) 안으로 죈다 — 상자도 그 크기에 맞춘다", () => {
  const o = sig();
  const hp = handlePoint(o.frame, "se");
  const big = resizeSignatureText(o, "se", { x: hp.x + 100_000, y: hp.y }, 1);
  near(big.size, 400);
  near(big.frame.w, 100 * (400 / 32) + 2);
  nearP(fixedPoint(big.frame, "se"), fixedPoint(o.frame, "se"));
  const small = resizeSignatureText(o, "se", { x: hp.x - 101, y: hp.y }, 1);
  assert.ok(small.size >= 4, `작게 ${small.size}`);
  assert.ok(small.frame.w > 0 && small.frame.h > 0);
});

test("userUnit 2: 여유는 쪽 단위로 1(2pt)", () => {
  const o = { ...sig(), frame: { cx: 150, cy: 200, w: 51, h: 22.4, angle: 0 }, size: 16 };
  const hp = handlePoint(o.frame, "e");
  const next = resizeSignatureText(o, "e", { x: hp.x + 50, y: hp.y }, 2);
  near(next.size, 32);
  near(next.frame.w, 50 * 2 + 1);
});

test("확정: 잰 너비 + 여유, 잰 높이로 같은 고정점을 지켜 맞춘다(signatureTextFrame), 고정점 없으면 왼위", () => {
  const f: Frame = { cx: 300, cy: 400, w: 204, h: 89.6, angle: 30 };
  const g = signatureTextFrame(f, "nw", 201, 89.6, 1);
  near(g.w, 203);
  nearP(fixedPoint(g, "nw"), fixedPoint(f, "nw"));
  const tl = anchoredFrame(f, null, 50, 20);
  nearP(local(tl, -25, 10), local(f, -102, 44.8), "왼위");
});

test("패널 칸: 너비 202 → 글자 64(여유 빼고 배율), 높이 22.4 → 글자 16, 범위 밖은 죈다", () => {
  const o = sig();
  near(signatureSizeForBox(o, "w", { ...o.frame, w: 202 }, 1).size, 64);
  near(signatureSizeForBox(o, "h", { ...o.frame, h: 22.4 }, 1).size, 16);
  assert.equal(signatureSizeForBox(o, "h", { ...o.frame, h: 22.4 }, 1).clamped, false);
  const big = signatureSizeForBox(o, "w", { ...o.frame, w: 100_000 }, 1);
  assert.deepEqual([big.size, big.clamped], [400, true]);
  near(big.box, 100 * 12.5 + 2, "죈 크기의 너비");
  const small = signatureSizeForBox(o, "h", { ...o.frame, h: 0.1 }, 1);
  assert.deepEqual([small.size, small.clamped], [4, true]);
  near(small.box, 5.6, "죈 크기의 높이");
});

// ── 과제 17 수정 3회차(재검토 I2): 쪽 밖으로 자라지 않는다 ──
const inside = (f: Frame, page: { width: number; height: number }) =>
  frameCorners(f).every((p) => p.x >= -1e-6 && p.y >= -1e-6 && p.x <= page.width + 1e-6 && p.y <= page.height + 1e-6);
const LETTER = { width: 612, height: 792 };

test("쪽에 맞추기: 쪽보다 넓은 서명(732.7 + 2)은 글자 크기를 (쪽 폭 − 여유)/잰 너비로 줄이고 쪽 안에, 들면 그대로", () => {
  const wide: TextObject = { ...sig(), frame: { cx: 234.7 + 367.35, cy: 400, w: 734.7, h: 44.8, angle: 0 } };
  const r = fitSignatureToPage(wide, LETTER, 1);
  assert.equal(r.shrunk, true);
  assert.equal(r.overflow, false);
  near(r.obj.size, (32 * 610) / 732.7);
  near(r.obj.frame.w, 612);
  assert.ok(inside(r.obj.frame, LETTER));
  const ok = fitSignatureToPage(sig(), LETTER, 1);
  assert.deepEqual([ok.shrunk, ok.obj.frame], [false, sig().frame]);
});

test("쪽에 맞추기: 오른쪽으로 삐져나온(크기는 드는) 서명은 옮기기만 — 글자 크기 그대로", () => {
  const o: TextObject = { ...sig(), frame: { ...sig().frame, cx: 600 } };
  const r = fitSignatureToPage(o, LETTER, 1);
  assert.deepEqual([r.shrunk, r.obj.size], [false, 32]);
  near(r.obj.frame.cx, 612 - 51);
});

test("쪽에 맞추기: 기울인(30°·90°) 서명은 외곽 상자로, UserUnit 2 쪽은 여유 1", () => {
  for (const angle of [30, 90, 135]) {
    const o: TextObject = { ...sig(angle), frame: { ...sig(angle).frame, w: 1500, h: 60 } };
    const r = fitSignatureToPage(o, LETTER, 1);
    assert.ok(r.shrunk && inside(r.obj.frame, LETTER), `각 ${angle}`);
  }
  const u2: TextObject = { ...sig(), size: 16, frame: { cx: 150, cy: 100, w: 401, h: 22.4, angle: 0 } };
  const r = fitSignatureToPage(u2, { width: 306, height: 396 }, 2);
  near(r.obj.size, (16 * 305) / 400);
  near(r.obj.frame.w, 306);
});

test("쪽에 맞추기: 가장 작은 글자 크기(4)로도 넘으면 4 에서 멈추고 쪽 가운데(overflow)", () => {
  const o: TextObject = { ...sig(), frame: { cx: 50, cy: 50, w: 2002, h: 44.8, angle: 0 } };
  const r = fitSignatureToPage(o, { width: 100, height: 100 }, 1);
  assert.deepEqual([r.obj.size, r.overflow], [4, true]);
  near(r.obj.frame.w, 2000 / 8 + 2);
  near(r.obj.frame.cx, 50);
});

test("signatureRoom: 왼쪽 변 가운데에서 상자 가로 방향으로 쪽 경계까지(돌린 상자도)", () => {
  near(signatureRoom(sig().frame, LETTER), 612 - (300 - 51));
  near(signatureRoom(sig(90).frame, LETTER), 400 + 51, "90°(시계 방향)는 아래로"); // 왼쪽 변 가운데 y = 400 + 51, 아래 경계 0
});

test("쪽에 맞추기 경계: 쪽보다 0.0003pt 넓은 서명은 줄이지 않고(배율이 1 − EPS 안) 넘쳤다고도 알리지 않는다 — 줄일지와 넘쳤는지가 같은 EPS(최종 검토 A2.M2)", () => {
  const o: TextObject = { ...sig(), frame: { cx: 306, cy: 400, w: 612.0003, h: 44.8, angle: 0 } };
  const r = fitSignatureToPage(o, LETTER, 1);
  assert.deepEqual([r.shrunk, r.overflow], [false, false]);
  near(r.obj.frame.cx - r.obj.frame.w / 2, 0, "가운데로 옮기지 않고 왼쪽 변을 쪽 왼쪽에(넘는 0.0003pt 는 오른쪽으로)");
});
