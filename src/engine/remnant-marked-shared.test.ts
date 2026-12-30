// 표시된 내용 대체 글(5단계 B3 과제 8 고침 1 — 검토 I1·M3, 과제 10 고침 1): 쪽 BDC 와 폼 안 BDC 가 같은 /Properties 사전을 쓰면 쪽 쓰임은 곳으로 세고,
// 폼 안 쓰임은 altKept 로 세지 않는다(순서와 무관 — 지우기가 원본 사전에서 열쇠를 지워 폼 안 쓰임도 함께 빈다, D17 개정). 쪽 쓰임이 없는
// /Properties 항목은 altKept, DP 인라인 사전은 BDC 와 같이 곳으로 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { scanMarked } from "./remnant-marked.ts";
import { plantDoc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const te = (s: string) => new TextEncoder().encode(s);

/** 쪽 /Properties P0 과 폼(자기 자원 /Properties Q)이 같은 사전을 쓰는 문서. content 는 쪽에 더할 내용 */
async function sharedDoc(content: string): Promise<PDFDocument> {
  const doc = await plantDoc({});
  const c = doc.context;
  const leaf = doc.getPage(0).node;
  const res = c.lookup(leaf.get(PDFName.of("Resources")), PDFDict);
  const props = c.register(c.obj({ ActualText: PDFString.of("KIM-7731") }));
  res.set(PDFName.of("Properties"), c.obj({ P0: props }));
  const form = c.register(c.stream(te("/Span /Q BDC EMC"), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1], Resources: { Properties: { Q: props } } }));
  res.set(PDFName.of("XObject"), c.obj({ Fm0: form }));
  c.lookup(leaf.get(PDFName.of("Contents")), PDFArray).push(c.register(c.stream(te(content))));
  return doc;
}

test("쪽이 먼저 쓰고 폼이 같은 속성 사전을 쓰면: 쪽 곳 1, altKept 0(원본에서 지워 함께 빈다)", async () => {
  const doc = await sharedDoc("/Span /P0 BDC EMC /Fm0 Do");
  const r = scanMarked(doc, doc.getPage(0).node, index);
  assert.deepEqual({ hits: r.scan.hits, places: r.scan.places.length, altKept: r.altKept }, { hits: 1, places: 1, altKept: 0 });
});

test("폼이 먼저 쓰고 쪽이 같은 속성 사전을 쓰면: 쪽 곳 1, altKept 0(순서와 무관)", async () => {
  const doc = await sharedDoc("/Fm0 Do /Span /P0 BDC EMC");
  const r = scanMarked(doc, doc.getPage(0).node, index);
  assert.deepEqual({ hits: r.scan.hits, places: r.scan.places.length, altKept: r.altKept }, { hits: 1, places: 1, altKept: 0 });
});

test("쓰지 않는 쪽 /Properties 항목의 대체 글은 altKept 로 센다(곳 없음)", async () => {
  const doc = await plantDoc({});
  const c = doc.context;
  const res = c.lookup(doc.getPage(0).node.get(PDFName.of("Resources")), PDFDict);
  res.set(PDFName.of("Properties"), c.obj({ P9: c.obj({ ActualText: PDFString.of("KIM-7731") }) }));
  const r = scanMarked(doc, doc.getPage(0).node, index);
  assert.deepEqual({ hits: r.scan.hits, altKept: r.altKept }, { hits: 0, altKept: 1 });
});

test("DP 인라인 사전의 대체 글도 BDC 와 같이 곳으로 센다", async () => {
  const doc = await plantDoc({});
  const c = doc.context;
  const leaf = doc.getPage(0).node;
  c.lookup(leaf.get(PDFName.of("Contents")), PDFArray).push(c.register(c.stream(te("/Tag << /ActualText (KIM-7731) >> DP"))));
  const r = scanMarked(doc, leaf, index);
  assert.equal(r.scan.hits, 1);
  assert.equal(r.scan.places[0]?.owner, leaf);
});
