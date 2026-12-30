// 과제 6 재검토 r3(6g-I1·6g-I3·Minor 1·2)의 재현 입력: 남긴 쪽은 원본 그대로(가), 지운 쪽의 내용은 결과 어디에도 없고(나),
// 정상 문서는 거짓으로 실패하지 않는다(다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { buildDocument } from "./build.ts";
import { isEngineError } from "./errors.ts";
import { renderPage, session } from "./test-support/build-check.ts";
import { withOrder } from "./test-support/build-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { pdfjsDeepOps } from "./test-support/pdfjs-view.ts";
import { CHAIN_SHAPES, R3_PUBLIC, R3_SECRET, appearanceDirectDoc, chainDoc, extraOperandDoc, formCycleDoc, unreadNestDoc } from "./test-support/prune-gaps-r3.ts";
import type { ChainShape } from "./test-support/prune-gaps-r3.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

async function keepFirst(bytes: Uint8Array): Promise<Uint8Array> {
  const { sources, state } = await session([["a", bytes]]);
  return (await buildDocument(sources, withOrder(state, ["a:0"]), { now: NOW })).bytes;
}

/** 결과 첫 쪽의 자원 범주 하위 사전에 든 이름들 */
async function keptNames(bytes: Uint8Array, cat: string): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const resources = doc.getPage(0).node.Resources();
  const sub = resources?.lookupMaybe(PDFName.of(cat), PDFDict);
  return (sub?.keys() ?? []).map((k) => k.decodeText()).sort();
}

for (const shape of Object.keys(CHAIN_SHAPES) as ChainShape[]) {
  test(`6g-I1 자기 자원에 없는 이름을 부른 쪽 자원으로 되짚는 꼴(${shape}): 남긴 쪽 이름 ImP 가 남고 두 뷰어에서 그대로, 지운 쪽 그림은 없다`, async () => {
    const bytes = chainDoc(shape);
    const out = await keepFirst(bytes);
    assert.ok((await keptNames(out, "XObject")).includes("ImP"), "쪽 자원의 ImP(뷰어가 되짚어 그리는 이름)");
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1), "poppler 화소");
    assert.deepEqual(await pdfjsDeepOps(out, 1), await pdfjsDeepOps(bytes, 1), "PDF.js 연산(무늬 안까지)");
    assert.ok(await appearsAnywhere(out, R3_PUBLIC), "남긴 쪽 그림");
    assert.equal(await appearsAnywhere(out, R3_SECRET), false, "지운 쪽 그림");
  });
}

test("6g-I1 PDF.js 는 무늬 안에서 쪽 자원의 그림을 그린다(전제 — 위 시험이 그 그림을 지키는지 보는 근거)", async () => {
  assert.ok((await pdfjsDeepOps(chainDoc("scn-partial"), 1)).includes("paintImageXObject"));
});

test("Minor 2 `/F1 /F2 40 Tf`(피연산자가 남음): 뷰어처럼 마지막 둘(/F2)을 쓰는 것으로 보아 남긴 쪽이 그대로다", async () => {
  const bytes = extraOperandDoc();
  const out = await keepFirst(bytes);
  assert.ok((await keptNames(out, "Font")).includes("F2"));
  assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
});

test("6g-I3 남긴 쪽 내용을 엔진이 읽지 못하면(배열 70단) 그 쪽 자원의 이름을 빼지 않는다 — 저장 실패이거나 이름이 그대로", async () => {
  const bytes = unreadNestDoc();
  let out: Uint8Array;
  try {
    out = await keepFirst(bytes);
  } catch (e) {
    assert.ok(isEngineError(e) && (e.code === "unsafe-remnant" || e.code === "unsafe-unreadable"), String(e));
    return;
  }
  assert.ok((await keptNames(out, "XObject")).includes("ImP"), "읽지 못한 내용이 쓰는 ImP");
  assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
});

test("Minor 1 남긴 쪽 주석 /AP 가 바로 가리키는 양식을 지운 쪽이 이름으로 나열해도 저장되고, 남긴 쪽은 그대로·지운 쪽 그림은 없다", async () => {
  const bytes = appearanceDirectDoc();
  const out = await keepFirst(bytes);
  assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
  assert.ok(await appearsAnywhere(out, R3_PUBLIC), "주석 모양의 그림");
  assert.equal(await appearsAnywhere(out, R3_SECRET), false, "지운 쪽 그림");
});

test("6g-I1 양식 둘이 서로를 그리는 순환에서도 이름 찾기 사슬이 끝나 저장되고(깊이 상한에 걸리지 않음), 남긴 쪽은 그대로·지운 쪽 그림은 없다", async () => {
  const bytes = formCycleDoc();
  const out = await keepFirst(bytes);
  assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
  assert.equal(await appearsAnywhere(out, R3_SECRET), false, "지운 쪽 그림");
});
