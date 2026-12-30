// 5단계 B3 과제 11 고침 3(M-a): 책갈피 깊이 경계. 지우기가 없는 정리(pruneOutline(ctx))는 예전 그대로 — 깊이 64 의 잎이 있어도 /Outlines 를 통째로 뺀다.
// 지우기 길(drop 술어)과 outlineReach 는 훑기(outlineEntries)와 같은 경계 — 깊이 64 잎은 한도 안, 65 는 한도.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFString } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { outlineEntries } from "./build-outline-walk.ts";
import { outlineReach, pruneOutline } from "./build-outline.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { scanFor } from "./test-support/scrub-docs.ts";
import { N } from "./test-support/scrub-docs-found.ts";

/** 깊이 depth 까지 한 줄로 내려가는 책갈피(1단 항목 제목 "top", 나머지 "d-k") */
async function chainDoc(depth: number) {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const root = c.register(c.obj({ Type: "Outlines" }));
  let parent: PDFRef = root;
  for (let k = 1; k <= depth; k++) {
    const item = c.register(c.obj({ Title: PDFString.of(k === 1 ? "top" : `d-${k}`), Parent: parent }));
    c.lookup(parent, PDFDict).set(N("First"), item);
    c.lookup(parent, PDFDict).set(N("Last"), item);
    parent = item;
  }
  doc.catalog.set(N("Outlines"), root);
  return scanFor(await doc.save({ useObjectStreams: false }));
}

const isTop = (d: PDFDict): boolean => (d.get(N("Title")) as PDFString | undefined)?.decodeText() === "top";

for (const [depth, plain, scrub] of [[63, "남음", 1], [64, "통째로 뺌", 1], [65, "통째로 뺌", "limited"]] as const) {
  test(`깊이 ${depth}: 지우기 없는 정리는 ${plain}, 지우기 길은 ${scrub}, outlineReach·훑기 한도가 지우기 길과 같다`, async () => {
    const a = await chainDoc(depth);
    const before = pruneOutline(a.ctx);
    assert.equal(a.pdf.catalog.has(N("Outlines")), plain === "남음", `지우기 없는 정리(돌려준 값 ${before})`);
    const b = await chainDoc(depth);
    let walkLimited = false;
    outlineEntries(b.pdf.context, b.pdf.catalog, () => (walkLimited = true));
    assert.equal(outlineReach(b.pdf.context, b.pdf.catalog) === null, scrub === "limited");
    assert.equal(walkLimited, scrub === "limited", "훑기 경계가 지우기 길과 다르다");
    assert.equal(pruneOutline(b.ctx, isTop), scrub);
  });
}
