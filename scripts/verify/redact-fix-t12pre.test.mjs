// 과제 12 앞 고침(검증기 쪽): ④ 그림 해시 줄이 표본이 원래와 같은 다시 쓰기 사본을 원래 스트림이 남은 것으로 세지 않음(clik-nia-gdx-2024 3쪽 8×8 스텐실),
// 그리기와 영역의 관계가 엔진(D10 + 고침 — 평행사변형과 만나야 걸침)과 같은 스펙.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { checkImageHashes, rewriteCopies, unchangedDraw } from "./redact-b2-judge.mjs";
import { areaCell, checkLimitedCells } from "./redact-image-checks.mjs";
import { relationTo, rewrittenOutOf, unchangedRewrite } from "./redact-image-page.mjs";
import { formAdvance, formGlyphBox, textAdvance } from "./redact-form-checks.mjs";

const H = "h-stencil", G = "h-other";

test("④ 해시 줄: 다시 쓴 그리기가 표본이 같은 사본을 그리면(칸은 있는데 이미 채움 값) 그 사본을 남은 원래 스트림으로 세지 않는다", () => {
  // 원래 스텐실 A 를 문서가 2번 그리고 그 가운데 1번을 다시 썼다 — A 는 남아야 하고(사라질 것 0), 결과에는 A 와 같은 바이트의 사본 하나가 더 있다
  const base = { touched: new Map([["40 0", 1]]), use: new Map([["40 0", 2]]), hashOf: () => H, before: new Map([[H, 1]]), after: new Map([[H, 2]]) };
  assert.equal(checkImageHashes({ ...base, copies: new Map() }).status, "FAIL", "고치기 전 동작(양성 대조)");
  const v = checkImageHashes({ ...base, copies: new Map([[H, 1]]) });
  assert.equal(v.status, "PASS", v.reason);
  assert.equal(v.copiesSameBytes, 1);
});

test("④ 해시 줄: 다른 해시의 사본은 원래 스트림이 남은 것을 가리지 못한다(사라질 것 1 인데 결과에 남음 → FAIL)", () => {
  const v = checkImageHashes({ touched: new Map([["13 0", 1]]), use: new Map([["13 0", 1]]), hashOf: () => H, before: new Map([[H, 1]]), after: new Map([[H, 1]]), copies: new Map([[G, 1]]) });
  assert.equal(v.status, "FAIL");
});

// 과제 12 앞 고침 1 검토 I3: 사본으로 빼는 것은 그 다시 쓰기 줄의 ③ 이 실제로 견주어 PASS 한 부분뿐(본체 = 줄 status, 마스크 = 그 마스크 판정)
const imageStream = (ctx, bytes, extra = {}) => ctx.register(ctx.stream(Uint8Array.from(bytes), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray", ...extra }));
const refKey = (r) => `${r.objectNumber} ${r.generationNumber}`;

test("rewriteCopies: 결과에서 다시 쓴 자리에서만 그리는 객체와 그 마스크만, ③ 이 PASS 한 부분만 사본으로 센다 — 다른 자리에서도 그리면 사본이 아니다", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const mask = imageStream(ctx, [1, 2, 3]), copy = imageStream(ctx, [4, 5, 6], { SMask: mask }), shared = imageStream(ctx, [7, 8, 9]);
  const outUse = new Map([[refKey(copy), 2], [refKey(mask), 2], [refKey(shared), 3]]);
  const pass = (ref, maskPass = true) => ({ ref: refKey(ref), pass: true, masks: ref === copy ? [{ ref: refKey(mask), pass: maskPass }] : [] });
  const got = rewriteCopies(doc, [pass(copy), pass(copy), pass(shared), { ref: null, pass: true, masks: [] }], outUse, (d, r) => `hash:${r}`);
  assert.deepEqual([...got].sort(), [[`hash:${refKey(copy)}`, 1], [`hash:${refKey(mask)}`, 1]].sort());
  assert.equal(ctx.lookup(copy).dict.has(PDFName.of("SMask")), true);
});

/** 탐침 꼴(검토 hash-probe): 원래 그림 I(hI)·원래 손실 마스크 M(hM). 결과: I 사라짐, 사본 C(hC)가 원래 마스크 M 을 그대로 가리킴 */
async function probeCase(maskPass, mainPass = true) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const M = imageStream(ctx, [9, 9, 9], { Filter: "DCTDecode" }), C = imageStream(ctx, [1, 2, 3], { SMask: M });
  const hashOf = (_d, r) => (r === refKey(M) ? "hM" : "hC");
  const copies = rewriteCopies(doc, [{ ref: refKey(C), pass: mainPass, masks: [{ ref: refKey(M), pass: maskPass }] }], new Map([[refKey(C), 1], [refKey(M), 1]]), hashOf);
  const v = checkImageHashes({
    touched: new Map([["5 0", 1], ["6 0", 1]]), use: new Map([["5 0", 1], ["6 0", 1]]), hashOf: (r) => (r === "5 0" ? "hI" : "hM"),
    before: new Map([["hI", 1], ["hM", 1]]), after: new Map([["hC", 1], ["hM", 1]]), copies,
  });
  return { copies, v };
}

