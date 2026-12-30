// 과제 7: 끼워 넣은 문서의 양식 — 칸으로 가져오지 않고, 엔진이 위젯 모양을 쪽 내용으로 직접 굳힌다(결정 P4, task-1-review 함정 13개).
// 그림 비교: 굳힌 결과의 끼워 넣은 쪽을 poppler 로 그린 것 = 원본 쪽(뷰어가 위젯을 그린 것).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFRawStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { renderPage } from "./test-support/build-check.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import { widgetDoc, withoutWidgets } from "./test-support/widget-docs.ts";
import type { WidgetDocOptions } from "./test-support/widget-docs.ts";
import { annotsOf, insertAll, load, name } from "./test-support/build7.ts";

const BASE = readFixture("en-times.pdf");

/** 바이트가 다른 수(같은 크기 그림끼리) */
function diff(a: Buffer, b: Buffer): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}

/** 위젯 문서를 바탕 끝에 끼워 넣어 만들고, 끼워 넣은 쪽(결과 쪽2)의 그림을 원본·위젯 없는 원본과 견준다 */
async function flattenCase(opts: WidgetDocOptions) {
  const src = await widgetDoc(opts);
  const { result } = await insertAll(BASE, src);
  const page = renderPage(result.bytes, 2);
  return { src, result, sameAsSource: diff(page, renderPage(src, 1)), sameAsBare: diff(page, renderPage(await withoutWidgets(src), 1)) };
}

/** 결과 쪽2 의 내용 스트림을 이어 붙인 글 */
async function contentOf(bytes: Uint8Array): Promise<string> {
  const doc = await load(bytes);
  const leaf = doc.getPages()[1]?.node as PDFDict;
  const c = doc.context.lookup(leaf.get(name("Contents")));
  const list = c instanceof PDFArray ? c.asArray().map((x) => doc.context.lookup(x)) : [c];
  return list.map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString("latin1")).join("\n");
}

