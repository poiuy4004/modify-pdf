// 과제 6 재검토(6-I1·6-I2·Minor /DR)의 재현 입력: 지운 쪽의 내용은 결과 어디에도 없고(나), 남긴 쪽은 원본 그대로이며(가),
// 정상 문서는 거짓으로 실패하지 않는다(다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { buildDocument } from "./build.ts";
import { isEngineError } from "./errors.ts";
import { renderPage, session } from "./test-support/build-check.ts";
import { withOrder } from "./test-support/build-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import {
  R2_PUBLIC, R2_PUBLIC_2, R2_SECRET, TYPE3_SHOWS, formDefaultsDoc, keptAppearanceDoc, separateListsDoc, type3ShowsDoc,
} from "./test-support/prune-gaps-r2.ts";
import type { Type3Show } from "./test-support/prune-gaps-r2.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

/** 쪽 keep 만 남겨 저장한다 */
async function keepOnly(bytes: Uint8Array, keep: readonly string[]): Promise<Uint8Array> {
  const { sources, state } = await session([["a", bytes]]);
  return (await buildDocument(sources, withOrder(state, keep), { now: NOW })).bytes;
}

for (const show of Object.keys(TYPE3_SHOWS) as Type3Show[]) {
  test(`6-I1 Type3 글자 코드(${show}): 남긴 쪽의 글리프 a·c 가 그리는 그림이 남고 화소가 같으며, 지운 쪽의 글리프 b 그림은 없다`, async () => {
    const bytes = await type3ShowsDoc(show);
    const out = await keepOnly(bytes, ["a:0"]);
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1), "남긴 쪽 화소");
    assert.ok(await appearsAnywhere(out, R2_PUBLIC), "글리프 a 의 그림");
    assert.ok(await appearsAnywhere(out, R2_PUBLIC_2), "글리프 c 의 그림(문자열의 둘째 글자)");
    assert.equal(await appearsAnywhere(out, R2_SECRET), false, "지운 쪽 글리프 b 의 그림");
  });
}

test("6-I1 남긴 쪽 주석 모양만 쓰는 이름(지운 쪽과 하위 사전 공유)은 남고 화소가 같다", async () => {
  const bytes = await keptAppearanceDoc();
  const out = await keepOnly(bytes, ["a:0"]);
  assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1), "남긴 쪽 화소(주석 모양 포함)");
  assert.ok(await appearsAnywhere(out, R2_PUBLIC_2), "주석 모양의 그림");
  assert.equal(await appearsAnywhere(out, R2_SECRET), false, "지운 쪽 그림");
});

for (const shape of ["inline", "indirect"] as const) {
  test(`6-I2 쪽마다 따로인 자원 사전이 같은 그림 목록을 들고 있음(${shape}): 지운 쪽 전용 그림이 없고 남긴 쪽은 그대로`, async () => {
    const bytes = await separateListsDoc(shape);
    assert.ok(await appearsAnywhere(bytes, R2_SECRET), "전제: 원본에 있다");
    const out = await keepOnly(bytes, ["a:0", "a:2"]);
    assert.equal(await appearsAnywhere(out, R2_SECRET), false, "지운 쪽 전용 그림");
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
    assert.deepEqual(renderPage(out, 2), renderPage(bytes, 3));
    // 거꾸로 그 그림을 그리는 쪽을 남기면 남는다
    assert.ok(await appearsAnywhere(await keepOnly(bytes, ["a:1"]), R2_SECRET));
  });
}

test("6-I2 남긴 쪽이 읽지 않는 길(그리지 않는 양식의 /Resources)로 지운 쪽 전용 그림이 닿으면 저장 실패(조용히 남기지 않는다)", async () => {
  const bytes = await separateListsDoc("unread");
  const { sources, state } = await session([["a", bytes]]);
  await assert.rejects(buildDocument(sources, withOrder(state, ["a:0", "a:2"]), { now: NOW }), (e: unknown) => isEngineError(e) && e.code === "unsafe-remnant");
});

for (const kind of ["dr=res", "dr-xobj"] as const) {
  test(`Minor /DR(${kind}): 지운 쪽 전용 그림이 /DR 로 남지 않고, /DR 의 글꼴 이름은 남는다`, async () => {
    const bytes = await formDefaultsDoc(kind);
    const out = await keepOnly(bytes, ["a:0"]);
    assert.equal(await appearsAnywhere(out, R2_SECRET), false, "지운 쪽 전용 그림");
    assert.deepEqual(renderPage(out, 1), renderPage(bytes, 1));
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    const dr = doc.catalog.lookup(PDFName.of("AcroForm"), PDFDict).lookup(PDFName.of("DR"), PDFDict);
    assert.ok(dr.lookup(PDFName.of("Font"), PDFDict).has(PDFName.of("Helv")), "/DR /Font /Helv");
  });
}