test("I3 (a) 사본이 원래 손실 마스크를 그대로 가리키면(마스크 판정 = 기록, PASS 아님) 그 해시를 빼지 않아 ④ FAIL", async () => {
  const { copies, v } = await probeCase(false);
  assert.equal(copies.has("hM"), false);
  assert.equal(v.status, "FAIL", v.reason);
});

test("I3 (b) 무손실 마스크 판정이 PASS 면 그 해시를 뺀다(표본이 같은 마스크 사본 — ④ PASS)", async () => {
  const { copies, v } = await probeCase(true);
  assert.equal(copies.get("hM"), 1);
  assert.equal(v.status, "PASS", v.reason);
});

test("I3 (c) 본체 ③ 이 PASS 가 아니면(SKIP·기록) 본체 해시를 빼지 않는다", async () => {
  const { copies } = await probeCase(true, false);
  assert.equal(copies.has("hC"), false);
});

test("I5 바뀐 것 없는 그리기(unchangedDraw): 결과가 원래와 같은 스트림(본체·마스크 해시 모두)을 그리면 참, 마스크 하나라도 다르면·ref 가 없으면 거짓", async () => {
  const bare = await PDFDocument.create(), out = await PDFDocument.create();
  const bm = imageStream(bare.context, [1, 1]), bi = imageStream(bare.context, [2, 2], { SMask: bm });
  const om = imageStream(out.context, [1, 1]), oi = imageStream(out.context, [2, 2], { SMask: om });
  const om2 = imageStream(out.context, [3, 3]), oi2 = imageStream(out.context, [2, 2], { SMask: om2 });
  assert.equal(unchangedDraw(bare, refKey(bi), out, refKey(oi)), true);
  assert.equal(unchangedDraw(bare, refKey(bi), out, refKey(oi2)), false, "마스크가 다시 쓰였다");
  assert.equal(unchangedDraw(bare, null, out, refKey(oi)), false);
});

test("관계(엔진 D10 + 과제 12 앞 고침): 45° 돌린 그림의 경계 상자 모서리에만 걸친 영역은 만나지 않음, 실제로 걸치면 partial", () => {
  const t = [20, 20, -20, 20, 120, 100]; // 마름모 (120,100)·(140,120)·(120,140)·(100,120)
  assert.equal(relationTo({ transform: t }, [[98, 98, 104, 104]]), null);
  assert.equal(relationTo({ transform: t }, [[100, 110, 112, 130]]), "partial");
  assert.equal(relationTo({ transform: t }, [[90, 90, 150, 150]]), "inside");
});

test("칸(엔진과 같은 스펙): 만나는지는 그림 공간 ε — 그림 크기와 무관하다", () => {
  const m = [100, 0, 0, 100, 100, 100];
  for (const w of [1, 10, 1000]) assert.deepEqual(areaCell(m, w, 10, [50, 120, 100 - 5e-5, 130]), { c0: 0, r0: 6, c1: 0, r1: 8 }, `넓이 ${w}`);
  for (const w of [1, 10, 1000]) assert.equal(areaCell(m, w, 10, [50, 120, 100 - 2e-4, 130]), null, `넓이 ${w}`);
});

