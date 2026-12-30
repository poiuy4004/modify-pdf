// 문서 정보·XMP 출처 찾기(5단계 B3 과제 8 — 계획 D9·D10): /Info 의 문자열 값, 트레일러에서 닿는 모든 /Metadata 스트림(같은 스트림은 한 번).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { scanMeta } from "./remnant-meta.ts";
import { reachableHolders } from "./remnant-reach.ts";
import { plantDoc } from "./test-support/remnant-docs.ts";

const index = buildTermIndex([foldRemnant("KIM-7731").text]);
const LINE = "문서 KIM-7731 확인";
const counts = (s: { hits: number; limited: boolean; unreadable: number }) => ({ hits: s.hits, limited: s.limited, unreadable: s.unreadable });

test("/Info 의 Title·Comments 에 심은 글은 info hits 1, 곳은 그 열쇠", async () => {
  for (const key of ["Title", "Comments"] as const) {
    const r = scanMeta(await plantDoc({ info: LINE }, "utf16be", { info: key }), index);
    assert.deepEqual(counts(r.info), { hits: 1, limited: false, unreadable: 0 }, key);
    assert.deepEqual(r.info.places.map((p) => [p.source, p.key]), [["info", key]]);
    assert.equal(r.xmp.hits, 0);
  }
});

test("카탈로그 XMP 의 요소 글·속성 값, 그림 XMP, UTF-16 XMP 는 xmp hits 1", async () => {
  for (const at of ["element", "attr", "image", "utf16"] as const) {
    const doc = await plantDoc({ xmp: "KIM-7731" }, "pdfdoc", { xmp: at });
    const r = scanMeta(doc, index);
    assert.deepEqual(counts(r.xmp), { hits: 1, limited: false, unreadable: 0 }, at);
    assert.deepEqual(r.xmp.places.map((p) => [p.key, p.owner === doc.catalog]), [["Metadata", at !== "image"]], at);
  }
});

test("깨진 Flate XMP 는 던지지 않고 unreadable 1", async () => {
  const r = scanMeta(await plantDoc({ xmp: "KIM-7731" }, "pdfdoc", { xmp: "broken" }), index);
  assert.deepEqual(counts(r.xmp), { hits: 0, limited: false, unreadable: 1 });
});

test("트레일러에서 끊긴 옛 XMP 스트림(과 그 주인)은 세지 않는다", async () => {
  const r = scanMeta(await plantDoc({}, "pdfdoc", {}, { staleXmp: "KIM-7731" }), index);
  assert.deepEqual(counts(r.xmp), { hits: 0, limited: false, unreadable: 0 });
});

test("같은 XMP 스트림을 두 주인이 가리키면 셈은 한 번, 곳은 주인마다", async () => {
  const doc = await plantDoc({ xmp: "KIM-7731" });
  const shared = doc.catalog.get(PDFName.of("Metadata"))!;
  doc.getPage(0).node.set(PDFName.of("Metadata"), shared);
  const r = scanMeta(doc, index);
  assert.equal(r.xmp.hits, 1);
  assert.equal(r.xmp.places.length, 2);
  assert.ok(r.xmp.places.every((p) => p.owner instanceof PDFDict && p.key === "Metadata"));
});

test("걸린 곳에는 글이 담기지 않는다(GC29 — 곳은 출처·주인·열쇠뿐)", async () => {
  const r = scanMeta(await plantDoc({ info: LINE, xmp: "KIM-7731" }, "utf16be"), index);
  for (const p of [...r.info.places, ...r.xmp.places]) assert.deepEqual(Object.keys(p).sort(), ["key", "owner", "source"]);
});

test("닿음 걷기가 한도에 걸리면 그때까지 모은 주인과 limited(0 으로 숨기지 않는다)", async () => {
  const doc = await plantDoc({ xmp: "KIM-7731" });
  assert.deepEqual(reachableHolders(doc, "Metadata", 3).limited, true);
  assert.deepEqual(reachableHolders(doc, "Metadata").limited, false);
  assert.equal(reachableHolders(doc, "Metadata").holders[0], doc.catalog);
});

test("/Info 의 배열·사전 값 안 문자열과 열쇠 이름 자체도 센다 — 곳은 맨 위 열쇠(고침 1 M2)", async () => {
  const doc = await plantDoc({ info: "plain" });
  const c = doc.context;
  const info = c.lookup(c.trailerInfo.Info, PDFDict);
  info.set(PDFName.of("Nested"), c.obj([PDFString.of("x"), PDFString.of("KIM-7731")]));
  info.set(PDFName.of("Sub"), c.obj({ X: PDFString.of("KIM-7731") }));
  info.set(PDFName.of("KIM-7731"), PDFString.of("x"));
  const r = scanMeta(doc, index);
  assert.equal(r.info.hits, 3);
  assert.deepEqual(r.info.places.map((p) => p.key).sort(), ["KIM-7731", "Nested", "Sub"]);
});

test("닿음 걷기가 한도에 걸리면 xmp 가 limited(고침 1 M5)", async () => {
  const doc = await plantDoc({ xmp: "KIM-7731" });
  assert.equal(scanMeta(doc, index, 3).xmp.limited, true);
  assert.equal(scanMeta(doc, index).xmp.limited, false);
});
