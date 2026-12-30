// 과제 6 검토(C1·I1~I4·Minor 1·2)의 재현 입력: 지운 쪽의 내용은 결과 어디에도 없고(나), 남긴 쪽은 원본 그대로이며(가),
// 정상 문서는 거짓으로 실패하지 않고(다), 화면(정규화본을 PDF.js 가 그린 것)과 저장 결과가 같다(라).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { normalizeDocument } from "./rewrite.ts";
import { pageText, renderPage, session } from "./test-support/build-check.ts";
import { withOrder } from "./test-support/build-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { pdfjsPages } from "./test-support/pdfjs-view.ts";
import {
  FORM_KEEP_TEXT, FORM_SECRET_IMAGE, FORM_SECRET_TEXT, TEMPLATE_TEXT, TREE_TEXTS, TYPE3_SECRET_IMAGE,
  ODD_TEXTS, drFontDoc, formSharedDoc, oddTreeDoc, oddValuesDoc, splitResourcesDoc, templateDoc, type3Doc,
} from "./test-support/prune-gaps.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

for (const variant of ["resdict", "xobjsub", "nested"] as const) {
  test(`C1 양식끼리 나눠 쓰는 자원(${variant}): 지운 쪽의 양식만 그리던 그림·글자가 결과에 없고, 남긴 쪽은 화소까지 그대로`, async () => {
    const bytes = await formSharedDoc(variant);
    assert.ok(await appearsAnywhere(bytes, FORM_SECRET_IMAGE), "전제: 원본에 있다");
    const { sources, state } = await session([["a", bytes]]);
    const out = (await buildDocument(sources, withOrder(state, ["a:0"]), { now: NOW })).bytes;
    assert.equal(await appearsAnywhere(out, FORM_SECRET_IMAGE), false, "지운 쪽 전용 그림");
    assert.equal(await appearsAnywhere(out, FORM_SECRET_TEXT), false, "지운 쪽 전용 글자");
    assert.match(pageText(out, 1), new RegExp(FORM_KEEP_TEXT));
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1), "남긴 쪽 화소");
  });
}

for (const share of [true, false]) {
  test(`Type3 글리프(${share ? "쪽 자원 공유" : "글꼴만 공유"}): 지운 쪽만 쓰던 글리프의 그림이 없고, 남긴 글리프는 화소까지 그대로`, async () => {
    const bytes = await type3Doc(share);
    assert.ok(await appearsAnywhere(bytes, TYPE3_SECRET_IMAGE), "전제: 원본에 있다");
    const { sources, state } = await session([["a", bytes]]);
    const out = (await buildDocument(sources, withOrder(state, ["a:0"]), { now: NOW })).bytes;
    assert.equal(await appearsAnywhere(out, TYPE3_SECRET_IMAGE), false);
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
    // 거꾸로 b 를 쓰는 쪽을 남기면 그림은 남는다(쓰는 것은 지우지 않는다)
    const kept = (await buildDocument(sources, withOrder(state, ["a:1"]), { now: NOW })).bytes;
    assert.ok(await appearsAnywhere(kept, TYPE3_SECRET_IMAGE));
    assert.deepEqual(renderPage(kept, 1), renderPage(bytes, 2));
  });
}

test("I4 양식 /DR 의 글꼴 사전이 쪽 /Font 하위 사전과 같은 객체: 쪽 삭제가 거짓으로 실패하지 않는다", async () => {
  const bytes = await drFontDoc();
  const { sources, state } = await session([["a", bytes]]);
  for (const order of [["a:0", "a:1"], ["a:1", "a:0", "a:2"], ["a:2"]]) {
    const out = (await buildDocument(sources, withOrder(state, order), { now: NOW })).bytes;
    assert.equal((await pdfjsPages(out)).length, order.length, order.join(","));
  }
});

