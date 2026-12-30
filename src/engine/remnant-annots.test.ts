// 주석·양식 출처 찾기(5단계 B3 과제 7 — 계획 D10): 위젯이 아닌 주석의 /Contents·/RC·/T·/Subj, 필드 나무의 /V·/DV·/Opt·/TU.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { scanAnnotsAndFields } from "./remnant-annots.ts";
import { plantDoc, type PlantAt, type PlantEnc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const LINE = "메모 KIM-7731 확인";
const LATIN = "Memo KIM-7731 ok";
const kept = (doc: PDFDocument) => doc.getPages().map((p) => p.ref);
const scan = (doc: PDFDocument) => scanAnnotsAndFields(doc, kept(doc), index);

test("주석 열쇠마다(/Contents·/RC 문자열·/RC 스트림·/T·/Subj) annot hits 1, 곳은 그 열쇠", async () => {
  for (const key of ["Contents", "RC", "RCStream", "T", "Subj"] as const) {
    const r = scan(await plantDoc({ annot: key.startsWith("RC") ? "메모 KIM-<b>7731</b> 확인" : LINE }, "utf16be", { annot: key }));
    assert.deepEqual({ hits: r.annot.hits, limited: r.annot.limited, unreadable: r.annot.unreadable }, { hits: 1, limited: false, unreadable: 0 }, key);
    assert.deepEqual(r.annot.places.map((p) => [p.source, p.key]), [["annot", key === "RCStream" ? "RC" : key]], key);
    assert.equal(r.field.hits, 0);
  }
});

test("필드 열쇠마다(/V 문자열·/V 이름·/DV·/Opt·/Opt 쌍·/TU) field 곳 1 + 위젯 /Contents 곳 1(심기가 위젯 /Contents 에도 같은 글을 둔다 — 과제 13 판정 7)", async () => {
  const cases: [NonNullable<PlantAt["field"]>, string, number | undefined][] = [
    ["V", "V", undefined], ["VName", "V", undefined], ["DV", "DV", undefined], ["Opt", "Opt", 1], ["OptPair", "Opt", 0], ["TU", "TU", undefined],
  ];
  for (const [at, key, i] of cases) {
    const r = scan(await plantDoc({ field: LINE }, "utf16be", { field: at }));
    assert.equal(r.field.hits, 2, at);
    assert.deepEqual(r.field.places.map((p) => [p.key, p.index]), [[key, i], ["Contents", undefined]], at);
  }
});

test("위젯의 /Contents 는 annot 이 아니라 field 의 곳이다 — 주인은 그 위젯, 열쇠 Contents(과제 13 판정 7)", async () => {
  const r = scan(await plantDoc({ field: LINE }, "utf16be", { field: "TU" }));
  assert.equal(r.annot.hits, 0);
  assert.equal(r.field.hits, 2);
  const place = r.field.places.find((p) => p.key === "Contents");
  assert.equal(place?.owner.get(PDFName.of("Subtype"))?.toString(), "/Widget");
});

test("위젯 /Contents 만 걸린 칸: field 곳 1(값·/TU 는 걸리지 않음)", async () => {
  const doc = await plantDoc({ field: "plain" });
  const widget = doc.context.lookup((doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray)).get(0), PDFDict);
  widget.set(PDFName.of("Contents"), PDFString.of(LATIN));
  const r = scan(doc);
  assert.deepEqual(r.field.places.map((p) => [p.key, p.owner === widget]), [["Contents", true]]);
});

test("인코딩 네 갈래 모두 찾는다(주석·필드)", async () => {
  for (const enc of ["pdfdoc", "utf16be", "utf16le", "utf8"] as PlantEnc[]) {
    const text = enc === "pdfdoc" ? LATIN : LINE;
    const r = scan(await plantDoc({ annot: text, field: text }, enc));
    assert.deepEqual([r.annot.hits, r.field.hits], [1, 2], enc); // field: 값 + 위젯 /Contents
  }
});