test("D38(과제 12 앞 고침 — samsung-sr-2025-kr): 전진이 음수(Tc 가 큰 음수)인 글자의 상자는 글자 방향(전진 반대)으로 FontBBox 를 둔다 — 뒤집지 않는다", () => {
  // 원점 (100,200), 글자 방향 +x, 전진 −6pt(글자 공간 tx −0.6), 글리프 폭 5pt, FontBBox [-100 -300 900 1200] × 10pt
  const g = { x: 100, y: 200, ax: -6, ay: 0, sizePt: 10, unitPt: 0.01 };
  const adv = { sign: -1, widthPt: 5 };
  // 전진 선분 x 94~100, 폭 100~105, FontBBox 가로 99~109 · 세로 197~212(위 1.0em·아래 0.25em 은 197.5~210)
  assert.deepEqual(formGlyphBox(g, [-100, -300, 900, 1200], adv), [94, 197, 109, 212]);
  // 양수 전진은 그대로(기존 시험과 같은 값) — 폭이 전진보다 길면 폭까지
  assert.deepEqual(formGlyphBox({ ...g, ax: 6 }, [-100, -300, 900, 1200], { sign: 1, widthPt: 5 }), [99, 197, 109, 212]);
  assert.deepEqual(formGlyphBox({ ...g, ax: 2 }, null, { sign: 1, widthPt: 5 }), [100, 197.5, 105, 210]);
});

test("D38 글자 공간 전진(textAdvance): (w/1000 × 크기 + Tc + 낱말 사이(공백만)) × 가로 배율 — ISO 32000-1 9.4.4 를 따로 셈", () => {
  const font = (w, space) => ({ width: () => w, isSpace: () => space });
  assert.equal(textAdvance({ unit: {}, font: font(500, true), state: { size: 10, tc: -6, tw: 0.5, hScale: 1 } }), -0.5);
  assert.equal(textAdvance({ unit: {}, font: font(500, false), state: { size: 10, tc: 1, tw: 0.5, hScale: 2 } }), 12);
  assert.equal(textAdvance({ unit: {}, font: font(null, false), state: { size: 10, tc: 0, tw: 0, hScale: 1 } }), 0);
});

// ③ 표본 뽑기 상한(과제 12 앞 고침 — clik-nia-gdx-2024 3쪽 그리기 15,808): 쪽의 pdfimages 줄이 MAX_EXTRACT_ROWS 를 넘어 poppler 표본을 뽑지 않았을 때
const clean = { insideValues: 1, outside: { count: 0, max: 0, mean: 0, over: 0, overRatio: 0 } };
const dirty = { insideValues: 1, outside: { count: 3, max: 40, mean: 0.5, over: 1, overRatio: 0.01 } };

test("③ 상한: 무손실은 PDF.js 그리기 길로 판정(스펙 — poppler 가 없으면 PDF.js 0) — 깨끗하면 PASS, 칸 밖이 다르면 FAIL", () => {
  assert.equal(checkLimitedCells({ pdfjs: clean, isLossy: false, rows: 15808 }).status, "PASS");
  assert.equal(checkLimitedCells({ pdfjs: dirty, isLossy: false, rows: 15808 }).status, "FAIL");
  assert.equal(checkLimitedCells({ pdfjs: { ...clean, insideValues: 2 }, isLossy: false, rows: 15808 }).status, "FAIL");
});

test("③ 상한: 손실 원본은 poppler 평균을 볼 수 없어 PDF.js 가 깨끗해도 PASS 가 아니라 SKIP + 사람 확인, PDF.js 가 다르면 FAIL", () => {
  const v = checkLimitedCells({ pdfjs: clean, isLossy: true, rows: 15808 });
  assert.deepEqual([v.status, v.humanCheck], ["SKIP", true]);
  assert.match(v.reason, /15808/u);
  assert.equal(checkLimitedCells({ pdfjs: dirty, isLossy: true, rows: 15808 }).status, "FAIL");
});