for (const variant of ["leafFont-rootXObj", "midFont-rootXObj"] as const) {
  test(`I1 층마다 다른 범주의 /Resources(${variant}): 화면(정규화본 PDF.js) 연산 = 편집 저장 결과의 연산`, async () => {
    const bytes = await splitResourcesDoc(variant);
    const { sources, state } = await session([["a", bytes]]);
    const screen = await pdfjsPages(await normalizeDocument(sources.get("a")!, { now: NOW }));
    const saved = await pdfjsPages((await buildDocument(sources, withOrder(state, ["a:1", "a:0"]), { now: NOW })).bytes);
    assert.deepEqual(saved.map((p) => p.ops), screen.map((p) => p.ops));
    assert.deepEqual(saved.map((p) => p.text), screen.map((p) => p.text));
    // 규격대로 가장 가까운 조상 하나만 상속한다(PDF.js 식 합치기를 흉내 내지 않는다) — 그림은 화면에도 저장에도 없다
    assert.ok(screen.every((p) => !p.ops.some((o) => o.startsWith("paintImage"))), JSON.stringify(screen.map((p) => p.ops)));
  });
}

test("I2 /Kids 에 쪽 아닌 객체: 화면(정규화본)의 쪽 = 엔진의 쪽 차례, 화면의 둘째 쪽을 지우면 저장도 그 쪽이 빠진다", async () => {
  const bytes = await oddTreeDoc("nonpage-kid");
  const { sources, state } = await session([["a", bytes]]);
  assert.equal(state.order.length, 3);
  const screen = await pdfjsPages(await normalizeDocument(sources.get("a")!));
  assert.deepEqual(screen.map((p) => p.text), [...TREE_TEXTS]);
  const saved = await pdfjsPages((await buildDocument(sources, withOrder(state, ["a:0", "a:2"]), { now: NOW })).bytes);
  assert.deepEqual(saved.map((p) => p.text), [screen[0]!.text, screen[2]!.text]);
});

test("I3 같은 쪽 객체가 트리에 두 번: 자리마다 따로 돌고, 정규화본에서도 서로 다른 객체", async () => {
  const bytes = await oddTreeDoc("dup");
  const { sources, state } = await session([["a", bytes]]);
  const sizes = async (id: string) =>
    (await pdfjsPages((await buildDocument(sources, rotatePages(state, [id], 90), { now: NOW })).bytes)).map((p) => `${p.width}x${p.height}`);
  assert.deepEqual(await sizes("a:0"), ["300x200", "200x300", "200x300"]);
  assert.deepEqual(await sizes("a:2"), ["200x300", "200x300", "300x200"]);
  const normalized = await PDFDocument.load(await normalizeDocument(sources.get("a")!), { updateMetadata: false });
  const kids = normalized.context.lookup(normalized.catalog.get(PDFName.of("Pages")), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
  const refs = kids.asArray().map((r) => (r as PDFRef).tag);
  assert.equal(new Set(refs).size, 3, refs.join(" "));
  // 지운 자리가 다른 자리의 같은 쪽을 빈 껍데기로 만들지 않는다
  const saved = await pdfjsPages((await buildDocument(sources, withOrder(state, ["a:1", "a:2"]), { now: NOW })).bytes);
  assert.deepEqual(saved.map((p) => p.text), ["PG-ONE", "PG-ZERO"]);
});

test("쪽 템플릿(/Names /Templates 가 가리키는 쪽 트리 밖의 쪽)은 빈 껍데기가 되지 않는다 — 저장·정규화본 모두", async () => {
  const bytes = await templateDoc();
  const { sources, state } = await session([["a", bytes]]);
  const saved = (await buildDocument(sources, withOrder(state, ["a:0"]), { now: NOW })).bytes;
  for (const out of [saved, await normalizeDocument(sources.get("a")!)]) {
    assert.ok(await appearsAnywhere(out, TEMPLATE_TEXT));
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict).lookup(PDFName.of("Templates"), PDFDict).lookup(PDFName.of("Names"), PDFArray);
    assert.ok(names.lookup(1, PDFDict).get(PDFName.of("Contents")) !== undefined, "템플릿 쪽의 내용이 남는다");
  }
  assert.equal(await appearsAnywhere(saved, "PG-ONE"), false, "지운 쪽은 여전히 버린다");
});

test("사전 자리에 다른 형(/SMask /None·이름인 /Resources·배열인 /CharProcs·이름인 /AP 등)이 와도 거짓으로 실패하지 않는다", async () => {
  const bytes = await oddValuesDoc();
  for (const keep of [["a:0"], ["a:1"]]) {
    const { sources, state } = await session([["a", bytes]]);
    const out = await buildDocument(sources, withOrder(state, keep), { now: NOW });
    assert.match(pageText(out.bytes, 1), new RegExp(ODD_TEXTS[Number(keep[0]!.slice(2))]!), keep[0]);
  }
});
