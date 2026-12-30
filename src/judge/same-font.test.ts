import { test } from "node:test";
import assert from "node:assert/strict";
import type { EmPath } from "../core/em-path.ts";
import { judgeSameFont, type FontSample, type JudgeFace, type JudgeStep, type SampleGlyph } from "./same-font.ts";

// 글자 i(0부터)의 윤곽: 서로 크게 다른 사각형들(글자끼리 우연히 닮지 않게)
const shape = (i: number, dx = 0): EmPath => {
  const x = 0.05 + (i % 5) * 0.12 + dx;
  const y = 0.05 + Math.floor(i / 5) * 0.2;
  return [["M", x, y], ["L", x + 0.08 + i * 0.002, y], ["L", x + 0.08 + i * 0.002, y + 0.15], ["L", x, y + 0.15], ["Z"]];
};
const CHARS = "ABCDEFGHIJKL";
const moveY = (p: EmPath, dy: number): EmPath => p.map((c) => (c[0] === "M" || c[0] === "L" ? [c[0], c[1], c[2] + dy] : c)) as EmPath;
interface Entry { id: number; adv: number; path: EmPath | null }

// 가짜 얼굴: 글자 CHARS[i] → 글리프 i+1. 추가 글리프는 extra 로 더한다.
interface FaceOver {
  adv?: Record<number, number>;
  path?: Record<number, EmPath | null>;
  extra?: Entry[];
  noCmap?: string;
  numGlyphs?: number;
  unitsPerEm?: number;
}
function fakeFace(over: FaceOver = {}): JudgeFace {
  const table = new Map<number, Entry>();
  for (let i = 0; i < CHARS.length; i++) {
    const id = i + 1;
    const path = over.path && id in over.path ? over.path[id]! : shape(i);
    table.set(id, { id, adv: over.adv?.[id] ?? 500, path });
  }
  for (const e of over.extra ?? []) table.set(e.id, e);
  return {
    unitsPerEm: over.unitsPerEm ?? 1000,
    numGlyphs: over.numGlyphs ?? 120,
    glyphForCodePoint: (cp) => {
      const ch = String.fromCodePoint(cp);
      if (over.noCmap?.includes(ch)) return null;
      const i = CHARS.indexOf(ch);
      return i < 0 ? (ch === "." ? { id: 50 } : null) : { id: i + 1 };
    },
    advance: (id) => table.get(id)?.adv ?? 0,
    path: (id) => (table.has(id) ? table.get(id)!.path : []),
  };
}
const moveX = (p: EmPath, dx: number): EmPath => p.map((c) => (c[0] === "M" || c[0] === "L" ? [c[0], c[1] + dx, c[2]] : c)) as EmPath;
const glyph = (i: number, over: Partial<SampleGlyph> = {}): SampleGlyph => ({
  code: i + 1, bytes: 1, text: CHARS[i]!, width: 500, path: shape(i), ...over,
});
const sampleOf = (n: number, over: (i: number) => Partial<SampleGlyph> = () => ({}), identity = false): FontSample => ({
  glyphs: Array.from({ length: n }, (_, i) => glyph(i, over(i))), identity,
});
const run = (s: FontSample, f: JudgeFace, signal?: { aborted: boolean }) => {
  const steps: JudgeStep[] = [];
  const r = judgeSameFont(s, f, (st) => steps.push(st), signal);
  return { r, steps };
};

test("1. 같은 글자 6개, 폭·윤곽 같음 → accept, compared 6", () => {
  const { r } = run(sampleOf(6), fakeFace());
  assert.equal(r.verdict, "accept");
  assert.equal(r.compared, 6);
  assert.equal(r.rescued, 0);
});

test("2. 폭 차 1.01 → reject(폭), 1.00 → accept", () => {
  const bad = run(sampleOf(6, (i) => (i === 2 ? { width: 501.01 } : {})), fakeFace());
  assert.equal(bad.r.verdict, "reject");
  assert.match(bad.r.why, /폭/);
  assert.doesNotMatch(bad.r.why, /윤곽/);
  const ok = run(sampleOf(6, (i) => (i === 2 ? { width: 501 } : {})), fakeFace());
  assert.equal(ok.r.verdict, "accept");
  assert.ok(Math.abs(ok.r.widthMax - 1) < 1e-9);
});

