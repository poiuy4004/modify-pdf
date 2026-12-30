// 책갈피·이름 있는 목적지·쪽 레이블·층 이름 출처 찾기(5단계 B3 과제 7 — 계획 D10, GC18 한도).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { scanNames } from "./remnant-names.ts";
import { plantDoc, type PlantEnc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const LINE = "메모 KIM-7731 확인";
const ALL = { outline: LINE, dest: LINE, label: LINE, layer: LINE };
const hitsOf = (doc: PDFDocument) => Object.fromEntries(Object.entries(scanNames(doc, index)).map(([k, v]) => [k, v.hits]));
const get = (doc: PDFDocument, d: PDFDict, key: string): PDFDict => doc.context.lookup(d.get(PDFName.of(key)), PDFDict);

test("출처마다 심은 낱말이 그 출처 hits 1(책갈피 2단·이름 트리 2단·레이블 /P·OCG /Name)", async () => {
  const r = scanNames(await plantDoc(ALL, "utf16be"), index);
  for (const s of ["outline", "dest", "label", "layer"] as const) {
    assert.deepEqual({ hits: r[s].hits, limited: r[s].limited, unreadable: r[s].unreadable }, { hits: 1, limited: false, unreadable: 0 }, s);
  }
  assert.deepEqual(r.outline.places.map((p) => p.key), ["Title"]);
  assert.deepEqual(r.dest.places.map((p) => [p.key, p.index]), [["Names", 1]], "쌍 번호를 index 로");
  assert.deepEqual(r.label.places.map((p) => p.key), ["P"]);
  assert.deepEqual(r.layer.places.map((p) => p.key), ["Name"]);
});

test("심지 않은 출처는 0", async () => {
  assert.deepEqual(hitsOf(await plantDoc({ label: LINE }, "utf16be")), { outline: 0, dest: 0, label: 1, layer: 0 });
});

test("인코딩 네 갈래 모두 찾는다", async () => {
  for (const enc of ["pdfdoc", "utf16be", "utf16le", "utf8"] as PlantEnc[]) {
    const text = enc === "pdfdoc" ? "Memo KIM-7731 ok" : LINE;
    const doc = await plantDoc({ outline: text, dest: text, label: text, layer: text }, enc);
    assert.deepEqual(hitsOf(doc), { outline: 1, dest: 1, label: 1, layer: 1 }, enc);
  }
});

test("카탈로그 /Dests 의 열쇠(이름 — UTF-8)", async () => {
  const r = scanNames(await plantDoc({ dest: LINE }, "pdfdoc", { dest: "catalog" }), index);
  assert.equal(r.dest.hits, 1);
  assert.equal(r.dest.places[0]?.owner instanceof PDFDict, true);
});

test("층: /D /Order 이름표와 /Configs 구성의 /Name", async () => {
  for (const at of ["Order", "Config"] as const) {
    const r = scanNames(await plantDoc({ layer: LINE }, "utf16be", { layer: at }), index);
    assert.equal(r.layer.hits, 1, at);
    assert.deepEqual(r.layer.places.map((p) => p.key), [at === "Order" ? "Order" : "Name"], at);
  }
});

test("책갈피 /Next 가 자기 자신이면 멈추고 limited", async () => {
  const doc = await plantDoc({ outline: LINE }, "utf16be");
  const root = get(doc, doc.catalog, "Outlines");
  const top = get(doc, root, "First");
  top.set(PDFName.of("Next"), root.get(PDFName.of("First")) as never);
  const r = scanNames(doc, index);
  assert.deepEqual({ hits: r.outline.hits, limited: r.outline.limited }, { hits: 1, limited: true });
});

test("깊이 33 이름 트리(목적지·레이블)는 훑지 않고 limited", async () => {
  const doc = await plantDoc({ dest: LINE, label: LINE }, "utf16be");
  const c = doc.context;
  const chain = (kind: "Names" | "Nums", pairs: unknown[]) => {
    let node = c.register(c.obj({ [kind]: pairs as never }));
    for (let i = 0; i < 33; i++) node = c.register(c.obj({ Kids: [node] }));
    return node;
  };
  get(doc, doc.catalog, "Names").set(PDFName.of("Dests"), chain("Names", []));
  doc.catalog.delete(PDFName.of("Dests"));
  doc.catalog.set(PDFName.of("PageLabels"), chain("Nums", []));
  const r = scanNames(doc, index);
  assert.deepEqual([r.dest.limited, r.label.limited], [true, true]);
});

test("층: /Order 에만 있는 층의 /Name 을 센다, /Order 고리·깊이는 limited(고침 1 M8)", async () => {
  const doc = await plantDoc({ layer: "plain" }, "pdfdoc");
  const c = doc.context;
  const d = get(doc, get(doc, doc.catalog, "OCProperties"), "D");
  const extra = c.register(c.obj({ Type: "OCG", Name: PDFString.of("KIM-7731") }));
  d.set(PDFName.of("Order"), c.obj([extra]));
  assert.deepEqual([scanNames(doc, index).layer.hits, scanNames(doc, index).layer.limited], [1, false]);
  const loop = c.register(c.obj([]));
  c.lookup(loop, PDFArray).push(loop);
  d.set(PDFName.of("Order"), loop);
  assert.equal(scanNames(doc, index).layer.limited, true, "고리");
  let deep: PDFObject = c.obj([]);
  for (let i = 0; i < 40; i++) deep = c.obj([deep]);
  d.set(PDFName.of("Order"), deep);
  assert.equal(scanNames(doc, index).layer.limited, true, "깊이");
});

test("이름 트리 노드의 /Limits 글도 dest 로 센다(곳: 그 노드의 Limits — 고침 1 M2)", async () => {
  const doc = await plantDoc({ dest: "plain" }, "pdfdoc");
  const c = doc.context;
  const root = get(doc, get(doc, doc.catalog, "Names"), "Dests");
  const leaf = c.lookup(c.lookup(root.get(PDFName.of("Kids")), PDFArray).get(0), PDFDict);
  leaf.set(PDFName.of("Limits"), c.obj([PDFString.of("aaa"), PDFString.of("KIM-7731")]));
  const r = scanNames(doc, index).dest;
  assert.equal(r.hits, 1);
  assert.deepEqual(r.places.map((p) => [p.owner === leaf, p.key, p.index]), [[true, "Limits", 1]]);
});
