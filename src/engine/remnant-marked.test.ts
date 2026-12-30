// 표시된 내용 대체 글 출처 찾기(5단계 B3 과제 8 — 계획 D10 marked·D17): 쪽 내용 BDC 인라인 사전과 /Properties 이름 사전의 /ActualText·/Alt·/E.
// 폼 안 BDC 는 셈(altKept)만 — 지우지 못하므로 곳으로 싣지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { readPageContent } from "./page-content.ts";
import { markedSeen, scanMarked } from "./remnant-marked.ts";
import { plantDoc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const leafOf = (doc: PDFDocument) => doc.getPage(0).node;
const counts = (s: { hits: number; limited: boolean; unreadable: number }) => ({ hits: s.hits, limited: s.limited, unreadable: s.unreadable });

test("쪽 내용 /Span << /ActualText (KIM-7731) >> BDC 는 marked hits 1 — 곳은 쪽 잎, index 는 이은 내용 안 사전 자리", async () => {
  for (const enc of ["pdfdoc", "utf16be"] as const) {
    const doc = await plantDoc({ marked: "KIM-7731" }, enc, { marked: "inline" });
    const r = scanMarked(doc, leafOf(doc), index);
    assert.deepEqual(counts(r.scan), { hits: 1, limited: false, unreadable: 0 }, enc);
    assert.equal(r.altKept, 0);
    const [place] = r.scan.places;
    assert.equal(place?.owner, leafOf(doc));
    assert.equal(place?.key, "ActualText");
    const bytes = readPageContent(doc.context, leafOf(doc))!.bytes;
    assert.equal(String.fromCharCode(bytes[place!.index!]!, bytes[place!.index! + 1]!), "<<");
  }
});

test("/Properties 이름 사전의 대체 글은 marked hits 1 — 곳은 그 속성 사전", async () => {
  const doc = await plantDoc({ marked: "KIM-7731" }, "utf16be", { marked: "named" });
  const r = scanMarked(doc, leafOf(doc), index);
  assert.deepEqual(counts(r.scan), { hits: 1, limited: false, unreadable: 0 });
  assert.equal(r.scan.places[0]?.key, "ActualText");
  assert.equal(r.scan.places[0]?.index, undefined);
  assert.notEqual(r.scan.places[0]?.owner, leafOf(doc));
});

test("폼 안 BDC 의 대체 글은 hits 가 아니라 altKept 1", async () => {
  const doc = await plantDoc({ marked: "KIM-7731" }, "pdfdoc", { marked: "form" });
  const r = scanMarked(doc, leafOf(doc), index);
  assert.deepEqual(counts(r.scan), { hits: 0, limited: false, unreadable: 0 });
  assert.equal(r.altKept, 1);
});

test("같은 seen 으로 두 번 훑으면 폼·속성 사전은 한 번만 센다", async () => {
  const doc = await plantDoc({ marked: "KIM-7731" }, "pdfdoc", { marked: "form" });
  const seen = markedSeen();
  const a = scanMarked(doc, leafOf(doc), index, seen);
  const b = scanMarked(doc, leafOf(doc), index, seen);
  assert.equal(a.altKept + b.altKept, 1);
});

test("깨진 쪽 내용은 던지지 않고 unreadable 1", async () => {
  const doc = await plantDoc({ marked: "KIM-7731" });
  const c = doc.context;
  (c.lookup(leafOf(doc).get(PDFName.of("Contents"))) as PDFArray).push(c.register(c.stream(new Uint8Array([0x78, 0x9c, 0xff]), { Filter: "FlateDecode" })));
  const r = scanMarked(doc, leafOf(doc), index);
  assert.equal(r.scan.unreadable, 1);
});

test("심은 것이 없으면 0", async () => {
  const doc = await plantDoc({});
  const r = scanMarked(doc, leafOf(doc), index);
  assert.deepEqual({ ...counts(r.scan), altKept: r.altKept }, { hits: 0, limited: false, unreadable: 0, altKept: 0 });
});

test("Type 3 글리프 절차·주석 모양 안 BDC 의 대체 글은 altKept 로 센다(고침 1 M5)", async () => {
  for (const where of ["type3", "ap"] as const) {
    const doc = await plantDoc({});
    const c = doc.context;
    const leaf = leafOf(doc);
    const proc = c.register(c.stream(new TextEncoder().encode("/Span << /ActualText (KIM-7731) >> BDC EMC")));
    if (where === "type3") {
      const res = c.lookup(leaf.get(PDFName.of("Resources")), PDFDict);
      const font = c.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], CharProcs: { a: proc }, Encoding: { Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1] });
      c.lookup(res.get(PDFName.of("Font")), PDFDict).set(PDFName.of("T3"), font);
    } else leaf.set(PDFName.of("Annots"), c.obj([c.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 1, 1], AP: { N: proc } })]));
    const r = scanMarked(doc, leaf, index);
    assert.deepEqual({ hits: r.scan.hits, altKept: r.altKept }, { hits: 0, altKept: 1 }, where);
  }
});