test("3. 윤곽 차 2.01‰ → reject(윤곽), 1.99 → accept", () => {
  // 후보 글리프 하나를 세로 방향으로 옮긴다(가로 선분의 최근접 거리가 옮긴 만큼이 된다)
  const moved = (dy: number): EmPath => moveY(shape(2), dy);
  const bad = run(sampleOf(6), fakeFace({ path: { 3: moved(0.00201) } }));
  assert.equal(bad.r.verdict, "reject");
  assert.match(bad.r.why, /윤곽/);
  const ok = run(sampleOf(6), fakeFace({ path: { 3: moved(0.00199) } }));
  assert.equal(ok.r.verdict, "accept");
  assert.equal(ok.r.rescued, 0);
});

test("4. 비교 4 → unknown(비교 글자 5 미만)", () => {
  const { r } = run(sampleOf(4), fakeFace());
  assert.equal(r.verdict, "unknown");
  assert.match(r.why, /비교 글자 5 미만/);
});

test("5. 글자 10 가운데 대응 못 정함 3 → unknown(30% > 20%), 2 → 판정 계속", () => {
  const unmapped = (n: number) => (i: number): Partial<SampleGlyph> => (i < n ? { text: null } : {});
  const three = run(sampleOf(10, unmapped(3)), fakeFace());
  assert.equal(three.r.verdict, "unknown");
  assert.equal(three.r.unreadable, 3);
  assert.match(three.r.why, /대응 못 정한/);
  const two = run(sampleOf(10, unmapped(2)), fakeFace());
  assert.equal(two.r.verdict, "accept");
  assert.equal(two.r.unreadable, 2);
  assert.equal(two.r.compared, 8);
});

test("6. cmap 에 없는 글자 1 → reject(없는 글자), 대응 못 정함 30% 가 함께 있으면 unknown 이 먼저", () => {
  const { r } = run(sampleOf(8), fakeFace({ noCmap: "H" }));
  assert.equal(r.verdict, "reject");
  assert.match(r.why, /없는 글자/);
  assert.equal(r.missing, 1);
  const both = run(sampleOf(10, (i) => (i < 3 ? { text: null } : {})), fakeFace({ noCmap: "J" }));
  assert.equal(both.r.verdict, "unknown");
  assert.equal(both.r.missing, 1);
});

test("6b. 후보 글리프 0 번도 없는 글자", () => {
  const f = fakeFace();
  const zero: JudgeFace = { ...f, glyphForCodePoint: (cp) => (cp === 72 ? { id: 0 } : f.glyphForCodePoint(cp)) };
  assert.equal(run(sampleOf(8), zero).r.verdict, "reject");
});

test("7. 양쪽 모두 잉크 없음 → 거리 0, 한쪽만 → 불일치", () => {
  const both = run(sampleOf(6, (i) => (i === 1 ? { path: [] } : {})), fakeFace({ path: { 2: [] } }));
  assert.equal(both.r.verdict, "accept");
  assert.equal(both.r.outlineMax, 0);
  const pdfOnly = run(sampleOf(6, (i) => (i === 1 ? { path: [] } : {})), fakeFace());
  assert.equal(pdfOnly.r.verdict, "reject");
  assert.match(pdfOnly.r.why, /윤곽/);
  assert.equal(pdfOnly.steps.some((s) => s.at === 3), false); // PDF 글자에 잉크가 없으면 구제하지 않는다
  const candOnly = run(sampleOf(6), fakeFace({ path: { 2: [] } }));
  assert.equal(candOnly.r.verdict, "reject");
});

