import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeChar, readsBack, widthDiff, type GlyphSource, type NewFont, type NewGlyphNeed, type ThirdStep } from "./line-encode.ts";
import { formDoc, formXObject, lineDoc, modelOf, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

test("인코딩이 고른 코드를 ToUnicode 가 다른 글자로 읽으면 거절", async () => {
  // 내장되지 않은 WinAnsi 폰트: "€" 는 인코딩으로 코드 0x80 이지만 ToUnicode 는 0x80 을 "X" 로 읽는다.
  // 요약의 문서와 다른 점: 0x80 을 한 번 찍어 둔다(찍힌 글자). 과제 6 의 usableCode 는 찍히지 않은 코드에서 "그리는 글자 = 읽히는 글"을
  // 이미 보므로, 찍히지 않은 0x80 은 되읽기 전에 후보에서 빠진다(그러면 이 검사만 잡는 입력이 아니다). 폭 표도 0x80 을 덮게 넓힌다.
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB\\200) Tj ET"], (c) => ({
    F1: simpleFont(c, { last: 255, widths: widthsOf({}, 32, 255), toUnicode: toUnicodeCMap({ 0x80: "X" }, 1) }),
  }));
  const m = await modelOf(doc);
  assert.deepEqual(encodeChar("€", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "readback" });
  assert.equal(encodeChar("B", m.read.glyphs[0]!, m.read.glyphs, m.deps.set).ok, true);
  // 되읽기 자체: 0x80 은 한 글자로 나뉘지만 "€" 로 읽히지 않는다. "X" 로는 읽히지만 내장되지 않은 폰트라 뷰어가 그리는 것은 "€" 다
  const f = m.read.glyphs[0]!.font, u = m.read.glyphs[2]!.unit;
  assert.equal(readsBack(f, u, "€"), false);
  assert.equal(readsBack(f, u, "X"), false);
  assert.equal(readsBack(f, m.read.glyphs[1]!.unit, "B"), true);
});

test("이웃 사전에 없으면 같은 줄의 같은 이름·같은 종류 사전을 본다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf (Z) Tj /F3 10 Tf (Q) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
    F3: simpleFont(c, { base: "CCCCCC+Other", embedded: true }),
  }));
  const m = await modelOf(doc);
  const z = encodeChar("Z", m.read.glyphs[0]!, m.read.glyphs, m.deps.set);
  assert.ok(z.ok && z.value.fontName === "F2" && z.value.unit.code === 90);
  // Q 는 다른 글꼴(Other)의 사전에만 찍혔다 — 쓰지 않는다
  assert.deepEqual(encodeChar("Q", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "glyph-missing" });
});

test("같은 이름이어도 다른 줄의 사전은 보지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj 0 -50 Td /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }), F2: simpleFont(c, { base: "BBBBBB+Nanum", embedded: true }),
  }));
  const m = await modelOf(doc);
  const line0 = m.read.glyphs.slice(m.lines[0]!.first, m.lines[0]!.last + 1);
  assert.deepEqual(encodeChar("Z", line0[0]!, line0, m.deps.set), { ok: false, reason: "glyph-missing" });
});

test("빈 이름끼리는 같은 글꼴로 보지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf (Z) Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "", embedded: true }), F2: simpleFont(c, { base: "", embedded: true }),
  }));
  const m = await modelOf(doc);
  assert.deepEqual(encodeChar("Z", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "glyph-missing" });
});

test("다른 문서에서 만든 찍힌 글자 집합으로는 찍힌 글자로 인정되지 않는다", async () => {
  const make = () => lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const m1 = await modelOf(await make());
  const m2 = await modelOf(await make());
  assert.equal(encodeChar("B", m1.read.glyphs[0]!, m1.read.glyphs, m1.deps.set).ok, true);
  assert.deepEqual(encodeChar("B", m1.read.glyphs[0]!, m1.read.glyphs, m2.deps.set), { ok: false, reason: "glyph-missing" });
});

test("readsBack: 코드가 그 폰트에서 한 글자로 나뉘고 그 글자로 읽힌다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const m = await modelOf(doc);
  const f = m.read.glyphs[0]!.font;
  assert.equal(readsBack(f, { code: 0x41, bytes: 1 }, "A"), true);
  assert.equal(readsBack(f, { code: 0x41, bytes: 1 }, "B"), false);
  assert.equal(readsBack(f, { code: 0x41, bytes: 2 }, "A"), false); // 1바이트 폰트에 2바이트 코드
});

test("widthDiff: 폭 차에 1바이트 공백의 Tw 를 넣는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 2 Tw 100 700 Td (A B) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: widthsOf({ A: 600, " ": 250 }, 32, 126), embedded: true }) }));
  const m = await modelOf(doc);
  const [a, sp] = [m.read.glyphs[0]!, m.read.glyphs[1]!];
  assert.equal(widthDiff(a, { font: a.font, fontName: "F1", unit: sp.unit, width: 250 }), 250 + 200 - 600);
  assert.equal(widthDiff(sp, { font: a.font, fontName: "F1", unit: a.unit, width: 600 }), 600 - (250 + 200));
});

test("같은 이름이어도 종류(kind)가 다른 사전은 보지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (A) Tj /F2 10 Tf <005A> Tj ET"], (c) => ({
    F1: simpleFont(c, { base: "AAAAAA+Nanum", embedded: true }),
    F2: type0Font(c, { base: "BBBBBB+Nanum", embedded: true, toUnicode: toUnicodeCMap({ 0x5a: "Z" }, 2) }),
  }));
  const m = await modelOf(doc);
  assert.equal(m.read.glyphs[1]!.text, "Z");
  assert.deepEqual(encodeChar("Z", m.read.glyphs[0]!, m.read.glyphs, m.deps.set), { ok: false, reason: "glyph-missing" });
  // 같은 종류면 쓴다(대조): 그 사전 자신을 이어받으면 찍힌 코드를 고른다
  assert.equal(encodeChar("Z", m.read.glyphs[1]!, m.read.glyphs, m.deps.set).ok, true);
});