test("깨진 /RC 스트림은 던지지 않고 unreadable 1(GC28)", async () => {
  const r = scan(await plantDoc({ annot: "plain" }, "pdfdoc", { annot: "RCBroken" }));
  assert.deepEqual({ hits: r.annot.hits, unreadable: r.annot.unreadable }, { hits: 0, unreadable: 1 });
});

test("결과 쪽(kept)에 없는 쪽의 주석은 보지 않는다", async () => {
  const doc = await plantDoc({ annot: LINE }, "utf16be");
  assert.equal(scanAnnotsAndFields(doc, [], index).annot.hits, 0);
});

test("필드 나무가 고리이면 멈춘다(던지지 않음), 깊이 한도를 넘으면 limited", async () => {
  const doc = await plantDoc({ field: LINE }, "utf16be");
  const c = doc.context;
  const form = c.lookup(doc.catalog.get(PDFName.of("AcroForm")), PDFDict);
  const parentRef = c.lookup(form.get(PDFName.of("Fields")), PDFArray).get(0);
  const parent = c.lookup(parentRef, PDFDict);
  parent.set(PDFName.of("Kids"), c.obj([...c.lookup(parent.get(PDFName.of("Kids")), PDFArray).asArray(), parentRef]));
  assert.equal(scan(doc).field.hits, 2); // 값 + 위젯 /Contents(판정 7) — 고리를 돌며 더 세지 않는다
  let top = parentRef;
  for (let i = 0; i < 40; i++) top = c.register(c.obj({ T: `n${i}`, Kids: [top] }));
  form.set(PDFName.of("Fields"), c.obj([top]));
  assert.equal(scan(doc).field.limited, true);
});

/** plantDoc 칸 문서의 [양식 사전, 부모 칸, 위젯 겸 칸] */
function fieldParts(doc: PDFDocument): [PDFDict, PDFDict, PDFDict] {
  const c = doc.context;
  const form = c.lookup(doc.catalog.get(PDFName.of("AcroForm")), PDFDict);
  const parent = c.lookup(c.lookup(form.get(PDFName.of("Fields")), PDFArray).get(0), PDFDict);
  return [form, parent, c.lookup(c.lookup(parent.get(PDFName.of("Kids")), PDFArray).get(0), PDFDict)];
}

test("/T 없는 위젯 아이에 직접 달린 /V·/TU 도 센다(곳의 owner 는 그 위젯 — 고침 1 I1)", async () => {
  const doc = await plantDoc({ field: "plain" }, "pdfdoc");
  const [, , widget] = fieldParts(doc);
  widget.delete(PDFName.of("T"));
  widget.set(PDFName.of("V"), PDFString.of(LATIN));
  widget.set(PDFName.of("TU"), PDFString.of(LATIN));
  const r = scan(doc);
  assert.equal(r.field.hits, 2);
  assert.ok(r.field.places.every((p) => p.owner === widget));
  assert.equal(r.annot.hits, 0);
});

test("/Fields 에서 닿지 않는 결과 쪽 위젯의 /V 와 그 /Parent 사슬도 센다(고침 1 I1)", async () => {
  const doc = await plantDoc({ field: "plain" }, "pdfdoc");
  const [form, parent, widget] = fieldParts(doc);
  widget.set(PDFName.of("V"), PDFString.of(LATIN));
  parent.set(PDFName.of("DV"), PDFString.of(LATIN));
  form.set(PDFName.of("Fields"), doc.context.obj([]));
  const r = scan(doc);
  assert.equal(r.field.hits, 2);
  assert.deepEqual(r.field.places.map((p) => [p.owner === widget ? "widget" : p.owner === parent ? "parent" : "?", p.key]).sort(), [["parent", "DV"], ["widget", "V"]]);
});

test("/Fields 와 쪽 양쪽에서 닿는 위젯은 한 번만 센다", async () => {
  const r = scan(await plantDoc({ field: LATIN }, "pdfdoc"));
  assert.equal(r.field.hits, 2); // 값 + 위젯 /Contents(판정 7) — 각각 한 번
});
