// 과제 17: 서명을 쪽에 놓는 셈(쪽 가운데, 너비 150pt — 쪽 60% 이하, 비율 유지, 돌린 쪽은 보이는 쪽 기준·화면에서 똑바로).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPageObject, type ImageObject, type InkObject, type TextObject } from "../core/objects.ts";
import type { SignatureTemplate } from "./recent-signatures.ts";
import { PAD_LINE_DEFAULT_PX, PAD_LINE_MIN_PX, SIGNATURE_TEXT_SIZE_PT, padLineWidth, signatureFrame, signatureObject, signatureTextDraft } from "./signature-place.ts";

const inkT: SignatureTemplate = { kind: "ink", strokes: [[0, 0, 0.5, 1, 1, 0]], aspect: 3 };
const A4 = { width: 612, height: 792 };
const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ""} ${a} ≠ ${b}`);

test("그린 서명: 612×792 쪽, 가로/세로 3 → 상자 150×50, 가운데 (306, 396), 검정 굵기 2", () => {
  const o = signatureObject(inkT, A4, 1, null) as InkObject;
  assert.equal(o.kind, "ink");
  assert.deepEqual(o.frame, { cx: 306, cy: 396, w: 150, h: 50, angle: 0 });
  assert.equal(o.color, "#000000");
  assert.equal(o.width, 2);
  assert.equal(o.opacity, 1);
  assert.deepEqual(o.strokes, [[0, 0, 0.5, 1, 1, 0]]);
  assert.ok(isPageObject(o));
});

test("쪽이 200pt 너비면 60% 인 120pt 로 줄고 비율을 지킨다", () => {
  const o = signatureObject(inkT, { width: 200, height: 792 }, 1, null) as InkObject;
  near(o.frame.w, 120);
  near(o.frame.h, 40);
  assert.equal(o.frame.cx, 100);
});

test("세로로 긴 서명은 높이도 쪽 60% 를 넘지 않게 줄인다(비율 유지)", () => {
  const tall: SignatureTemplate = { kind: "ink", strokes: [[0, 0, 0, 1]], aspect: 0.1 };
  const o = signatureObject(tall, { width: 612, height: 500 }, 1, null) as InkObject;
  near(o.frame.h, 300);
  near(o.frame.w, 30);
});

test("아주 납작한 서명은 비율을 지킨 채 짧은 변을 최소 크기(4pt)까지 키운다(과제 17 수정 1회차 — 검토 Minor 1)", () => {
  const flat: SignatureTemplate = { kind: "ink", strokes: [[0, 0.5, 1, 0.5]], aspect: 100 };
  const o = signatureObject(flat, A4, 1, null) as InkObject;
  near(o.frame.h, 4);
  near(o.frame.w, 400, "비율 100 그대로 — 쪽 60% 상한보다 비율이 앞선다");
  const tall = signatureObject({ kind: "image", asset: "img-1", aspect: 1 / 150 }, A4, 1, null) as ImageObject;
  near(tall.frame.w / tall.frame.h, 1 / 150);
  near(tall.frame.w, 4);
});

test("비율을 지켜 키운 서명이 보이는 쪽보다 길면 쪽 안으로 줄인다(그때는 짧은 변이 4pt 보다 작다)", () => {
  const o = signatureObject({ kind: "ink", strokes: [[0, 0.5, 1, 0.5]], aspect: 120 }, { width: 300, height: 400 }, 1, null) as InkObject;
  near(o.frame.w, 300);
  near(o.frame.w / o.frame.h, 120);
});

test("글자 서명: measure { width 100, height 44.8 } → w 102, h 44.8, pen-400 32pt 검정", () => {
  const t: SignatureTemplate = { kind: "text", text: "홍길동" };
  const o = signatureObject(t, A4, 1, { width: 100, height: 44.8, lineCount: 1, fallbackChars: 0, missingChars: 0 }) as TextObject;
  assert.equal(o.kind, "text");
  assert.equal(o.text, "홍길동");
  assert.equal(o.font, "pen-400");
  assert.equal(o.size, 32);
  assert.equal(o.color, "#000000");
  assert.equal(o.frame.w, 102);
  assert.equal(o.frame.h, 44.8);
  assert.equal(o.frame.cx, 306);
  assert.equal(o.frame.cy, 396);
  assert.ok(isPageObject(o));
});

test("글자 서명이 쪽 60% 보다 넓으면 글자 크기·상자를 같은 배율로 줄인다(엔진 폭은 글자 크기에 비례)", () => {
  const t: SignatureTemplate = { kind: "text", text: "아주 긴 이름" };
  const o = signatureObject(t, { width: 200, height: 792 }, 1, { width: 238, height: 44.8, lineCount: 1, fallbackChars: 0, missingChars: 0 }) as TextObject;
  const k = 118 / 238; // 238k + 2 = 120(여유는 줄이지 않는다 — 수정 2회차)
  near(o.frame.w, 120);
  near(o.size, 32 * k);
  near(o.frame.h, 44.8 * k);
});

test("글자 서명에 measure 가 없으면 RangeError(넣기 전에 엔진으로 잰다)", () => {
  assert.throws(() => signatureObject({ kind: "text", text: "가" }, A4, 1, null), RangeError);
});

test("그림 서명: 그 자산, 비율대로 150pt 너비", () => {
  const o = signatureObject({ kind: "image", asset: "img-7", aspect: 2 }, A4, 1, null) as ImageObject;
  assert.deepEqual(o, { kind: "image", frame: { cx: 306, cy: 396, w: 150, h: 75, angle: 0 }, opacity: 1, asset: "img-7", signature: true });
});

test("userUnit 2: 크기는 pt 기준(쪽 단위로 반), 굵기 2pt = 1 단위, 글자 32pt = 16 단위", () => {
  const ink = signatureObject(inkT, { width: 306, height: 396 }, 2, null) as InkObject;
  near(ink.frame.w, 75);
  near(ink.frame.h, 25);
  assert.equal(ink.width, 1);
  const text = signatureObject({ kind: "text", text: "가" }, { width: 306, height: 396 }, 2, { width: 20, height: 22.4, lineCount: 1, fallbackChars: 0, missingChars: 0 }) as TextObject;
  assert.equal(text.size, 16);
  near(text.frame.w, 21);
});

test("돌린 쪽(90°): 가로 기준은 보이는 쪽 너비(원래 높이), 각은 uprightAngle(90) = 270", () => {
  // 원래 200×792 쪽을 90° 돌리면 보이는 너비는 792 — 60% 제한에 걸리지 않는다
  const o = signatureObject(inkT, { width: 200, height: 792 }, 1, null, 90) as InkObject;
  assert.equal(o.frame.angle, 270);
  near(o.frame.w, 150);
  near(o.frame.h, 50);
  assert.equal(o.frame.cx, 100);
  assert.equal(o.frame.cy, 396);
  // 보이는 높이는 200 — 60% 는 120 이라 높이 50 은 그대로
  const r270 = signatureObject({ kind: "image", asset: "a", aspect: 0.5 }, { width: 200, height: 792 }, 1, null, 270) as ImageObject;
  assert.equal(r270.frame.angle, 90);
  near(r270.frame.h, 120); // 150/0.5 = 300 > 120 → 높이 120, 너비 60
  near(r270.frame.w, 60);
});

test("signatureFrame: 각 180 쪽은 180", () => {
  assert.equal(signatureFrame(2, A4, 1, 180).angle, 180);
});

test("signatureTextDraft: pen-400·32pt(쪽 단위)·한 줄로 재도록 넓은 상자", () => {
  const d = signatureTextDraft("a:0", "홍길동", 2);
  assert.equal(d.page, "a:0");
  assert.equal(d.id, null);
  assert.equal(d.text, "홍길동");
  assert.equal(d.base.font, "pen-400");
  assert.equal(d.base.size, SIGNATURE_TEXT_SIZE_PT / 2);
  assert.ok(d.base.frame.w >= 10_000, "줄을 나누지 않을 만큼 넓다");
});

// ── 과제 17 수정 1회차(검토 Minor 6): 그리기 칸의 선 굵기 = 넣은 결과의 굵기 비율 ──

test("padLineWidth: 칸에 그린 서명이 넣었을 때 줄어드는 만큼 선도 굵게 — 굵기/서명 너비가 결과(2pt/150pt)와 같다", () => {
  const wide = [[40, 50, 440, 130]]; // 400×80 px → 150pt 너비
  near(padLineWidth(wide), 2 * 400 / 150);
  const narrow = [[200, 60, 300, 100]]; // 100×40 px → 150pt
  near(padLineWidth(narrow), 2 * 100 / 150);
  const tall = [[240, 0, 245, 180]]; // 5×180 — 쪽 높이 60% 로 묶여 결과 너비가 150pt 보다 작다 → 결과 기준
  const f = signatureFrame(5 / 180, { width: 612, height: 792 }, 1);
  near(padLineWidth(tall), Math.max(PAD_LINE_MIN_PX, 2 * 5 / f.w));
});

test("padLineWidth: 획이 없거나 점 하나면 기본 굵기, 아주 작게 나오면 최소 굵기", () => {
  assert.equal(padLineWidth([]), PAD_LINE_DEFAULT_PX);
  assert.equal(padLineWidth([[10, 10]]), PAD_LINE_DEFAULT_PX);
  assert.equal(padLineWidth([[0, 0, 20, 5]]), PAD_LINE_MIN_PX);
});

test("아주 좁은 쪽(너비 20pt)에 긴 글자 서명: 글자 크기는 가장 작은 4 아래로 내려가지 않아 넣을 수 있다(최종 검토 A2.M7 — 변이 A28)", () => {
  const t: SignatureTemplate = { kind: "text", text: "아주아주 긴 이름" };
  const o = signatureObject(t, { width: 20, height: 792 }, 1, { width: 1000, height: 44.8, lineCount: 1, fallbackChars: 0, missingChars: 0 }) as TextObject;
  near(o.size, 4);
  near(o.frame.h, 44.8 / 8);
  assert.equal(isPageObject(o), true);
});
