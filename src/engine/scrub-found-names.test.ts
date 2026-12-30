// 5단계 B3 과제 11: [찾은 것 지우기]의 책갈피·레이블·레이어 갈래(계획 D18). 책갈피는 걸린 항목을 빼고 자식을 올린다 — 한도에 걸리면 나무를 그대로 두고
// limited(M13). 레이블은 /P 만, 레이어는 걸린 이름·이름표만 바꾸고 보이기(/OFF)는 그대로.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { applyScrubs, scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms, remnantDoc } from "./test-support/remnant-docs.ts";
import { PLANT, SCRUB_TERMS, scanFor } from "./test-support/scrub-docs.ts";
import { N, savedFound } from "./test-support/scrub-docs-found.ts";

const s = (t: string): PDFString => PDFString.of(t);
const text = (v: unknown): string => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : String(v));

/** parent 아래 제목들로 항목 사슬을 짓는다(각 항목의 아이는 kids 함수가 단다) */
function chain(c: PDFContext, parent: PDFRef, titles: readonly string[], kids: (t: string, ref: PDFRef) => void = () => {}): PDFRef[] {
  const refs = titles.map((t) => c.register(c.obj({ Title: s(t), Parent: parent })));
  refs.forEach((r, i) => {
    const d = c.lookup(r, PDFDict);
    if (i > 0) d.set(N("Prev"), refs[i - 1]!);
    if (i < refs.length - 1) d.set(N("Next"), refs[i + 1]!);
    kids(titles[i]!, r);
  });
  const p = c.lookup(parent, PDFDict);
  p.set(N("First"), refs[0]!);
  p.set(N("Last"), refs.at(-1)!);
  return refs;
}

/** 책갈피 A → [PLANT → [C1, C2]], B. deep 이면 A 아래로 깊이 70 사슬을 더 단다(OUTLINE_MAX_DEPTH 64 를 넘음) */
async function outlineDoc(deep = false): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const root = c.register(c.obj({ Type: "Outlines" }));
  chain(c, root, ["A", "B"], (t, a) => {
    if (t !== "A") return;
    chain(c, a, [PLANT], (_, m) => void chain(c, m, ["C1", "C2"]));
    if (!deep) return;
    let at = c.lookup(a, PDFDict).get(N("First")) as PDFRef;
    for (let k = 0; k < 70; k++) at = chain(c, at, [`deep-${k}`])[0]!;
  });
  doc.catalog.set(N("Outlines"), root);
  return doc;
}

const titles = (doc: PDFDocument, holder: PDFDict): string[] => {
  const out: string[] = [];
  for (let r = holder.get(N("First")); r !== undefined; r = doc.context.lookup(r, PDFDict).get(N("Next"))) out.push(text(doc.context.lookup(r, PDFDict).get(N("Title"))));
  return out;
};

test("책갈피: 걸린 항목이 빠지고 자식 C1·C2 가 그 자리로 올라간다, 셈 = 저장", async () => {
  const out = await savedFound(await outlineDoc());
  const doc = await reopen(out.bytes);
  const root = doc.context.lookup(doc.catalog.get(N("Outlines")), PDFDict);
  const a = doc.context.lookup(root.get(N("First")), PDFDict);
  assert.deepEqual([titles(doc, root), titles(doc, a)], [["A", "B"], ["C1", "C2"]]);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
  const { pdf, kept, scan, ctx } = await scanFor(await (await outlineDoc()).save({ useObjectStreams: false }));
  const want = scrubCountsOf(pdf, scan, "found");
  assert.equal(want.bySource.outline, 1);
  assert.deepEqual(applyScrubs(ctx, { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true }, scan, kept).done.found, want);
});

test("책갈피 한도: 깊이를 넘는 나무는 그대로 두고 limited 1, 확인 창 셈도 0(지우지 못함을 셈으로)", async () => {
  const { pdf, kept, scan, ctx } = await scanFor(await (await outlineDoc(true)).save({ useObjectStreams: false }));
  assert.equal(scrubCountsOf(pdf, scan, "found").bySource.outline, 0);
  const out = applyScrubs(ctx, { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true }, scan, kept);
  assert.deepEqual([out.limited, out.done.found?.bySource.outline], [1, 0]);
  const a = pdf.context.lookup(pdf.context.lookup(pdf.catalog.get(N("Outlines")), PDFDict).get(N("First")), PDFDict);
  assert.equal(text(pdf.context.lookup(a.get(N("First")), PDFDict).get(N("Title"))), PLANT, "한도에 걸린 나무를 고쳤다");
});

test("레이블: /P 만 없고 /S 는 남는다 · 레이어: OCG 이름이 레이어 1, /Order 이름표도 바뀌고 /OFF 는 그대로", async () => {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  doc.catalog.set(N("PageLabels"), c.obj({ Nums: [0, c.obj({ S: "D", P: s(PLANT) })] }));
  const g1 = c.register(c.obj({ Type: "OCG", Name: s(PLANT) })), g2 = c.register(c.obj({ Type: "OCG", Name: s("other") }));
  doc.catalog.set(N("OCProperties"), c.obj({ OCGs: [g1, g2], D: { Name: s("cfg"), Order: [s(`${PLANT} group`), g1, g2], OFF: [g2] } }));
  const out = await savedFound(doc);
  const r = await reopen(out.bytes);
  const label = r.context.lookup(r.catalog.lookup(N("PageLabels"), PDFDict).lookup(N("Nums"), PDFArray).get(1), PDFDict);
  assert.deepEqual([label.has(N("P")), label.get(N("S"))?.toString()], [false, "/D"]);
  const props = r.catalog.lookup(N("OCProperties"), PDFDict);
  const [r1, r2] = props.lookup(N("OCGs"), PDFArray).asArray().map((x) => r.context.lookup(x, PDFDict));
  assert.deepEqual([text(r1!.get(N("Name"))), text(r2!.get(N("Name")))], ["레이어 1", "other"]);
  const d = props.lookup(N("D"), PDFDict);
  assert.equal(text(d.lookup(N("Order"), PDFArray).get(0)), "레이어 묶음 1");
  assert.equal(r.context.lookup(d.lookup(N("OFF"), PDFArray).get(0)), r2, "보이기가 바뀌었다");
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});
