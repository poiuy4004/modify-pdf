import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { userKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { registeredFont, registerFont, resetRegistry } from "./font-registry.ts";
import { sha256Hex } from "./font-registry-open.ts";
import type { Glyph } from "./line-glyphs.ts";
import { glyphKern } from "./line-glyph-kern.ts";
import { resetGlyphSubsets } from "./line-glyph-subset.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { choice, embeddedLines, pageOf, planGlyphs, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { gidOf } from "./test-support/glyph-subset-docs.ts";
import { modelOf } from "./test-support/line-docs.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

/** "가나다" 줄 끝에 "AV" 를 넣은 결과에서 (다→A, A→V) 틈(pt) */
async function gaps(font: ReturnType<typeof choice>) {
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} ET`);
  const model = await modelOf(doc);
  const { result } = await planGlyphs(model, [{ line: 0, print: model.lines[0]!.print, text: "가나다AV", font }], pageOf(doc));
  const o = result.outcomes[0]!;
  assert.ok(o.ok, JSON.stringify(o));
  assert.equal(o.verdict.added, 2);
  const g = result.after.glyphs;
  const at = (t: string): Glyph => g.find((x) => x.text === t)!;
  const gap = (l: Glyph, r: Glyph): number => r.x - (l.x + l.ax);
  return { da: gap(at("다"), at("A")), av: gap(at("A"), at("V")) };
}

const near = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 0.005, `${a} ≈ ${b}`);

test("커닝(D24): 보유 sans-400 의 새 글자 AV 사이 틈 = −15/1000em × 20pt, 원래 글자(다)와 새 글자 사이는 원래대로(0)", async () => {
  await registerOwned("sans-400");
  const r = await gaps(choice("sans-400"));
  near(r.av, (-15 / 1000) * 20);
  near(r.da, 0);
});

test("커닝(D24): 같은 바이트를 사용자 열쇠(trusted 거짓)로 등록하면 커닝 0", async () => {
  const bytes = fontBytes("sans-400");
  const key: GlyphFontKey = userKey(await sha256Hex(bytes), 0);
  await registerFont(key, bytes, fontkit);
  assert.equal(registeredFont(key).trusted, false);
  const r = await gaps({ key, tag: "imported", name: "본고딕 보통" });
  near(r.av, 0);
  near(r.da, 0);
});

test("glyphKern: 보유 글꼴만 xAdvance − advanceWidth(1/1000em), 같은 조각·새 글자 둘이 아니면 0", async () => {
  await registerOwned("sans-400");
  const sans = registeredFont(choice("sans-400").key);
  const a = gidOf(sans, "A"), v = gidOf(sans, "V");
  near(glyphKern({ key: sans.key, id: a }, { key: sans.key, id: v }), -15);
  near(glyphKern({ key: sans.key, id: v }, { key: sans.key, id: a }), glyphKern({ key: sans.key, id: v }, { key: sans.key, id: a })); // 결정적
  assert.equal(glyphKern(undefined, { key: sans.key, id: v }), 0);
  assert.equal(glyphKern({ key: sans.key, id: a }, undefined), 0);
  assert.equal(glyphKern({ key: sans.key, id: a }, { key: choice("serif-400").key, id: v }), 0);
});