test("readsBack: 읽히는 글이 같아도 그 코드로 나뉘지 않으면 거짓(나뉨 검사만 잡는 폰트)", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const real = (await modelOf(doc)).read.glyphs[0]!.font;
  // 글은 코드만 보고 "A" 를 주지만 바이트를 다르게 나누는 폰트(대응표와 codespace 가 어긋난 폰트를 흉내)
  const odd = new Proxy(real, { get: (t, key) => (key === "split" ? () => [{ code: 0x41, bytes: 2 }] : key === "text" ? () => "A" : Reflect.get(t, key)) });
  assert.equal(readsBack(odd, { code: 0x41, bytes: 1 }, "A"), false);
  assert.equal(readsBack(real, { code: 0x41, bytes: 1 }, "A"), true);
});

test("자원 이름이 없는 글자(폼 안)를 이어받으면 unnamed-font", async () => {
  const doc = await formDoc("q /X1 Do Q BT /F1 10 Tf 10 10 Td (B) Tj ET", { X1: formXObject("BT /F1 10 Tf 100 700 Td (AB) Tj ET") });
  const m = await modelOf(doc);
  const g = m.read.glyphs.find((x) => x.inForm)!;
  assert.equal(g.fontName, null);
  assert.deepEqual(encodeChar("B", g, m.read.glyphs, m.deps.set), { ok: false, reason: "unnamed-font" });
});

// 4단계 C 과제 7 — 셋째 걸음 단위 시험(수정 1 m3). 찾기·조각은 이음매로 준다
const t3Doc = () => lineDoc(["BT /T3 10 Tf 100 700 Td (AB) Tj ET"], (c) => {
  const proc = c.register(c.stream("600 0 0 0 600 700 d1 0 0 600 700 re f"));
  return { T3: c.register(c.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000], Resources: {},
    CharProcs: { A: proc, B: proc }, Encoding: { Type: "Encoding", Differences: [65, "A", "B"] }, FirstChar: 65, LastChar: 66, Widths: [600, 600],
  })) };
});
const KEY = "owned:sans-400" as const;
const found = (id: number, inked = true, space = false): GlyphSource => ({ key: KEY, glyphFor: () => ({ id, inked, space }) });

test("셋째 걸음(collect): Type 3 바탕이면 need 를 부르지 않고 glyph-type3, 아니면 need(편집 줄·바탕·글자·번호) 뒤 glyph-missing", async () => {
  const t3 = await modelOf(await t3Doc());
  const seen: NewGlyphNeed[] = [];
  const collect: ThirdStep = { mode: "collect", edit: 7, need: (n) => seen.push(n), source: found(42) };
  assert.deepEqual(encodeChar("C", t3.read.glyphs[1]!, t3.read.glyphs, t3.deps.set, collect), { ok: false, reason: "glyph-type3" });
  assert.equal(seen.length, 0);
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) })));
  const b = m.read.glyphs[1]!;
  assert.deepEqual(encodeChar("Q", b, m.read.glyphs, m.deps.set, collect), { ok: false, reason: "glyph-missing" });
  assert.deepEqual(seen, [{ edit: 7, base: b, char: "Q", id: 42 }]);
  // 찾기가 없음 / 빈 윤곽(공백류 아님)은 need 없이 font-lacks, 공백류는 빈 윤곽이어도 need
  assert.deepEqual(encodeChar("Q", b, m.read.glyphs, m.deps.set, { mode: "collect", edit: 7, need: (n) => seen.push(n), source: { key: KEY, glyphFor: () => null } }), { ok: false, reason: "font-lacks" });
  assert.deepEqual(encodeChar("Q", b, m.read.glyphs, m.deps.set, { mode: "collect", edit: 7, need: (n) => seen.push(n), source: found(43, false) }), { ok: false, reason: "font-lacks" });
  encodeChar("　", b, m.read.glyphs, m.deps.set, { mode: "collect", edit: 7, need: (n) => seen.push(n), source: found(44, false, true) });
  assert.deepEqual(seen.map((n) => n.id), [42, 44]);
  // 공백 " " 은 셋째 걸음으로 가지 않는다(찾기를 부르지 않는다)
  const never: GlyphSource = { key: KEY, glyphFor: () => assert.fail("찾기를 부르면 안 된다") };
  assert.deepEqual(encodeChar(" ", b, m.read.glyphs, m.deps.set, { mode: "collect", edit: 7, need: () => assert.fail(), source: never }), { ok: false, reason: "glyph-missing" });
});

test("셋째 걸음(use): 조각에 그 열쇠가 없거나 그 글리프의 코드가 없으면(살피기와 어긋남 — 방어) glyph-missing", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) })));
  const b = m.read.glyphs[1]!;
  assert.deepEqual(encodeChar("Q", b, m.read.glyphs, m.deps.set, { mode: "use", fonts: new Map(), source: found(42) }), { ok: false, reason: "glyph-missing" });
  const fonts = new Map<typeof KEY, NewFont>([[KEY, { font: b.font, name: "MPFg1", codeOf: new Map([[41, 1]]) }]]);
  assert.deepEqual(encodeChar("Q", b, m.read.glyphs, m.deps.set, { mode: "use", fonts, source: found(42) }), { ok: false, reason: "glyph-missing" });
});