test("③ 상한: PDF.js 값도 얻지 못하면 검증기의 한계 — FAIL 이 아니라 SKIP + 사람 확인", () => {
  for (const pdfjs of [null, { sizeMismatch: true, insideValues: -1, outside: null }]) {
    const v = checkLimitedCells({ pdfjs, isLossy: false, rows: 500 });
    assert.deepEqual([v.status, v.humanCheck], ["SKIP", true]);
  }
});

test("③ 상한: 마스크(SMask·/Mask)는 PDF.js 그리기 길로 따로 얻을 수 없다 — 본체가 깨끗해도 마스크가 있으면 조용한 PASS 가 아니라 SKIP + 사람 확인", () => {
  const v = checkLimitedCells({ pdfjs: clean, isLossy: false, rows: 15808, masks: 1 });
  assert.deepEqual([v.status, v.humanCheck], ["SKIP", true]);
  assert.match(v.reason, /마스크/u);
  assert.equal(checkLimitedCells({ pdfjs: dirty, isLossy: false, rows: 15808, masks: 1 }).status, "FAIL");
});

// 과제 12 앞 고침 1 검토 I4: 음수 글자 크기(Tf < 0)·음수 가로 배율(Tz < 0). 가로 몫(폭·FontBBox 가로)은 sign(크기 × 가로 배율), 세로 몫(위아래 em·FontBBox 세로)은
// sign(크기) 를 곱한다. 기대값은 엔진 판정 상자(redact-glyphs.ts judgeOf, 잉크 없음 — 검토 탐침 d38-probe 표)와 같다
const D38_BB = [-100, -300, 900, 1200];
function d38Glyph({ size, hScale = 1, tc = 0, w = 500, frame = [1, 0, 0, 1] }) {
  const [a, b, c, d] = frame;
  const tx = ((w / 1000) * size + tc) * hScale;
  const font = { width: () => w, isSpace: () => false };
  return { unit: 0, x: 100, y: 200, ax: tx * a, ay: tx * b, unitPt: (Math.abs(size * hScale) * Math.hypot(a, b)) / 1000, sizePt: Math.abs(size) * Math.hypot(c, d), font, state: { size, hScale, tc, tw: 0 } };
}
const d38Of = (spec) => {
  const g = d38Glyph(spec);
  return formGlyphBox(g, D38_BB, formAdvance(g)).map((v) => Math.round(v * 1e9) / 1e9);
};

test("I4 D38: 음수 글자 크기·음수 크기와 큰 Tc·음수 Tz·90° 돌린 음수 크기에서 엔진 판정 상자와 같은 쪽을 본다", () => {
  assert.deepEqual(d38Of({ size: -10 }), [91, 188, 101, 203]);
  assert.deepEqual(d38Of({ size: -10, tc: 6 }), [91, 188, 101, 203]);
  assert.deepEqual(d38Of({ size: 10, hScale: -1 }), [91, 197, 101, 212]);
  assert.deepEqual(d38Of({ size: -10, frame: [0, 1, -1, 0] }), [97, 191, 112, 201]);
  // 양수 크기는 그대로(samsung 갈래 — Tc 가 큰 음수)
  assert.deepEqual(d38Of({ size: 10 }), [99, 197, 109, 212]);
  assert.deepEqual(d38Of({ size: 10, tc: -6 }), [99, 197, 109, 212]);
  assert.deepEqual(d38Of({ size: 10, frame: [0, 1, -1, 0] }), [88, 199, 103, 209]);
});

// 과제 12 앞 고침 2 — 재검토 N4(탐침 unchanged-probe): 엔진이 마스크만 바뀌어야 할 그리기에서 사본을 만들되 본체는 원래와 바이트까지 같고
// 원래 손실 SMask 를 그대로 가리키면, unchangedDraw 는 참이다. ③ 은 본체 PASS·마스크 기록이라 그것만으로 ④ 에서 빼면 잘못이 PASS 로 숨는다.
async function unchangedProbe() {
  const body = Array.from({ length: 64 }, (_, i) => (i < 3 ? 0 : 200));
  const dct = [0xff, 0xd8, 1, 2, 3, 4, 0xff, 0xd9];
  const mk = async (copy) => {
    const doc = await PDFDocument.create();
    const ctx = doc.context;
    const m = imageStream(ctx, dct, { Width: 8, Height: 8, Filter: "DCTDecode" });
    const im = imageStream(ctx, body, { Width: 8, Height: 8, SMask: m });
    const target = copy ? imageStream(ctx, body, { Width: 8, Height: 8, SMask: m }) : im; // 엔진 잘못: 사본이 원래 손실 마스크를 가리킴
    return { doc, im: refKey(im), m: refKey(m), target: refKey(target) };
  };
  return { bare: await mk(false), out: await mk(true) };
}