// 구제 대조 시험: 글자 '.'(cmap 글리프 50)의 윤곽은 PDF 와 다르지만 같은 얼굴의 글리프 99 는 PDF 와 1‰ 안
// 점(.)의 윤곽: 얼굴의 다른 글자 윤곽과 겹치지 않는 모양
const DOT = shape(13);
const dotSample = (dotWidth = 500) => ({
  glyphs: [...Array.from({ length: 6 }, (_, i) => glyph(i)), { code: 70, bytes: 1, text: ".", width: dotWidth, path: DOT }],
  identity: false,
}) as FontSample;
const rescueFace = (altAdv: number) => fakeFace({
  extra: [{ id: 50, adv: 500, path: shape(14) }, { id: 99, adv: altAdv, path: moveY(DOT, 0.001) }],
});

test("8. 구제 양성 대조: 다른 글리프(99)가 윤곽 1‰·폭 0.5 안 → accept, rescued 1", () => {
  const { r, steps } = run(dotSample(), rescueFace(500.5));
  assert.equal(r.verdict, "accept");
  assert.equal(r.rescued, 1);
  assert.ok(steps.some((s) => s.at === 3));
  // 구제가 없었다면 reject 였다는 대조: 99 번이 없는 얼굴
  const noAlt = run(dotSample(), fakeFace({ extra: [{ id: 50, adv: 500, path: shape(14) }] }));
  assert.equal(noAlt.r.verdict, "reject");
  assert.equal(noAlt.r.rescued, 0);
});

test("8. 그 다른 글리프의 폭이 1.5 다르면 reject", () => {
  const { r } = run(dotSample(), rescueFace(501.5));
  assert.equal(r.verdict, "reject");
  assert.equal(r.rescued, 0);
});

test("8b. 폭만 어긋난 글자는 구제하지 않는다", () => {
  // '.' 의 cmap 글리프 윤곽은 PDF 와 같고 폭만 1.5 다르다. 같은 윤곽·맞는 폭의 다른 글리프(99)가 있어도 reject.
  const f = fakeFace({ extra: [{ id: 50, adv: 501.5, path: DOT }, { id: 99, adv: 500, path: DOT }] });
  const { r, steps } = run(dotSample(), f);
  assert.equal(r.verdict, "reject");
  assert.match(r.why, /폭/);
  assert.equal(r.rescued, 0);
  assert.equal(steps.some((s) => s.at === 3), false);
});

test("8c. 공백류(text null)는 Identity 가 아니면 대응 못 정함으로 센다", () => {
  const s = sampleOf(8, (i) => (i < 2 ? { text: null } : {}));
  const { r } = run(s, fakeFace());
  assert.equal(r.unreadable, 2);
  assert.equal(r.verdict, "unknown"); // 2/8 = 25% > 20%
});

test("폭을 모르는(width null) 글자는 대응 못 정함", () => {
  const { r } = run(sampleOf(10, (i) => (i === 0 ? { width: null } : {})), fakeFace());
  assert.equal(r.unreadable, 1);
  assert.equal(r.compared, 9);
  assert.equal(r.verdict, "accept");
});

test("8c. 전체 견주기(단계 3)는 색인을 만드는 동안에도 진행을 알린다 — 총량은 그대로, 값은 되돌아가지 않고 끝에서 total(과제 13)", () => {
  const { r, steps } = run(dotSample(), fakeFace({ numGlyphs: 2000, extra: [{ id: 50, adv: 500, path: shape(14) }, { id: 99, adv: 500, path: moveY(DOT, 0.001) }] }));
  assert.equal(r.verdict, "accept");
  const s3 = steps.filter((s) => s.at === 3);
  assert.ok(s3.length >= 4, `단계 3 알림 ${s3.length}번`);
  assert.deepEqual(s3[0], { at: 3, done: 0, total: s3[0]!.total });
  assert.ok(s3.every((s) => s.total === s3[0]!.total));
  assert.ok(s3.every((s, i) => i === 0 || s.done >= s3[i - 1]!.done));
  assert.equal(s3.at(-1)!.done, s3[0]!.total);
  assert.ok(s3.some((s) => s.done > 0 && s.done < s.total), "색인 도중 알림");
});

test("9. 모두 맞으면 onStep 에 at 3 이 오지 않는다, 단계 차례는 1 → 2", () => {
  const { steps } = run(sampleOf(6), fakeFace());
  assert.equal(steps.some((s) => s.at === 3), false);
  const ats = steps.map((s) => s.at);
  assert.deepEqual(ats, [...ats].sort());
  assert.deepEqual(steps.filter((s) => s.at === 1).at(-1), { at: 1, done: 6, total: 6 });
  assert.deepEqual(steps.filter((s) => s.at === 2).at(-1), { at: 2, done: 6, total: 6 });
});

