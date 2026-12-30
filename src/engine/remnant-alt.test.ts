// 구조 대체 글 출처 찾기(5단계 B3 과제 8 — 계획 D10 alt): 구조 요소의 /Alt·/ActualText·/E. /K 와 /ParentTree 로 닿는 요소, 순환·깊이 한도.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { scanStructAlt } from "./remnant-alt.ts";
import { hexText, plantDoc } from "./test-support/remnant-plant.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const LINE = "그림 KIM-7731 설명";

const rootOf = (doc: PDFDocument): PDFDict => doc.context.lookup(doc.catalog.get(PDFName.of("StructTreeRoot")), PDFDict);

test("구조 요소의 /Alt·/ActualText·/E 마다 alt hits 1, 곳은 그 요소와 열쇠", async () => {
  for (const key of ["Alt", "ActualText", "E"] as const) {
    const doc = await plantDoc({ alt: LINE }, "utf16be", { alt: key });
    const r = scanStructAlt(doc, index);
    assert.deepEqual({ hits: r.hits, limited: r.limited, unreadable: r.unreadable }, { hits: 1, limited: false, unreadable: 0 }, key);
    assert.deepEqual(r.places.map((p) => [p.source, p.key, p.owner.get(PDFName.of("S"))?.toString()]), [["alt", key, "/P"]]);
  }
});

test("/K 고리(자기 자신을 아이로)는 멈추고 한 번만 센다", async () => {
  const doc = await plantDoc({ alt: LINE }, "utf16be");
  const root = rootOf(doc);
  const elemRef = root.get(PDFName.of("K")) as PDFRef;
  doc.context.lookup(elemRef, PDFDict).set(PDFName.of("K"), doc.context.obj([elemRef]));
  const r = scanStructAlt(doc, index);
  assert.equal(r.hits, 1);
});

test("/ParentTree 로만 닿는 요소의 대체 글도 센다", async () => {
  const doc = await plantDoc({ alt: "plain" });
  const c = doc.context;
  const orphan = c.register(c.obj({ Type: "StructElem", S: "Figure", Alt: hexText(LINE, "utf16be") }));
  rootOf(doc).set(PDFName.of("ParentTree"), c.obj({ Nums: [0, c.obj([orphan])] }));
  const r = scanStructAlt(doc, index);
  assert.equal(r.hits, 1);
  assert.equal(r.limited, false);
});

test("깊이 한도(STRUCT_MAX_DEPTH)를 넘는 사슬은 limited", async () => {
  const doc = await plantDoc({ alt: "plain" });
  const c = doc.context;
  let k: PDFRef = c.register(c.obj({ S: "Span", Alt: hexText(LINE, "utf16be") }));
  for (let i = 0; i < 300; i++) k = c.register(c.obj({ S: "Div", K: k }));
  rootOf(doc).set(PDFName.of("K"), k);
  const r = scanStructAlt(doc, index);
  assert.equal(r.limited, true);
});

test("구조 트리가 없으면 빈 결과", async () => {
  const r = scanStructAlt(await plantDoc({}), index);
  assert.deepEqual({ hits: r.hits, limited: r.limited, unreadable: r.unreadable, places: r.places }, { hits: 0, limited: false, unreadable: 0, places: [] });
});

test("/IDTree 로만 닿는 요소의 대체 글도 센다(고침 1 M1)", async () => {
  const doc = await plantDoc({ alt: "plain" });
  const c = doc.context;
  const orphan = c.register(c.obj({ S: "P", Alt: hexText(LINE, "utf16be") }));
  rootOf(doc).set(PDFName.of("IDTree"), c.obj({ Names: [hexText("id1", "pdfdoc"), orphan] }));
  assert.equal(scanStructAlt(doc, index).hits, 1);
});
