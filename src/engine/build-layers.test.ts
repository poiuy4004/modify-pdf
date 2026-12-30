// 과제 7 고침 1(검토 I3): 끼워 넣은 쪽이 쓰는 층(선택적 내용 그룹)을 바탕 /OCProperties 에 합친다 — 원본 기본 구성에서 꺼져 있던
// 층은 결과에서도 꺼져 있다(화면 = 원본 정규화본 = 저장).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { insertSource } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { renderPage, session } from "./test-support/build-check.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { NOW, insertAll, load, name } from "./test-support/build7.ts";
import { S, pagesDoc, pg } from "./test-support/fix7-docs.ts";
import type { Parts } from "./test-support/fix7-docs.ts";

const BASE = readFixture("en-times.pdf");

/** 쪽0 이 층 "hidden"(기본 꺼짐)과 "shown"(켜짐)에 파란·초록 사각형을 그린다. baseOff 면 /BaseState /OFF + /ON [shown] 꼴 */
const layered = (baseOff = false, tag = "SRC"): Promise<Uint8Array> => pagesDoc(2, (p: Parts) => {
  const hidden = p.ctx.register(p.ctx.obj({ Type: "OCG", Name: S("hidden") }));
  const shown = p.ctx.register(p.ctx.obj({ Type: "OCG", Name: S("shown") }));
  const unused = p.ctx.register(p.ctx.obj({ Type: "OCG", Name: S("unused") }));
  const leaf = p.ctx.lookup(pg(p, 0), PDFDict);
  leaf.set(name("Resources"), p.ctx.obj({ Font: { F1: p.font }, Properties: { H: hidden, V: shown } }));
  leaf.set(name("Contents"), p.ctx.register(p.ctx.stream(
    `BT /F1 12 Tf 10 100 Td (VISIBLE) Tj ET /OC /H BDC 0 0 1 rg 20 20 150 50 re f EMC /OC /V BDC 0 1 0 rg 20 150 50 30 re f EMC`)));
  const d = baseOff ? { BaseState: "OFF", ON: [shown], Order: [hidden, shown] } : { OFF: [hidden, unused], Order: [hidden, shown] };
  p.doc.catalog.set(name("OCProperties"), p.ctx.obj({ OCGs: [hidden, shown, unused], D: d }));
}, tag);

/** 결과의 /OCProperties: /OCGs 의 이름들과 /D */
function layers(doc: PDFDocument): { names: string[]; refs: PDFRef[]; d: PDFDict } {
  const props = doc.context.lookup(doc.catalog.get(name("OCProperties")), PDFDict);
  const refs = doc.context.lookup(props.get(name("OCGs")), PDFArray).asArray() as PDFRef[];
  const names = refs.map((r) => (doc.context.lookup(r, PDFDict).get(name("Name")) as unknown as { decodeText(): string }).decodeText());
  return { names, refs, d: doc.context.lookup(props.get(name("D")), PDFDict) };
}

const refsIn = (doc: PDFDocument, d: PDFDict, key: string): PDFRef[] =>
  (doc.context.lookup(d.get(name(key))) as PDFArray | undefined)?.asArray() as PDFRef[] ?? [];

for (const baseOff of [false, true]) {
  test(`층: 꺼진 층을 쓰는 쪽을 끼워 넣으면 결과에서도 꺼져 있고 그림이 원본 쪽과 같다(원본 BaseState ${baseOff ? "OFF" : "ON"})`, async () => {
    const src = await layered(baseOff);
    const { result } = await insertAll(BASE, src, ["a:0", "b:0"]);
    assert.equal(renderPage(result.bytes, 2).equals(renderPage(src, 1)), true);
    const doc = await load(result.bytes);
    const l = layers(doc);
    assert.deepEqual(l.names.sort(), ["hidden", "shown"]); // 쓰지 않는 층은 가져오지 않는다
    const byName = (n: string): PDFRef => l.refs.find((r) => (doc.context.lookup(r, PDFDict).get(name("Name")) as unknown as { decodeText(): string }).decodeText() === n) as PDFRef;
    assert.deepEqual(refsIn(doc, l.d, "OFF"), [byName("hidden")]);
    assert.equal(l.d.get(name("Order")), undefined);
    assert.equal(await appearsAnywhere(result.bytes, "ModifyPdfLayer"), false);
  });
}

test("층: 바탕이 /BaseState /OFF 면 끼워 넣은 켜진 층은 /ON 에 넣는다, /OCGs 에 같은 ref 가 겹치지 않는다", async () => {
  const base = await layered(true, "BASE");
  const src = await layered(false);
  const { result } = await insertAll(base, src, ["a:0", "b:0", "a:1"]);
  assert.equal(renderPage(result.bytes, 2).equals(renderPage(src, 1)), true);
  assert.equal(renderPage(result.bytes, 1).equals(renderPage(base, 1)), true);
  const doc = await load(result.bytes);
  const l = layers(doc);
  assert.equal(new Set(l.refs.map(String)).size, l.refs.length);
  assert.equal(l.refs.length, 5); // 바탕 셋 + 끼워 넣은 쪽이 쓰는 둘
  assert.deepEqual(refsIn(doc, l.d, "OFF"), []);
  assert.equal(refsIn(doc, l.d, "ON").length, 2); // 바탕 shown + 끼워 넣은 shown
});

test("층: 같은 파일을 원본 둘로 두 번 끼워 넣어도 두 쪽 모두 원본과 같고 /OCGs 에 같은 ref 가 겹치지 않는다", async () => {
  const src = await layered(false);
  const { sources, state } = await session([["a", BASE], ["b", src], ["c", src]]);
  let s = insertSource(state, { id: "b", name: "b.pdf", byteLength: src.length, pageCount: 2 }, 1);
  s = insertSource(s, { id: "c", name: "c.pdf", byteLength: src.length, pageCount: 2 }, s.order.length);
  const result = await buildDocument(sources, s, { now: NOW });
  const out = await load(result.bytes);
  const pages = out.getPageCount();
  for (const page of [2, pages - 1]) assert.equal(renderPage(result.bytes, page).equals(renderPage(src, 1)), true, `쪽 ${page}`);
  const l = layers(out);
  assert.equal(new Set(l.refs.map(String)).size, l.refs.length);
  assert.equal(l.refs.length, 4);
  assert.equal(refsIn(out, l.d, "OFF").length, 2);
});
