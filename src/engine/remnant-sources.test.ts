// 문서 수준 출처 걸음 넷(5단계 B3 과제 8 — 계획 D14·D15·D25 ⑤): searchDocSources 가 출처마다 훑고, 걸음마다 step 을 부르고, 빠진 출처는 비운다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { REMNANT_SOURCE_STEPS } from "../core/redact-limits.ts";
import { buildTermIndex } from "../core/remnant-match.ts";
import { REMNANT_DOC_SOURCES } from "../core/remnant-report.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { PIXEL_SOURCES, searchDocSources } from "./remnant-sources.ts";
import { plantDoc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const T = "KIM-7731";
const kept = (doc: PDFDocument) => doc.getPages().map((p) => p.ref);
const everything = () => plantDoc(
  { annot: T, field: T, outline: T, dest: T, label: T, layer: T, info: T, xmp: T, alt: T, marked: T },
  "pdfdoc", {}, { embedded: 2, fileAnnot: true, imageAF: true, js: true },
);

test("출처마다 hits 1(marked 는 쪽 걸음 몫이라 비움), attachments 4, scripts 1, step 네 번", async () => {
  const doc = await everything();
  let steps = 0;
  const r = await searchDocSources(doc, kept(doc), index, async () => void steps++);
  for (const s of REMNANT_DOC_SOURCES) assert.equal(r.scans[s].hits, s === "marked" ? 0 : s === "field" ? 2 : 1, s); // field: 값 + 위젯 /Contents(과제 13 판정 7)
  assert.equal(r.attachments.treeEntries + r.attachments.annots.length + r.attachments.afEntries, 4);
  assert.equal(r.scripts, 1);
  assert.equal(r.altKept, 0);
  assert.equal(steps, REMNANT_SOURCE_STEPS);
  assert.equal(steps, 4);
});

test("sources = PIXEL_SOURCES 면 annot·field 밖 출처의 hits 는 0(심은 것이 있어도), step 은 그대로 네 번", async () => {
  const doc = await everything();
  let steps = 0;
  const r = await searchDocSources(doc, kept(doc), index, async () => void steps++, PIXEL_SOURCES);
  for (const s of REMNANT_DOC_SOURCES) assert.equal(r.scans[s].hits, s === "field" ? 2 : PIXEL_SOURCES.has(s) ? 1 : 0, s);
  assert.equal(steps, 4);
  assert.equal(r.attachments.annots.length, 1);
  assert.equal(r.attachments.tree, null);
  assert.equal(r.attachments.afEntries, 0);
});

test("출처 하나만 고르면 그 출처만 센다", async () => {
  const doc = await everything();
  const r = await searchDocSources(doc, kept(doc), index, async () => {}, new Set(["xmp"] as const));
  for (const s of REMNANT_DOC_SOURCES) assert.equal(r.scans[s].hits, s === "xmp" ? 1 : 0, s);
});