test("10. identity 참이고 text null 이면 CID 를 글리프 번호로 견준다(0 < cid < numGlyphs)", () => {
  const s = sampleOf(8, (i) => ({ text: null, cid: i + 1 }), true);
  const ok = run(s, fakeFace());
  assert.equal(ok.r.verdict, "accept");
  assert.equal(ok.r.compared, 8);
  // cid 없이 code 가 곧 CID 인 경우도 같다
  assert.equal(run(sampleOf(8, () => ({ text: null }), true), fakeFace()).r.verdict, "accept");
  // 범위 밖(0, numGlyphs 이상)은 대응 못 정함
  const out = run(sampleOf(10, (i) => ({ text: null, cid: i === 0 ? 0 : i === 1 ? 120 : i + 1 }), true), fakeFace());
  assert.equal(out.r.unreadable, 2);
  assert.equal(out.r.verdict, "accept");
  // identity 거짓이면 CID 를 보지 않는다
  assert.equal(run(sampleOf(8, (i) => ({ text: null, cid: i + 1 }), false), fakeFace()).r.verdict, "unknown");
});

test("10b. identity 이고 text null 인데 조각 쪽 잉크가 없으면(공백류) CID 로 견주지 않고 대응 못 정함", () => {
  // 부분 글꼴은 CID 를 새로 매긴다(pdf-lib) — 공백의 CID 3 이 후보의 글리프 3(잉크 있음·폭 다름)을 가리킨다
  const blank = (path: EmPath): FontSample => ({
    glyphs: [...Array.from({ length: 8 }, (_, i) => glyph(i)), { code: 3, bytes: 2, text: null, width: 280, path, cid: 3 }],
    identity: true,
  });
  for (const path of [[], [["M", 0.1, 0.1]]] as EmPath[]) { // 빈 경로·홀로 선 점(퇴화 부분 경로만)
    const { r } = run(blank(path), fakeFace());
    assert.equal(r.verdict, "accept", JSON.stringify(path));
    assert.equal(r.unreadable, 1);
    assert.equal(r.compared, 8);
  }
  // 잉크가 있으면 여전히 CID 로 견준다(글리프 3 과 윤곽·폭이 달라 reject)
  const inked = blank(shape(9));
  assert.equal(run(inked, fakeFace()).r.verdict, "reject");
});

test("11. signal.aborted 가 참이 되면 다음 글자에서 unknown(취소)", () => {
  const signal = { aborted: false };
  let n = 0;
  const r = judgeSameFont(sampleOf(10), fakeFace(), () => { if (++n === 3) signal.aborted = true; }, signal);
  assert.equal(r.verdict, "unknown");
  assert.equal(r.why, "취소");
});

test("11b. 구제 단계에서도 취소된다", () => {
  const signal = { aborted: false };
  const r = judgeSameFont(dotSample(), rescueFace(500), (st) => { if (st.at === 3) signal.aborted = true; }, signal);
  assert.equal(r.why, "취소");
});

test("글리프가 하나도 없으면 unknown", () => {
  assert.equal(run({ glyphs: [], identity: false }, fakeFace()).r.verdict, "unknown");
});

test("후보의 em 이 1000 이 아니면 폭을 1000분율로 환산한다", () => {
  const f = fakeFace();
  const f2: JudgeFace = { ...f, unitsPerEm: 2000, advance: (id) => f.advance(id) * 2 };
  assert.equal(run(sampleOf(6), f2).r.verdict, "accept");
});

// ---- 검토 반영(fix round 1) ----

test("m1. 대응 못 정함 21% 는 unknown, 20% 는 계속", () => {
  const mk = (n: number): FontSample => ({
    glyphs: Array.from({ length: 100 }, (_, i) => glyph(i % 12, i < n ? { text: null } : {})), identity: false,
  });
  assert.equal(run(mk(21), fakeFace()).r.verdict, "unknown");
  assert.equal(run(mk(20), fakeFace()).r.verdict, "accept");
});

