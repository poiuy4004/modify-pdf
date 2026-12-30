// 5단계 B3 과제 17 고침 2(N2·N6): 지우는 /Info 열쇠 아래 간접 글 객체는 그 글에 말이 걸릴 때만 빈 글로 바꾼다(엔진의 같은 대조 — scanString).
// 말이 없는 공유 값(칸 이름 /T·모양 문자열 /DA·링크 /Dest·주석 /Contents 와 같은 객체)은 그대로 두고 /Info 열쇠만 지운다 — 양식·링크가 망가지지 않는다.
// 말이 걸린 공유 값은 비운다 — 그 결과 칸 이름 등이 빈 글이 되는 것은 받아들인다(말이 들어 있었으므로 누출 방지가 우선).
// N6: 원래 /ModDate 가 말이 걸린 간접 글이면 그 객체도 비운다(저장이 열쇠만 새 값으로 바꾸므로 다른 주인이 가리키면 남는다). 셈은 양쪽 모두 ModDate 를 세지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const PLAIN = { Title: "Quarterly", Author: "/Helv 0 Tf 0 g", Subject: "chap1", Keywords: "memo note" };
const HIT_T = "KIM 7731 name", HIT_MOD = "D:20250101KIM7731", PLAIN_MOD = "D:20250101000000";

/** 1쪽 "KIM 7731". 위젯(/T·/DA)·링크(/Dest)·글 주석(/Contents)이 /Info 값과 같은 간접 글을 가리킨다. hit 이면 Title 은 말이 걸린 글 */
async function sharedDoc(hit: boolean, mod: string): Promise<PDFDocument> {
  const doc = await remnantDoc([["KIM 7731"]]);
  const c = doc.context;
  const ref = (s: string): PDFRef => c.register(PDFString.of(s));
  const v = { Title: ref(hit ? HIT_T : PLAIN.Title), Author: ref(PLAIN.Author), Subject: ref(PLAIN.Subject), Keywords: ref(PLAIN.Keywords), ModDate: ref(mod) };
  c.trailerInfo.Info = c.register(c.obj({ ...v, Producer: PDFString.of("x") }));
  const rect = [10, 10, 60, 30];
  const widget = c.register(c.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", Rect: rect, T: v.Title, DA: v.Author }));
  const link = c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: rect, Dest: v.Subject }));
  const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: rect, Contents: v.Keywords }));
  doc.getPage(0).node.set(PDFName.of("Annots"), c.obj([widget, link, note]));
  doc.catalog.set(PDFName.of("ModAlias"), v.ModDate);
  return doc;
}

async function scrubbed(hit: boolean, mod: string) {
  const flow = await scrubFlow(await sharedDoc(hit, mod));
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { docInfo: true });
  const out = await flow.build(state);
  const doc = await reopen(out.saved);
  const annots = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray).asArray().map((a) => doc.context.lookup(a, PDFDict));
  const text = (d: PDFDict, k: string) => d.lookup(PDFName.of(k), PDFString).decodeText();
  return { remnants, out, doc, text, widget: annots[0]!, link: annots[1]!, note: annots[2]! };
}

test("N2: 말이 없는 공유 값은 남고 칸 이름·모양 문자열·링크 목적지·주석 글이 그대로다(/Info 열쇠는 지운다), 셈은 같다", async () => {
  const { remnants, out, doc, text, widget, link, note } = await scrubbed(false, PLAIN_MOD);
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  assert.equal(text(widget, "T"), PLAIN.Title);
  assert.equal(text(widget, "DA"), PLAIN.Author);
  assert.equal(text(link, "Dest"), PLAIN.Subject);
  assert.equal(text(note, "Contents"), PLAIN.Keywords);
  const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict);
  for (const k of ["Title", "Author", "Subject", "Keywords"]) assert.equal(info.has(PDFName.of(k)), false, `${k} 열쇠가 남음`);
  assert.equal(text(doc.catalog, "ModAlias"), PLAIN_MOD, "말 없는 원래 ModDate 를 건드렸다");
});

test("N2: 말이 걸린 공유 값은 비워진다(칸 이름이 빈 글이 됨 — 누출 방지 우선), 나머지 공유 값은 그대로, 셈은 같다", async () => {
  const { remnants, out, text, widget, link } = await scrubbed(true, PLAIN_MOD);
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [HIT_T]))], []);
  assert.equal(text(widget, "T"), "");
  assert.equal(text(widget, "DA"), PLAIN.Author);
  assert.equal(text(link, "Dest"), PLAIN.Subject);
});

test("N6: 원래 /ModDate 가 말이 걸린 간접 글이면 다른 주인이 가리켜도 비워진다, 셈은 같다(ModDate 는 양쪽 다 세지 않는다)", async () => {
  const { remnants, out, doc, text } = await scrubbed(false, HIT_MOD);
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [HIT_MOD]))], []);
  assert.equal(text(doc.catalog, "ModAlias"), "");
});
