// 5단계 B3 과제 12: 목적지 이름을 바꾼 뒤 가리키는 곳(계획 D19·9.1 ③) — 링크·책갈피 /Next 사슬·/OpenAction·위젯 /AA 가 바꾸기 전과 같은 쪽을
// 가리키고(nameLookup + destTarget), 이름은 이름 꼴·문자열은 문자열 꼴로 남고, GoToR 의 /D 는 그대로다. 모든 간접 객체 걷기가 한도에 걸리면
// 아무것도 바꾸지 않고 limited(GC17·GC18). 지우기가 꺼졌으면 바이트가 B2 와 같다(GC16-②).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { built } from "./test-support/line-session.ts";
import { redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { PLANT, SCRUB_AREA, scanFor } from "./test-support/scrub-docs.ts";
import { destDoc, destPages, destRefs, pagesOf } from "./test-support/scrub-docs-dests.ts";
import { hexText } from "./test-support/remnant-plant.ts";
import { N, savedFound } from "./test-support/scrub-docs-found.ts";
import { collectTargets } from "./scrub-apply.ts";
import { destTargets } from "./scrub-dest-targets.ts";
import { renameDests } from "./scrub-dests.ts";

const isStr = (v: unknown): boolean => v instanceof PDFString || v instanceof PDFHexString;

for (const inTree of [true, false]) {
  test(`② 바꾸기 전후 모든 가리키는 곳이 같은 쪽(2쪽)을 가리킨다 — ${inTree ? "이름 트리" : "카탈로그 /Dests"}`, async () => {
    const doc = await destDoc({ inTree });
    assert.deepEqual(destPages(doc), [1, 1, 1, 1, 1]);
    const after = await reopen((await savedFound(doc)).bytes);
    assert.deepEqual(destPages(after), [1, 1, 1, 1, 1]);
    const refs = destRefs(after);
    assert.ok(refs.every((v) => (v instanceof PDFName ? v.decodeText() : (v as PDFString).decodeText()) === "dest-1"), "새 이름으로 바뀌지 않은 곳");
    // ③ 꼴: 링크 /Dest 문자열, 링크 /A 이름, 위젯 /AA 이름, 책갈피 /Next 문자열, /OpenAction 문자열
    assert.deepEqual(refs.map((v) => (v instanceof PDFName ? "name" : isStr(v) ? "string" : "?")), ["string", "name", "name", "string", "string"]);
  });
}

test("② 날 바이트가 다른 두 열쇠(PDFDoc·UTF-16 — 각각 1·2쪽)와 UTF-16 으로 가리키는 링크: 바꾸기 전에 풀리던 항목의 새 이름으로 고친다", async () => {
  const doc = await destDoc({ utf16Key: PLANT });
  const c = doc.context;
  const link = c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [300, 350, 320, 370], Dest: hexText(PLANT, "utf16be") }));
  c.lookup(doc.getPage(0).node.get(N("Annots")), PDFArray).push(link);
  const extra = (d: typeof doc) => d.context.lookup(d.context.lookup(d.getPage(0).node.get(N("Annots")), PDFArray).get(3), PDFDict).get(N("Dest"))!; // 넷째 주석 = 더한 링크
  assert.deepEqual(pagesOf(doc, [...destRefs(doc), extra(doc)]), [1, 1, 1, 1, 1, 1]);
  const out = await savedFound(doc);
  const after = await reopen(out.bytes);
  assert.deepEqual(pagesOf(after, [...destRefs(after), extra(after)]), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});

test("④ 다른 파일을 가리키는 GoToR 의 /D 는 그대로 둔다", async () => {
  const after = await reopen((await savedFound(await destDoc({ gotoR: true }))).bytes);
  const annots = after.context.lookup(after.getPage(0).node.get(N("Annots")), PDFArray).asArray();
  const action = after.context.lookup(after.context.lookup(annots[3], PDFDict).get(N("A")), PDFDict);
  assert.equal((action.lookup(N("D")) as PDFString).decodeText(), PLANT);
  assert.deepEqual(destPages(after), [1, 1, 1, 1, 1]);
});

test("한도: 간접 객체 걷기가 한도에 걸리면 이름을 하나도 바꾸지 않고 limited, 셈에서 dest 를 뺀다", async () => {
  const { pdf, scan, ctx } = await scanFor(await (await destDoc({ inTree: false })).save({ useObjectStreams: false }));
  const t = destTargets(pdf, scan.scans.dest.places, 2);
  assert.equal(t.limited, true);
  assert.equal(renameDests(ctx, t), "limited");
  const dests = pdf.context.lookup(pdf.catalog.get(N("Dests")), PDFDict);
  assert.ok(dests.keys().some((k) => k.decodeText() === PLANT), "한도에 걸렸는데 이름을 바꿨다");
  assert.ok(collectTargets(pdf, scan, "found").places.some((p) => p.source === "dest"), "한도 없는 모으기는 dest 곳을 둔다");
});

test("GC16-②: 적용 영역이 있어도 지우기가 꺼졌으면 저장 바이트가 지우기 없는 저장과 같다", async () => {
  const bytes = await (await destDoc()).save({ useObjectStreams: false });
  const off = await savedFound(await reopen(bytes), (s) => s, {});
  const t = await redactSession(bytes);
  const plain = built(await t.build(withArea(t.state, "a:0", SCRUB_AREA)));
  assert.deepEqual(off.bytes, new Uint8Array(plain.bytes));
});

test("정리 사슬: 뺀 주석(짝 정리·동작 정리)과 이름 바꾸기가 한 저장에서 함께 돌고, 가리키는 곳은 그대로다", async () => {
  const doc = await destDoc();
  const c = doc.context;
  const memo = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: PDFString.of(PLANT) }));
  c.lookup(doc.getPage(0).node.get(N("Annots")), PDFArray).push(memo);
  const out = await savedFound(doc);
  const after = await reopen(out.bytes);
  assert.equal(after.context.lookup(after.getPage(0).node.get(N("Annots")), PDFArray).size(), 3);
  assert.deepEqual(destPages(after), [1, 1, 1, 1, 1]);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], []);
});