test("m1. 비교 5 는 accept(경계)", () => {
  assert.equal(run(sampleOf(5), fakeFace()).r.verdict, "accept");
});

test("m1. PDF 잉크 있고 후보 cmap 글리프 잉크 없음 — 구제가 돈다", () => {
  const f = fakeFace({ extra: [{ id: 50, adv: 500, path: [] }, { id: 99, adv: 500, path: moveY(DOT, 0.001) }] });
  const { r, steps } = run(dotSample(), f);
  assert.ok(steps.some((s) => s.at === 3));
  assert.equal(r.verdict, "accept");
  assert.equal(r.rescued, 1);
});

test("m1. 후보 쪽 홀로 선 점 부분 경로는 빼고 견준다", () => {
  const lone: EmPath = [...shape(2), ["M", 0.9, 0.9], ["L", 0.9, 0.9]];
  assert.equal(run(sampleOf(6), fakeFace({ path: { 3: lone } })).r.verdict, "accept");
});

test("I2. 시료 쪽 홀로 선 점 부분 경로도 뺀다 — accept, rescued 0", () => {
  const lone: EmPath = [...shape(2), ["M", 0.9, 0.9], ["L", 0.9, 0.9]];
  const { r, steps } = run(sampleOf(6, (i) => (i === 2 ? { path: lone } : {})), fakeFace());
  assert.equal(r.verdict, "accept");
  assert.equal(r.rescued, 0);
  assert.equal(steps.some((s) => s.at === 3), false);
  // 점 하나뿐인 시료 글자는 잉크 없음 — 후보도 비면 일치
  const dotOnly = run(sampleOf(6, (i) => (i === 2 ? { path: [["M", 0.5, 0.5]] } : {})), fakeFace({ path: { 3: [] } }));
  assert.equal(dotOnly.r.verdict, "accept");
});

test("I4. 후보 advance 가 NaN 이면 reject(폭), 시료 width 가 NaN 이면 대응 못 정함", () => {
  const nanAdv = run(sampleOf(6), fakeFace({ adv: { 3: Number.NaN } }));
  assert.equal(nanAdv.r.verdict, "reject");
  assert.match(nanAdv.r.why, /폭/);
  assert.equal(nanAdv.r.widthMax, Infinity);
  const nanWidth = run(sampleOf(10, (i) => (i === 0 ? { width: Number.NaN } : {})), fakeFace());
  assert.equal(nanWidth.r.unreadable, 1);
  assert.equal(nanWidth.r.verdict, "accept");
  assert.equal(run(sampleOf(6, (i) => (i < 2 ? { width: Number.NaN } : {})), fakeFace()).r.verdict, "unknown");
});

test("I4. unitsPerEm 이 유한한 양수가 아니면 unknown", () => {
  for (const u of [0, -1, Number.NaN, Infinity]) {
    const r = run(sampleOf(6), fakeFace({ unitsPerEm: u })).r;
    assert.equal(r.verdict, "unknown", `upm=${u}`);
  }
});

test("I1. 좌표가 상한을 넘는 시료 윤곽은 즉시 끝나고 불일치로 본다", () => {
  const t0 = Date.now();
  const { r } = run(sampleOf(6, (i) => (i === 1 ? { path: moveX(shape(1), 1e14) } : {})), fakeFace());
  assert.equal(r.verdict, "reject");
  assert.ok(Date.now() - t0 < 2000);
});

test("m2. 후보 윤곽을 읽지 못하면(null) 윤곽 불일치로 본다", () => {
  const { r } = run(sampleOf(6), fakeFace({ path: { 3: null } }));
  assert.equal(r.verdict, "reject");
  assert.match(r.why, /윤곽/);
  assert.equal(r.unreadable, 0);
  // PDF 글자도 잉크 없음이어도 null 은 일치로 치지 않는다
  assert.equal(run(sampleOf(6, (i) => (i === 2 ? { path: [] } : {})), fakeFace({ path: { 3: null } })).r.verdict, "reject");
});
