import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import { ownedKey } from "../core/glyph-font-key.ts";
import type { FontKey } from "../core/objects.ts";
import { registerFont, registeredFont, resetRegistry } from "./font-registry.ts";
import { createFontReader, fontContext } from "./line-font.ts";
import { overlayResources } from "./line-glyph-overlay.ts";
import { glyphFontId, glyphSubset, resetGlyphSubsets } from "./line-glyph-subset.ts";
import { resourceView } from "./line-resources.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { gidOf } from "./test-support/glyph-subset-docs.ts";
import { nodeCMaps, simpleFont } from "./test-support/line-docs.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

async function subsetOf(k: FontKey, ch: string) {
  await registerFont(ownedKey(k), fontBytes(k), fontkit);
  const font = registeredFont(ownedKey(k));
  const gid = gidOf(font, ch);
  const s = await glyphSubset(font, [gid]);
  return { s, code: s.codeOf.get(gid)! };
}

/** 원본 문서: /F1 이 옆 문서 폰트와 같은 참조 번호를 가진 폰트 */
async function baseWithSameRef(ref: PDFRef) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  ctx.assign(ref, ctx.lookup(simpleFont(ctx))!);
  return resourceView(ctx, ctx.obj({ Font: { F1: ref } }), createFontReader(ctx, nodeCMaps));
}

test("덮개(C1): 새 이름은 id 가 glyph:<열쇠>:<꼬리표> 인 감싼 LineFont, 아니면 원래 자원, 같은 이름은 같은 객체", async () => {
  const sans = await subsetOf("sans-400", "가");
  const pen = await subsetOf("pen-400", "가");
  assert.equal(sans.s.fontRef.tag, pen.s.fontRef.tag); // 옆 문서마다 참조 번호가 같은 차례로 난다
  const base = await baseWithSameRef(sans.s.fontRef);
  const f1 = base.font("F1")!;
  assert.equal(f1.id, sans.s.fontRef.toString());
  const view = await overlayResources(base, new Map([["MPFg2", sans.s], ["MPFg3", pen.s]]), nodeCMaps);
  const a = view.font("MPFg2")!, b = view.font("MPFg3")!;
  assert.equal(a.id, glyphFontId(sans.s));
  assert.equal(b.id, glyphFontId(pen.s));
  assert.equal(new Set([a.id, b.id, f1.id]).size, 3);
  assert.equal(view.font("F1"), f1);
  assert.equal(view.font("MPFg2"), a);
  assert.equal(view.font("없음"), null);
  assert.equal(fontContext(a), null); // 원본 문서 출처가 아니다(GlyphSet.owns 가 거짓)
  assert.equal(view.colorSpaceKind("DeviceRGB"), base.colorSpaceKind("DeviceRGB"));
  assert.equal(view.gsSetsFont("G"), false);
  assert.equal(view.form("X"), null);
});

test("감싼 객체의 ink·codesFor·width·text·kind 는 옆 문서 전용 리더가 읽은 원래 객체와 같다", async () => {
  const { s, code } = await subsetOf("sans-400", "가");
  const base = await baseWithSameRef(s.fontRef);
  const orig = await createFontReader(s.doc.context, nodeCMaps).read(s.fontRef);
  const w = (await overlayResources(base, new Map([["MPFg1", s]]), nodeCMaps)).font("MPFg1")!;
  const u = { code, bytes: 2 };
  assert.notEqual(w, orig);
  assert.equal(w.kind, orig.kind);
  assert.equal(w.embedded, true);
  assert.deepEqual(w.codesFor("가"), orig.codesFor("가"));
  assert.equal(w.width(u), orig.width(u));
  assert.equal(w.text(u), orig.text(u));
  assert.deepEqual(w.ink?.(u), orig.ink?.(u));
  assert.notEqual(w.ink?.(u) ?? null, null);
  assert.deepEqual(w.split(Uint8Array.of(0, code)), orig.split(Uint8Array.of(0, code)));
});

test("덮개 이름이 원래 자원 이름과 겹치면 던진다(D8 이 막는 프로그래밍 오류)", async () => {
  const { s } = await subsetOf("pen-400", "가");
  const base = await baseWithSameRef(s.fontRef);
  await assert.rejects(overlayResources(base, new Map([["F1", s]]), nodeCMaps));
});

test("m5: 같은 조각을 두 덮개에 얹어도 감싼 LineFont 는 조각마다 하나(이름이 달라도)", async () => {
  const { s } = await subsetOf("pen-400", "가");
  const base = await baseWithSameRef(s.fontRef);
  const a = (await overlayResources(base, new Map([["MPFg1", s]]), nodeCMaps)).font("MPFg1");
  const b = (await overlayResources(base, new Map([["MPFg2", s]]), nodeCMaps)).font("MPFg2");
  assert.equal(a, b);
});
