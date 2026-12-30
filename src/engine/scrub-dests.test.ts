// 5단계 B3 과제 12: 목적지 이름 바꾸기(계획 D19) — 걸린 이름을 dest-1·dest-2… 로 바꾸고, /Names /Dests 는 바이트순으로 정렬한 평평한 잎 하나로,
// 카탈로그 /Dests 는 열쇠를 바꾼 새 사전으로 다시 짓는다. 확인 창 셈(scrubsIf.found.bySource.dest — 낡은 /Limits 곳 포함) = 저장이 바꾼 셈(D15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { decodeRawText } from "./pdf-text-string.ts";
import { nameKey } from "./build-dest-names.ts";
import { newDestNames } from "./scrub-dests.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { PLANT } from "./test-support/scrub-docs.ts";
import { destDoc } from "./test-support/scrub-docs-dests.ts";
import { foundCountsOf, N, savedFound } from "./test-support/scrub-docs-found.ts";

/** 저장한 문서의 /Names /Dests 뿌리(잎)와 카탈로그 /Dests 의 날 열쇠 */
function namesOf(doc: PDFDocument): { leaf: PDFDict; tree: string[]; catalog: string[] } {
  const c = doc.context;
  const leaf = c.lookup((c.lookup(doc.catalog.get(N("Names"))) as PDFDict).get(N("Dests"))) as PDFDict;
  const pairs = (c.lookup(leaf.get(N("Names"))) as PDFArray | undefined)?.asArray() ?? [];
  const tree = pairs.filter((_, i) => i % 2 === 0).map((k) => nameKey(c.lookup(k) as PDFObject) ?? "?");
  const catalog = ((c.lookup(doc.catalog.get(N("Dests"))) as PDFDict | undefined)?.keys() ?? []).map((k) => k.decodeText());
  return { leaf, tree, catalog };
}

test("새 이름: dest-1 부터, 날 열쇠로도 푼 글로도 겹치는 것은 건너뛴다", () => {
  assert.deepEqual(newDestNames(new Set(), new Set(), 2), ["dest-1", "dest-2"]);
  assert.deepEqual(newDestNames(new Set(["dest-1"]), new Set(["dest-1", "dest-3"]), 2), ["dest-2", "dest-4"]);
  assert.deepEqual(newDestNames(new Set(["\xFE\xFF\x00d"]), new Set(["dest-1"]), 1), ["dest-2"]);
  assert.deepEqual(newDestNames(new Set(), new Set(), 0), []);
});

test("① 트리의 걸린 이름: 트리·카탈로그에 심은 말이 없고 저장 바이트 어디에도 없다", async () => {
  const out = await savedFound(await destDoc());
  const names = namesOf(await reopen(out.bytes));
  assert.deepEqual(names.tree, ["aaa", "dest-1"]);
  assert.deepEqual(names.catalog, ["other"]);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});

test("① 카탈로그 /Dests 의 걸린 이름 + 트리의 낡은 /Limits: 이름 꼴로 바꾸고 /Limits 는 다시 짓기로 사라진다", async () => {
  const out = await savedFound(await destDoc({ inTree: false }));
  const names = namesOf(await reopen(out.bytes));
  assert.deepEqual([names.tree, names.catalog.sort()], [["aaa"], ["dest-1", "other"]]);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});

test("⑤⑥ UTF-16 으로 dest-1 을 쓴 열쇠가 있으면 새 이름은 dest-2, 잎은 하나·/Limits·/Kids 없음·바이트 사전순", async () => {
  const out = await savedFound(await destDoc({ utf16Key: "dest-1" }));
  const { leaf, tree } = namesOf(await reopen(out.bytes));
  assert.deepEqual(tree.map(decodeRawText).sort(), ["aaa", "dest-1", "dest-2"]);
  assert.ok(tree.includes("dest-2") && !tree.includes("dest-1"), "새 이름은 날 바이트 dest-2(ASCII)");
  assert.deepEqual(tree, [...tree].sort(), "바이트 사전순이 아니다");
  assert.deepEqual([leaf.has(N("Limits")), leaf.has(N("Kids"))], [false, false]);
  const key = (leaf.lookup(N("Names"), PDFArray).get(tree.indexOf("dest-2") * 2));
  assert.ok(key instanceof PDFString || key instanceof PDFHexString, "트리 열쇠는 문자열 꼴");
});

test("셈: 확인 창 bySource.dest = 저장이 바꾼 셈, destsRenamed 도 같다(낡은 /Limits 곳은 dest 셈에만)", async () => {
  const tree = await foundCountsOf(await destDoc());
  assert.deepEqual([tree.want.bySource.dest, tree.want.destsRenamed], [1, 1]);
  assert.deepEqual([tree.done.bySource.dest, tree.done.destsRenamed], [1, 1]);
  const cat = await foundCountsOf(await destDoc({ inTree: false }));
  assert.deepEqual([cat.want.bySource.dest, cat.want.destsRenamed], [2, 1]);
  assert.deepEqual([cat.done.bySource.dest, cat.done.destsRenamed, cat.limited], [2, 1, 0]);
});