test("N4 사본이 본체만 같고 원래 손실 마스크를 가리키면 바뀐 것 없는 그리기로 빼지 않아 ④ FAIL(탐침 unchanged-probe)", async () => {
  const { bare, out } = await unchangedProbe();
  const same = unchangedDraw(bare.doc, bare.im, out.doc, out.target);
  assert.equal(same, true, "양성 대조: 같은 스트림 판정은 참이다");
  const v = { status: "PASS", smask: { record: { lossy: true } }, mask: null };
  const outRow = { ref: out.target, smask: { ref: out.m }, mask: null };
  const unchanged = unchangedRewrite(same, v, outRow);
  assert.equal(unchanged, false, "③ 이 마스크를 견주지 못했는데 ④ 에서 뺐다");
  const rewrittenOut = rewrittenOutOf([{ ...v, out: { row: outRow }, unchanged }]);
  const hashOf = (d, r) => (r === out.m ? "hM" : "hI");
  const copies = rewriteCopies(out.doc, rewrittenOut, new Map([[out.target, 1], [out.m, 1]]), hashOf);
  const verdictOf = checkImageHashes({
    touched: new Map([[bare.im, 1], [bare.m, 1]]), use: new Map([[bare.im, 1], [bare.m, 1]]), hashOf: (r) => (r === bare.m ? "hM" : "hI"),
    before: new Map([["hI", 1], ["hM", 1]]), after: new Map([["hI", 1], ["hM", 1]]), copies,
  });
  assert.equal(verdictOf.status, "FAIL", verdictOf.reason);
});

test("N4 대조: 본체와 있는 마스크 모두 ③ PASS 면 바뀐 것 없는 그리기로 뺀다, 같은 스트림이 아니면 빼지 않는다", () => {
  const outRow = { ref: "9 0", smask: { ref: "8 0" }, mask: null };
  assert.equal(unchangedRewrite(true, { status: "PASS", smask: { status: "PASS" }, mask: null }, outRow), true);
  assert.equal(unchangedRewrite(true, { status: "PASS", smask: null, mask: null }, { ref: "9 0" }), true, "마스크 없음");
  assert.equal(unchangedRewrite(true, { status: "SKIP", smask: null, mask: null }, { ref: "9 0" }), false, "③ SKIP(손실·상한)");
  assert.equal(unchangedRewrite(false, { status: "PASS", smask: { status: "PASS" }, mask: null }, outRow), false);
});

test("고침 2: 바뀐 것 없는 그리기로 본 자리도 사본 줄에 든다 — 엔진이 칸이 이미 채움 값인 그리기를 다시 써서(사본이 버릴 /Name 이 있어 건너뛰지 않음) 원래와 바이트까지 같은 사본이 생기면 그 사본도 다시 쓴 자리에서만 그린다(clik-nia-gdx-2024 3쪽)", async () => {
  const doc = await PDFDocument.create();
  const copy = imageStream(doc.context, [7, 7]);
  const row = (unchanged) => ({ status: "PASS", smask: null, mask: null, out: { row: { ref: refKey(copy) } }, unchanged });
  const rewrittenOut = rewrittenOutOf([row(false), row(false), row(true)]);
  assert.equal(rewrittenOut.length, 3);
  const copies = rewriteCopies(doc, rewrittenOut, new Map([[refKey(copy), 3]]), () => H);
  assert.equal(copies.get(H), 1, "사본을 다시 쓴 자리 셋에서만 그린다");
  const v = checkImageHashes({ touched: new Map([["40 0", 2]]), use: new Map([["40 0", 5]]), hashOf: () => H, before: new Map([[H, 1]]), after: new Map([[H, 2]]), copies });
  assert.equal(v.status, "PASS", v.reason);
});
