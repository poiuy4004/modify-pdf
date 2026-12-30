import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import { ownedKey, userKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { GLYPH_TAG_HASH_CHARS } from "../core/glyph-font-limits.ts";
import type { FontKey } from "../core/objects.ts";
import { EngineError } from "./errors.ts";
import { forgetFonts, registerFont, registeredFont, resetRegistry } from "./font-registry.ts";
import { sha256Hex } from "./font-registry-open.ts";
import { createFontReader } from "./line-font.ts";
import { glyphFontId, glyphSubset, newFontNames, resetGlyphSubsets } from "./line-glyph-subset.ts";
import { glyphSubsetTag, subsetTag } from "./subset-font.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { readDirectory } from "../core/sfnt-directory.ts";
import { collectionOf } from "./test-support/font-edits.ts";
import { cffSubrBomb, descendantOf, gidOf, reachableBytes, reaches, widthTable } from "./test-support/glyph-subset-docs.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

async function owned(k: FontKey) {
  await registerFont(ownedKey(k), fontBytes(k), fontkit);
  return registeredFont(ownedKey(k));
}
const baseFontOf = (s: Awaited<ReturnType<typeof glyphSubset>>): string => {
  return s.doc.context.lookup(s.fontRef, PDFDict).lookup(PDFName.of("BaseFont"), PDFName).decodeText();
};
const isCode = (code: string) => (e: unknown): boolean => {
  assert.ok(e instanceof EngineError, String(e));
  assert.equal(e.code, code, e.message);
  return true;
};

test("결정성: 캐시를 비우고 두 번 만들어도·차례를 섞어도 폰트 객체 바이트가 같다, 꼬리표·codeOf", async () => {
  const font = await owned("sans-400");
  const ids = [gidOf(font, "ㄱ"), gidOf(font, "가")];
  const a = await glyphSubset(font, ids);
  resetRegistry(); // 캐시뿐 아니라 등록소 얼굴(데워진 글리프 캐시)도 새로 — 결과가 캐시 상태와 무관한가
  resetGlyphSubsets();
  const fresh = await owned("sans-400");
  assert.notEqual(fresh.face, font.face);
  const b = await glyphSubset(fresh, [...ids].reverse());
  assert.notEqual(a, b);
  assert.equal(reachableBytes(a.doc.context, a.fontRef), reachableBytes(b.doc.context, b.fontRef));
  assert.deepEqual(a.ids, [...ids].sort((x, y) => x - y));
  assert.equal(a.key, ownedKey("sans-400"));
  const tag = subsetTag("sans-400", a.ids);
  assert.equal(baseFontOf(a), `${tag}+${font.face.postscriptName}`);
  assert.equal(glyphFontId(a), `glyph:owned:sans-400:${tag}`);
  assert.deepEqual([...a.codeOf], a.ids.map((id, i) => [id, i + 1])); // 오름차순으로 넣었으니 부분 집합 번호 1, 2
  // 같은 요청(차례만 다름)은 캐시에서 같은 객체
  assert.equal(await glyphSubset(fresh, ids), b);
});

test("GSUB 가 바꿀 수 있는 글자(f·i — 합자 fi)여도 든 글리프 = 요청한 번호(layout 을 부르지 않는다)", async () => {
  const font = await owned("sans-400");
  const ids = [gidOf(font, "f"), gidOf(font, "i")];
  const s = await glyphSubset(font, ids);
  assert.deepEqual([...s.codeOf.keys()].sort((x, y) => x - y), [...ids].sort((x, y) => x - y));
  assert.deepEqual([...widthTable(s.doc.context, s.fontRef).keys()], [1, 2]);
});

test("사용자 글꼴: 꼬리표 씨앗은 파일 해시 앞 16자", async () => {
  const bytes = fontBytes("pen-400").slice();
  const hash = await sha256Hex(bytes);
  const k = userKey(hash, 0);
  await registerFont(k, bytes, fontkit);
  const font = registeredFont(k);
  const s = await glyphSubset(font, [gidOf(font, "가")]);
  const tag = glyphSubsetTag(hash.slice(0, GLYPH_TAG_HASH_CHARS), s.ids);
  assert.equal(baseFontOf(s), `${tag}+NanumPen-Regular`);
  assert.equal(glyphFontId(s), `glyph:${k}:${tag}`);
});

for (const [k, sub] of [["sans-400", "CIDFontType0"], ["serif-400", "CIDFontType0"], ["pen-400", "CIDFontType2"]] as const) {
  test(`읽기(${k}): 옆 문서 전용 리더의 LineFont — type0·내장·codesFor·text·/W 폭(반올림 없음)·${sub}·.notdef`, async () => {
    const font = await owned(k);
    const ga = gidOf(font, "가");
    const s = await glyphSubset(font, [ga, gidOf(font, "ㄱ")]);
    assert.equal(descendantOf(s.doc.context, s.fontRef).lookup(PDFName.of("Subtype"), PDFName).decodeText(), sub);
    const lf = await createFontReader(s.doc.context, nodeCMaps).read(s.fontRef);
    assert.equal(lf.kind, "type0");
    assert.equal(lf.embedded, true);
    assert.equal(lf.trouble, null);
    const code = s.codeOf.get(ga)!;
    assert.deepEqual(lf.codesFor("가"), [{ code, bytes: 2 }]);
    assert.equal(lf.text({ code, bytes: 2 }), "가");
    const w = widthTable(s.doc.context, s.fontRef).get(code)!;
    assert.equal(w, font.face.getGlyph(ga)!.advanceWidth * (1000 / font.face.unitsPerEm));
    assert.equal(lf.width({ code, bytes: 2 }), w);
    // .notdef: 부분 집합 프로그램의 글리프 0 이 있다(잉크 근거가 있다 — 없으면 null)
    assert.notEqual(lf.ink?.({ code: 0, bytes: 2 }) ?? null, null);
    assert.notEqual(lf.ink?.({ code, bytes: 2 }) ?? null, null);
  });
}

test("모음(ttcf): 같은 바이트 배열의 두 얼굴을 등록해도 열쇠의 얼굴(1)로 만든다 — 얼굴 1 만 「가」 폭을 바꿔 /W 로 가린다", async () => {
  const c = collectionOf(fontBytes("pen-400").slice());
  const face1 = readDirectory(c, new DataView(c.buffer).getUint32(16))!;
  const probe = await owned("pen-400");
  const ga = gidOf(probe, "가");
  const v = new DataView(c.buffer);
  assert.ok(ga < v.getUint16(face1.tables.get("hhea")!.offset + 34)); // 긴 폭 목록 안
  const at = face1.tables.get("hmtx")!.offset + 4 * ga;
  const before = v.getUint16(at);
  v.setUint16(at, before + 100);
  resetRegistry();
  const hash = await sha256Hex(c);
  const k0 = userKey(hash, 0), k1 = userKey(hash, 1);
  await registerFont(k0, c, fontkit);
  await registerFont(k1, c, fontkit);
  const f1 = registeredFont(k1), f0 = registeredFont(k0);
  registeredFont(k1); // 등록소 차례 k0, k1 — 같은 배열의 처음 얼굴(0)로 빠지면 폭이 before 다
  const upm = f1.face.unitsPerEm;
  const s = await glyphSubset(f1, [ga]), s0 = await glyphSubset(f0, [ga]);
  assert.equal(widthTable(s.doc.context, s.fontRef).get(1), (before + 100) * (1000 / upm));
  assert.equal(widthTable(s0.doc.context, s0.fontRef).get(1), before * (1000 / upm));
  const lf = await createFontReader(s.doc.context, nodeCMaps).read(s.fontRef);
  assert.equal(lf.text({ code: 1, bytes: 2 }), "가");
  assert.equal(glyphFontId(s), `glyph:${k1}:${glyphSubsetTag(hash.slice(0, GLYPH_TAG_HASH_CHARS), s.ids)}`);
});

test("범위 밖·글자에 닿지 않는 글리프 번호, 빈 목록은 객체를 만들지 않고 거절", async () => {
  const font = await owned("pen-400");
  const n = font.face.numGlyphs;
  for (const bad of [[0], [n], [-1], [1.5], [n + 100]]) await assert.rejects(glyphSubset(font, bad), isCode("object-unwritable"), String(bad));
  await assert.rejects(glyphSubset(font, []), isCode("object-unwritable"));
  let off = 1;
  while (font.canon.has(off)) off++;
  assert.ok(off < n, "범위 안이지만 cmap 이 닿지 않는 번호가 있다");
  await assert.rejects(glyphSubset(font, [gidOf(font, "가"), off]), isCode("object-unwritable"), `canon 밖 ${off}`);
});

test("I1: 등록소가 열쇠를 잊으면 그 조각을 캐시에서 뺀다, 조각은 글꼴 바이트·얼굴을 붙잡지 않는다", async () => {
  const font = await owned("pen-400");
  const ids = [gidOf(font, "가")];
  const s = await glyphSubset(font, ids);
  assert.equal(reaches(s, [font.bytes.buffer, font.face]), false);
  assert.equal(await glyphSubset(font, ids), s); // 아직 캐시
  forgetFonts([font.key]);
  const again = await owned("pen-400");
  const t = await glyphSubset(again, ids);
  assert.notEqual(t, s); // 잊을 때 빠졌다
  assert.equal(reachableBytes(t.doc.context, t.fontRef), reachableBytes(s.doc.context, s.fontRef));
  resetRegistry();
  assert.notEqual(await glyphSubset(await owned("pen-400"), ids), t); // reset 도 잊음
});

test("I1: 등록소에 없는(잊힌) 글꼴 객체로는 만들지 않는다 — font-unknown", async () => {
  const font = await owned("pen-400");
  forgetFonts([font.key]);
  await assert.rejects(glyphSubset(font, [gidOf(font, "가")]), isCode("font-unknown"));
});

test("n1: 만드는 중에 열쇠가 잊히면 font-unknown(fonts = [열쇠]) — 화면이 다시 등록해 한 번 다시 보낸다", async () => {
  const font = await owned("pen-400");
  const p = glyphSubset(font, [gidOf(font, "가")]);
  forgetFonts([font.key]); // 옆 문서를 만드는 await 사이
  await assert.rejects(p, (e: unknown) => isCode("font-unknown")(e) && assert.deepEqual((e as EngineError).fonts, [font.key]) === undefined);
});

test("I2: 사용자 CFF 의 지수 서브루틴 사슬은 윤곽 문이 곧바로 거절한다(fontkit 해석 전)", async () => {
  const sans = await owned("sans-400");
  const ga = gidOf(sans, "가");
  const bomb = cffSubrBomb(fontkit, fontBytes("sans-400"), ga, 26); // fontkit 이면 2^26 번 되부름(이 PC 에서 2^20 이 134ms — 수 초~수십 초)
  const k = userKey(await sha256Hex(bomb), 0);
  await registerFont(k, bomb, fontkit);
  const font = registeredFont(k);
  const t0 = performance.now();
  await assert.rejects(glyphSubset(font, [ga]), isCode("object-unwritable"));
  assert.ok(performance.now() - t0 < 2000, `${performance.now() - t0}ms`);
});

test("I2: 고치지 않은 사용자 CFF·TrueType 은 문을 지난다", async () => {
  for (const key of ["sans-400", "pen-400"] as const) {
    const bytes = fontBytes(key).slice();
    const k = userKey(await sha256Hex(bytes), 0);
    await registerFont(k, bytes, fontkit);
    const font = registeredFont(k);
    const s = await glyphSubset(font, [gidOf(font, "가"), gidOf(font, "ㄱ")]);
    assert.equal(s.ids.length, 2);
  }
});

test("I2: 보유 글꼴은 문을 지나지 않는다(믿는 파일)", async () => {
  const sans = await owned("sans-400");
  const ga = gidOf(sans, "가");
  // 문의 부름 깊이 상한(10)을 넘는 짧은 사슬(11 단 — fontkit 은 2^11 번이라 곧 끝난다): 문을 돌렸다면 거절됐을 것
  const bomb = cffSubrBomb(fontkit, fontBytes("sans-400"), ga, 11);
  resetRegistry();
  await registerFont(ownedKey("sans-400"), bomb, fontkit);
  const s = await glyphSubset(registeredFont(ownedKey("sans-400")), [ga]);
  assert.deepEqual(s.ids, [ga]);
});

test("이름(D8): 1 부터, 지금 이름과 겹치지 않게, 열쇠 문자열 차례로", () => {
  const keys: GlyphFontKey[] = [ownedKey("serif-400"), ownedKey("sans-400"), ownedKey("serif-400")];
  assert.deepEqual([...newFontNames(new Set(["F1", "MPFg1"]), keys)], [[ownedKey("sans-400"), "MPFg2"], [ownedKey("serif-400"), "MPFg3"]]);
  assert.deepEqual([...newFontNames(new Set(["MPFg0", "MPFg2"]), [ownedKey("pen-400")])], [[ownedKey("pen-400"), "MPFg1"]]);
  assert.equal(newFontNames(new Set(), []).size, 0);
});
