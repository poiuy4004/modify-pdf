// 엔진 재검토 r4 Minor 4·5·12: 이름 있는 목적지 풀기를 PDF.js(설치본 Catalog.getDestination·#readDests)와 같게 —
// 이름 트리(/Names /Dests)를 카탈로그 /Dests 보다 먼저, 이름은 디코드한 글로 비교(UTF-16BE BOM·PDFDocEncoding·이스케이프가 달라도
// 같은 글이면 같은 이름). 찾기 규칙은 한 곳(바탕 풀기 destTarget 과 끼워 넣기 다시 적기가 같은 것을 쓴다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { destTarget, makeBuildCtx } from "./build-context.ts";
import type { PageRebuild } from "./build-pages.ts";
import { insertAll, keepPages, load, linkTarget, annotsOf } from "./test-support/build7.ts";
import { pagesDoc, pg, link } from "./test-support/fix7-docs.ts";
import { readFixture } from "./test-support/fixtures.ts";

/** 3쪽: /Dests 와 이름 트리를 dests·tree 로(값은 쪽 번호), 쪽0 에 링크 /Dest linkDest */
const namedDoc = (dests: Record<string, number>, tree: [PDFObject, number][], linkDest?: PDFObject): Promise<Uint8Array> => pagesDoc(3, (p) => {
  const fit = (i: number): PDFObject => p.ctx.obj([pg(p, i), "Fit"]);
  if (Object.keys(dests).length > 0) p.doc.catalog.set(PDFName.of("Dests"), p.ctx.obj(Object.fromEntries(Object.entries(dests).map(([k, i]) => [k, fit(i)]))));
  if (tree.length > 0) p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ Dests: { Names: tree.flatMap(([k, i]) => [k, fit(i)]) } }));
  if (linkDest !== undefined) link(p, pg(p, 0), { Dest: linkDest });
});

async function target(bytes: Uint8Array, dest: PDFObject): Promise<number> {
  const pdf = await load(bytes);
  const pages = pdf.getPages().map((x) => x.ref);
  const ctx = makeBuildCtx(pdf, { kept: pages, removedBase: [], inserted: [] } as unknown as PageRebuild);
  const t = destTarget(ctx, dest);
  return t.kind === "page" ? pages.indexOf(t.ref) : -1;
}

const hex = (s: string): PDFHexString => PDFHexString.of(s);

test("이름 찾기 차례: 같은 이름이 /Dests(쪽0)와 이름 트리(쪽1)에 다 있으면 이름 트리(PDF.js 와 같게)", async () => {
  const bytes = await namedDoc({ a: 0 }, [[PDFString.of("a"), 1]]);
  assert.equal(await target(bytes, PDFName.of("a")), 1);
  assert.equal(await target(bytes, PDFString.of("a")), 1);
});

test("이름 비교는 디코드한 글: UTF-16BE ↔ 바이트 글·이름, PDFDocEncoding 의 é ↔ UTF-16 é", async () => {
  assert.equal(await target(await namedDoc({}, [[PDFString.of("a"), 2]]), hex("FEFF0061")), 2);
  assert.equal(await target(await namedDoc({}, [[hex("FEFF0061"), 2]]), PDFString.of("a")), 2);
  assert.equal(await target(await namedDoc({}, [[hex("FEFF0061"), 2]]), PDFName.of("a")), 2);
  assert.equal(await target(await namedDoc({}, [[hex("E9"), 1]]), hex("FEFF00E9")), 1);
  assert.equal(await target(await namedDoc({ a: 1 }, []), hex("FEFF0061")), 1);
  assert.equal(await target(await namedDoc({}, [[PDFString.of("a"), 2]]), PDFString.of("b")), -1);
});

test("끼워 넣은 쪽의 이름 링크: 이름 트리 먼저·디코드한 글로 풀어 원본 뷰어와 같은 쪽으로 다시 적는다", async () => {
  const base = readFixture("en-times.pdf");
  for (const [src, want] of [
    [await namedDoc({ a: 2 }, [[PDFString.of("a"), 1]], PDFName.of("a")), 1],
    [await namedDoc({}, [[PDFString.of("a"), 2]], hex("FEFF0061")), 2],
  ] as const) {
    const { result } = await insertAll(base, src);
    const doc = await load(result.bytes);
    const basePages = doc.getPageCount() - 3;
    const first = linkTarget(doc, annotsOf(doc, basePages).find((a) => a.get(PDFName.of("Subtype")) === PDFName.of("Link")) as PDFDict);
    assert.equal(doc.getPages().map((x) => x.ref).indexOf(first as PDFRef), basePages + want);
    assert.ok(!(doc.context.lookup(first) instanceof PDFArray));
  }
});

// 엔진 재검토 r5 Minor 5(변이 N11): 동작 정리(이름 있는 목적지를 지운 뒤에 돈다)도 지우기 전의 이름 표로 판정한다 — 지운 쪽을 가리키던 이름의
// /GoTo 는 앞서 이름을 푼 링크가 있든 없든 똑같이 뺀다(build-dests.ts 가 지우기 전에 표를 읽어 둔다).
for (const where of ["/Dests", "이름 트리"]) for (const named of [true, false]) {
  test(`지운 쪽 이름을 가리키는 /AA /GoTo(${where}, 앞서 이름 링크 ${named ? "있음" : "없음"})는 빠지고 actions-removed`, async () => {
    const src = await pagesDoc(3, (p) => {
      const fit = p.ctx.obj([pg(p, 1), "Fit"]);
      if (where === "/Dests") p.doc.catalog.set(PDFName.of("Dests"), p.ctx.obj({ d: fit }));
      else p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ Dests: { Names: [PDFString.of("d"), fit] } }));
      if (named) link(p, pg(p, 0), { Dest: PDFString.of("d") });
      link(p, pg(p, 0), { A: { S: "URI", URI: PDFString.of("https://example.com/") }, AA: { E: { S: "GoTo", D: PDFString.of("d") } } });
    });
    const out = await keepPages(src, [0, 2]);
    assert.equal(out.detail.removedActions, 1);
    assert.ok(out.notices.includes("actions-removed"));
    const kept = annotsOf(await load(out.bytes), 0);
    assert.equal(kept.length, 1, "URI 링크는 남는다");
    assert.equal(kept[0]?.get(PDFName.of("AA")), undefined);
  });
}