test("굳히기: 모양 스트림 하나 → 원본 그림과 같고, 위젯·칸은 없고, 알림 inserted-forms-static", async () => {
  const c = await flattenCase({ widgets: [{ tag: "plain" }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
  const doc = await load(c.result.bytes);
  assert.equal(annotsOf(doc, 1).length, 0);
  assert.equal(doc.getForm().getFields().length, 0);
  assert.ok(c.result.notices.includes("inserted-forms-static"));
});

test("굳히기: /Matrix 회전 + BBox 원점 아님 + /Rect 뒤집힘 → 원본 그림과 같다(ISO 32000-1 12.5.5)", async () => {
  const c = await flattenCase({ widgets: [{ tag: "mx", rect: [130, 150, 70, 60], form: { BBox: [10, 5, 70, 35], Matrix: [0, 1, -1, 0, 0, 0] } }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
});

test("굳히기: /AP /N 상태별 사전은 위젯 /AS 로 고른다 — On 은 그리고 /AS 없거나 없는 이름이면 그리지 않는다", async () => {
  const on = await flattenCase({ widgets: [{ tag: "cb", ap: "states", as: "On", field: { FT: "Btn" } }] });
  assert.equal(on.sameAsSource, 0);
  assert.ok(on.sameAsBare > 0);
  assert.equal(await appearsAnywhere(on.result.bytes, "AP-cb-off"), false);
  const none = await flattenCase({ widgets: [{ tag: "cb2", ap: "states", field: { FT: "Btn" } }] });
  assert.equal(none.sameAsBare, 0);
  assert.equal(none.result.detail.lostWidgets, 0);
});

test("굳히기: 모양 없음·BBox 넓이 0 → 그리지 않고 세며 알림 inserted-forms-missing-appearance", async () => {
  const c = await flattenCase({ widgets: [{ tag: "noap", ap: "none", field: { FT: "Tx", T: PDFString.of("noap"), V: PDFString.of("typed") } }, { tag: "flat", form: { BBox: [0, 0, 0, 30] } }] });
  assert.equal(c.sameAsBare, 0);
  assert.equal(c.result.detail.lostWidgets, 2);
  assert.ok(c.result.notices.includes("inserted-forms-missing-appearance"));
});

test("굳히기: Hidden·NoView 는 그리지 않고 세지 않는다", async () => {
  const c = await flattenCase({ widgets: [{ tag: "hid", extra: { F: 2 } }, { tag: "nov", extra: { F: 32 } }] });
  assert.equal(c.sameAsBare, 0);
  assert.equal(c.result.detail.lostWidgets, 0);
  assert.equal(await appearsAnywhere(c.result.bytes, "AP-hid"), false);
});

test("굳히기: NoRotate — 쪽이 돌지 않으면 그리고, 돌아 있으면 그리지 않고 센다", async () => {
  const flat = await flattenCase({ widgets: [{ tag: "nr", extra: { F: 4 | 16 } }] });
  assert.equal(flat.sameAsSource, 0);
  const turned = await flattenCase({ rotate: 90, widgets: [{ tag: "nr2", extra: { F: 4 | 16 } }] });
  assert.equal(turned.result.detail.lostWidgets, 1);
  assert.equal(turned.sameAsBare, 0);
});

test("굳히기: 돈 쪽(/Rotate 90)의 보통 위젯은 쪽과 함께 돌아 원본과 같다", async () => {
  const c = await flattenCase({ rotate: 90, widgets: [{ tag: "rot" }] });
  assert.equal(c.sameAsSource, 0);
});

test("굳히기: 기존 내용이 q·cm 를 닫지 않고 끝나도(그리고 Q 가 남아도) 제자리에 그린다", async () => {
  const content = "Q Q 0.8 0.8 0.8 rg 0 0 180 80 re f q 0.5 0 0 0.5 0 0 cm q 2 0 0 2 0 0 cm BT /F1 9 Tf 10 10 Td (x) Tj";
  const c = await flattenCase({ content, widgets: [{ tag: "qq" }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
});

test("굳히기: /OC — 켜진 층은 BDC 로 감싸 그리고, 꺼진 층의 위젯은 그리지 않는다", async () => {
  const on = await flattenCase({ layers: true, widgets: [{ tag: "lon", extra: { OC: "on" } }] });
  assert.ok(on.sameAsBare > 0);
  assert.match(await contentOf(on.result.bytes), /\/OC \/\S+ BDC/);
  const off = await flattenCase({ layers: true, widgets: [{ tag: "loff", extra: { OC: "off" } }] });
  assert.equal(off.sameAsBare, 0);
});

test("굳히기: 모양 스트림에 /Subtype 이 없어도 그리고, 여러 위젯이 같은 모양을 나눠 쓰면 한 번만 등록한다", async () => {
  const src = await widgetDoc({ widgets: [{ tag: "s1" }, { tag: "s2", rect: [40, 60, 100, 90] }] });
  const doc = await load(src);
  const annots = annotsOf(doc, 0);
  (annots[1] as PDFDict).set(name("AP"), (annots[0] as PDFDict).get(name("AP")) as PDFDict);
  (doc.context.lookup((annots[0] as PDFDict).lookup(name("AP"), PDFDict).get(name("N"))) as PDFRawStream).dict.delete(name("Subtype"));
  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  const { result } = await insertAll(BASE, bytes);
  assert.equal(diff(renderPage(result.bytes, 2), renderPage(bytes, 1)), 0);
  const out = await load(result.bytes);
  const xo = (out.getPages()[1]?.node.Resources() as PDFDict).lookup(name("XObject"), PDFDict);
  assert.equal(new Set(xo.values()).size, 1);
});

test("굳히기: 서명 칸은 모양만 남고 서명 사전(/V)은 결과에 없다, NeedAppearances 면 알림", async () => {
  const c = await flattenCase({ needAppearances: true, widgets: [{ tag: "sig", field: { FT: "Sig", T: "sig", V: { Type: "Sig", Contents: "SIG-SECRET-BYTES" } } }] });
  assert.equal(c.sameAsSource, 0);
  assert.equal(await appearsAnywhere(c.result.bytes, "SIG-SECRET-BYTES"), false);
  assert.ok(c.result.notices.includes("inserted-forms-stale-appearance"));
  assert.ok(c.result.notices.includes("signatures-invalidated"));
});

test("끼워 넣은 rich: /Fields 비어 있음, 쪽0 에 AP-f0 잉크, 바탕 rich 에 또 넣으면 칸은 바탕 것만", async () => {
  const r = await richDoc();
  const { result } = await insertAll(BASE, r.bytes);
  const doc = await load(result.bytes);
  const form = doc.context.lookup(doc.catalog.get(name("AcroForm")));
  assert.ok(!(form instanceof PDFDict) || doc.getForm().getFields().length === 0);
  assert.ok(result.notices.includes("inserted-forms-static"));
  assert.ok(await appearsAnywhere(result.bytes, "AP-f0"));
  const twice = (await insertAll(r.bytes, (await richDoc()).bytes)).result;
  assert.deepEqual((await load(twice.bytes)).getForm().getFields().map((f) => f.getName()).sort(), ["f0", "f3", "f38"]);
});

// 고침 1(검토 I7): 감싸기가 실제로 지키는 것 — 상쇄되지 않는 닫지 않은 cm(변이 M8 "감싸기 없앰"을 잡는다)과 넘치는 Q
test("굳히기: 기존 내용이 닫지 않은 cm 으로 끝나면 감싸서 위젯은 제자리(M8)", async () => {
  const c = await flattenCase({ content: "0.8 0.8 0.8 rg 0 0 180 80 re f q 0.5 0 0 0.5 0 0 cm", widgets: [{ tag: "unc" }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
});

test("굳히기: 넘치는 Q 앞에서 바꾼 상태(빨강)가 그대로 — 넘치는 Q 는 뷰어처럼 없는 것으로", async () => {
  const c = await flattenCase({ content: "1 0 0 rg Q 0 0 180 80 re f Q", widgets: [{ tag: "exq" }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
});

test("굳히기: 쪽 내용을 읽지 못하면 위젯을 그리지 않고(쪽 내용은 그대로) 센다", async () => {
  const c = await flattenCase({ content: "0.8 0.8 0.8 rg 0 0 180 80 re f BT /F1 9 Tf (unclosed", widgets: [{ tag: "unread" }] });
  assert.equal(c.result.detail.lostWidgets, 1);
  assert.ok(c.result.notices.includes("inserted-forms-missing-appearance"));
  assert.equal(c.sameAsBare, 0);
});

test("굳히기: 모양 없는 빈 칸(값·/MK 색 없음)은 보이던 것이 없으므로 세지 않는다, 값이 있으면 센다", async () => {
  const blank = await flattenCase({ widgets: [{ tag: "blank", ap: "none" }] });
  assert.equal(blank.result.detail.lostWidgets, 0);
  assert.ok(!blank.result.notices.includes("inserted-forms-missing-appearance"));
  const parentValue = await flattenCase({ widgets: [{ tag: "inh", ap: "none", field: { Parent: { FT: "Tx", T: PDFString.of("p"), V: PDFString.of("x") } } }] });
  assert.equal(parentValue.result.detail.lostWidgets, 1);
  const colored = await flattenCase({ widgets: [{ tag: "bg", ap: "none", extra: { MK: { BG: [1, 1, 0] } } }] });
  assert.equal(colored.result.detail.lostWidgets, 1);
});

test("굳히기: Print 플래그 없는 위젯도 화면에 보이면 굳힌다(Hidden·NoView 만 굳히지 않는다)", async () => {
  const c = await flattenCase({ widgets: [{ tag: "noprint", extra: { F: 0 } }] });
  assert.equal(c.sameAsSource, 0);
  assert.ok(c.sameAsBare > 0);
});
