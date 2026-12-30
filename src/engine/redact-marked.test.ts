// 가리기 대체 글 빼기(5단계 B1 과제 5 — 계획 D13, 개정 1 M6) 시험. 내용 글을 바이트로 만들고 scanPage 로 표시 묶음을 얻어 altTextPatches 를 부른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { applyPatches } from "./line-patch.ts";
import { altTextPatches, ocAltConflict } from "./redact-marked.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";

const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const textOf = (u: Uint8Array): string => String.fromCharCode(...u);

async function itemsOf(content: string): Promise<{ bytes: Uint8Array; items: readonly ScanItem[] }> {
  const doc = await PDFDocument.create();
  const bytes = bytesOf(content);
  const items = scanPage(doc.context, bytes, undefined);
  assert.notEqual(items, "unreadable");
  return { bytes, items: items as readonly ScanItem[] };
}
/** 내용에서 글 조각의 바이트 범위 */
const rangeOf = (content: string, part: string, from = 0): [number, number] => {
  const at = content.indexOf(part, from);
  assert.ok(at >= 0, part);
  return [at, at + part.length];
};
const marked = () => true;

test("(1) 뺀 글자를 감싼 인라인 속성 사전에서 /ActualText 만 빼고 나머지 열쇠는 원문 그대로 남긴다", async () => {
  const content = "/Span <</Lang (ko) /ActualText (s\\)) /MCID 3>> BDC (x) Tj EMC (y) Tj";
  const { bytes, items } = await itemsOf(content);
  const r = altTextPatches(bytes, items, [rangeOf(content, "(x) Tj")], { propsMarked: marked });
  assert.notEqual(r, "unreadable");
  if (r === "unreadable") return;
  assert.equal(r.count, 1);
  assert.deepEqual(r.renames, []);
  assert.equal(textOf(applyPatches(bytes, r.patches)), "/Span <</Lang (ko) /MCID 3>> BDC (x) Tj EMC (y) Tj");
});

test("(2) 손대지 않은 묶음과 BMC 는 그대로, 겹친 두 묶음은 둘 다(/Alt·/E 도 뺀다)", async () => {
  const content = "/A <</Alt (a)>> BDC /B <</E (e) /ActualText <414243>>> BDC (x) Tj EMC EMC /C <</Alt (c)>> BDC (z) Tj EMC /Artifact BMC (w) Tj EMC";
  const { bytes, items } = await itemsOf(content);
  const r = altTextPatches(bytes, items, [rangeOf(content, "(x) Tj"), rangeOf(content, "(w) Tj")], { propsMarked: marked });
  if (r === "unreadable") return assert.fail("unreadable");
  assert.equal(r.count, 2);
  assert.equal(textOf(applyPatches(bytes, r.patches)), "/A <<>> BDC /B <<>> BDC (x) Tj EMC EMC /C <</Alt (c)>> BDC (z) Tj EMC /Artifact BMC (w) Tj EMC");
});

test("(3) 대체 글 열쇠가 없는 사전·속 사전과 배열 안의 열쇠는 건드리지 않는다", async () => {
  const content = "/A <</MCID 1>> BDC (x) Tj EMC /B <</K [1 (]) <</Alt (n)>>] /P <</ActualText (q)>> /Alt (z)>> BDC (y) Tj EMC";
  const { bytes, items } = await itemsOf(content);
  const r = altTextPatches(bytes, items, [rangeOf(content, "(x) Tj"), rangeOf(content, "(y) Tj")], { propsMarked: marked });
  if (r === "unreadable") return assert.fail("unreadable");
  assert.equal(r.count, 1);
  assert.equal(textOf(applyPatches(bytes, r.patches)), "/A <</MCID 1>> BDC (x) Tj EMC /B <</K [1 (]) <</Alt (n)>>] /P <</ActualText (q)>>>> BDC (y) Tj EMC");
});

test("(4) 이름 속성: 새 이름으로 바꾸고 복제할 이름 하나 — 같은 이름 두 묶음은 이름 하나, 쓰인 이름은 피한다", async () => {
  const content = "/Span /P0 BDC (x) Tj EMC /Span /P0 BDC (y) Tj EMC /Span /P0 BDC (z) Tj EMC";
  const { bytes, items } = await itemsOf(content);
  const r = altTextPatches(bytes, items, [rangeOf(content, "(x) Tj"), rangeOf(content, "(y) Tj")], { propsMarked: marked, taken: new Set(["RedactAlt1"]) });
  if (r === "unreadable") return assert.fail("unreadable");
  assert.equal(r.count, 2);
  assert.deepEqual(r.renames, [{ from: "P0", to: "RedactAlt2", dropKeys: ["ActualText", "Alt", "E"] }]);
  assert.equal(textOf(applyPatches(bytes, r.patches)), "/Span /RedactAlt2 BDC (x) Tj EMC /Span /RedactAlt2 BDC (y) Tj EMC /Span /P0 BDC (z) Tj EMC");
});

test("(5) 대체 글이 없는 이름 속성은 바꾸지 않는다", async () => {
  const content = "/Span /P0 BDC (x) Tj EMC";
  const { bytes, items } = await itemsOf(content);
  const r = altTextPatches(bytes, items, [rangeOf(content, "(x) Tj")], { propsMarked: () => false });
  assert.deepEqual(r, { patches: [], renames: [], count: 0 });
});

test("(6) 열쇠가 이름이 아닌 사전은 다시 쓸 수 없다 → unreadable", async () => {
  const content = "/Span <<(k) (v)>> BDC (x) Tj EMC";
  const { bytes, items } = await itemsOf(content);
  assert.equal(altTextPatches(bytes, items, [rangeOf(content, "(x) Tj")], { propsMarked: marked }), "unreadable");
});

test("(7) /OC 태그의 이름 속성(대체 글 있음) 안을 건드리면 충돌 — 복제하지 않는다(M6)", async () => {
  const content = "/OC /oc1 BDC (x) Tj EMC (y) Tj";
  const { bytes, items } = await itemsOf(content);
  assert.equal(ocAltConflict(items, [rangeOf(content, "(x) Tj")], marked), true);
  assert.equal(ocAltConflict(items, [rangeOf(content, "(y) Tj")], marked), false);
  assert.equal(ocAltConflict(items, [rangeOf(content, "(x) Tj")], () => false), false);
  assert.equal(altTextPatches(bytes, items, [rangeOf(content, "(x) Tj")], { propsMarked: marked }), "unreadable"); // 방어
});

test("(8) 바꿀(대체 글 있는) 이름 속성을 같은 쪽의 /OC 묶음도 쓰면 충돌 — 원래 이름 항목을 바꾸면 층 소속이 끊긴다(최종 재검토 N-1)", async () => {
  const content = "/OC /p0 BDC (h) Tj EMC /Span /p0 BDC (x) Tj EMC /Span /p1 BDC (y) Tj EMC";
  const { items } = await itemsOf(content);
  assert.equal(ocAltConflict(items, [rangeOf(content, "(x) Tj")], marked), true);
  assert.equal(ocAltConflict(items, [rangeOf(content, "(y) Tj")], marked), false, "다른 이름은 그대로");
  assert.equal(ocAltConflict(items, [rangeOf(content, "(x) Tj")], () => false), false, "대체 글이 없으면 바꾸지 않는다");
});
