// 출처 한 곳의 글 찾기(5단계 B3 과제 7 — 계획 D8·D9): scanString(합친 구간 수), textOf(문자열·이름·스트림 → 글), SourceTally(셈·상한·읽지 못함).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFHexString, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { foldRemnant } from "../core/remnant-text.ts";
import { LIMITED, scanString, SourceTally, textOf } from "./remnant-place.ts";
import { hexText, nameOf, type PlantEnc } from "./test-support/remnant-plant.ts";

const index = buildTermIndex(["KIM-7731", "홍길동"].map((t) => foldRemnant(t).text));

test("scanString — 겹치거나 닿는 일치는 한 곳, 떨어진 일치는 따로", () => {
  assert.equal(scanString(index, "메모 kim - 7731 확인"), 1);
  assert.equal(scanString(index, "KIM-7731 그리고 홍길동"), 2);
  assert.equal(scanString(index, "홍길동홍길동"), 1);
  assert.equal(scanString(index, "아무것도 없음"), 0);
});

test("textOf — 문자열 네 인코딩·이름(UTF-8)을 글로, 숫자·없음은 undefined", async () => {
  const c = (await PDFDocument.create()).context;
  for (const enc of ["pdfdoc", "utf16be", "utf16le", "utf8"] as PlantEnc[]) {
    const text = enc === "pdfdoc" ? "Memo KIM-7731" : "메모 KIM-7731";
    assert.equal(textOf(c, hexText(text, enc)), text, enc);
  }
  assert.equal(textOf(c, PDFString.of("KIM-7731")), "KIM-7731");
  assert.equal(textOf(c, nameOf("메모 KIM-7731")), "메모 KIM-7731");
  assert.equal(textOf(c, c.register(PDFHexString.of("4b494d"))), "KIM", "간접 참조도 따라간다");
  assert.equal(textOf(c, PDFNumber.of(3)), undefined);
  assert.equal(textOf(c, undefined), undefined);
});

test("textOf — xml 이면 꼬리표를 공백으로(문자열·스트림), 깨진 스트림은 null", async () => {
  const c = (await PDFDocument.create()).context;
  const xml = '<?xml version="1.0"?><body><p>KIM-<b>7731</b> &amp; 홍</p></body>';
  assert.equal(scanString(index, textOf(c, PDFString.of("<p>KIM-<i>77</i>31</p>"), true) as string), 1);
  const s = c.flateStream(new TextEncoder().encode(xml));
  assert.equal(scanString(index, textOf(c, s, true) as string), 1);
  const utf16 = c.stream(new Uint8Array([0xfe, 0xff, ...[...xml].flatMap((ch) => [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 0xff])]));
  assert.equal(scanString(index, textOf(c, utf16, true) as string), 1, "UTF-16 XML");
  assert.equal(textOf(c, c.stream(new Uint8Array([0xff, 0xfe, 1, 2]), { Filter: "FlateDecode" }), true), null);
  assert.equal(textOf(c, c.stream("KIM-7731")), "KIM-7731", "xml 이 아니면 날 글(텍스트 스트림 /V)");
});

test("SourceTally — 걸린 곳만 places 에, undefined 는 무시, null 은 unreadable, limited 는 limited", async () => {
  const owner = (await PDFDocument.create()).context.obj({});
  const t = new SourceTally("annot", index);
  t.add({ source: "annot", owner, key: "Contents" }, "KIM-7731");
  t.add({ source: "annot", owner, key: "T" }, "plain");
  t.add({ source: "annot", owner, key: "Subj" }, undefined);
  t.add({ source: "annot", owner, key: "RC" }, null);
  t.add({ source: "annot", owner, key: "RC" }, LIMITED);
  const r = t.result();
  assert.deepEqual({ hits: r.hits, limited: r.limited, unreadable: r.unreadable }, { hits: 1, limited: true, unreadable: 1 });
  assert.deepEqual(r.places.map((p) => p.key), ["Contents"]);
});

test("SourceTally — 같은 곳(owner·key·index)이 이어 걸리면 곳은 하나, 셈은 더한다", async () => {
  const owner = (await PDFDocument.create()).context.obj({});
  const t = new SourceTally("field", index);
  t.add({ source: "field", owner, key: "Opt", index: 0 }, "KIM-7731");
  t.add({ source: "field", owner, key: "Opt", index: 0 }, "홍길동");
  t.add({ source: "field", owner, key: "Opt", index: 1 }, "홍길동");
  const r = t.result();
  assert.equal(r.hits, 3);
  assert.deepEqual(r.places.map((p) => p.index), [0, 1]);
});

test("SourceTally — 문자열 수가 상한을 넘으면 limited, 넘은 뒤 글은 찾지 않는다(D8)", async () => {
  const owner = (await PDFDocument.create()).context.obj({});
  const t = new SourceTally("outline", index, 2);
  for (let i = 0; i < 3; i++) t.add({ source: "outline", owner, key: "Title", index: i }, "KIM-7731");
  const r = t.result();
  assert.deepEqual({ hits: r.hits, limited: r.limited }, { hits: 2, limited: true });
  const u = new SourceTally("outline", index);
  u.limit();
  u.unreadable();
  assert.deepEqual({ limited: u.result().limited, unreadable: u.result().unreadable }, { limited: true, unreadable: 1 });
});

test("글이 정확히 'limited' 여도 표지와 섞이지 않는다(고침 1 M1)", async () => {
  const owner = (await PDFDocument.create()).context.obj({});
  const t = new SourceTally("annot", buildTermIndex(["limited"]));
  t.add({ source: "annot", owner, key: "Contents" }, "limited");
  const r = t.result();
  assert.deepEqual({ hits: r.hits, limited: r.limited, places: r.places.length }, { hits: 1, limited: false, places: 1 });
});

test("BOM 없는 UTF-8 문자열도 UTF-8 로 한 번 더 읽어 찾는다 — 한 글은 한 번만 센다(고침 1 M3)", async () => {
  const c = (await PDFDocument.create()).context;
  const owner = c.obj({});
  const raw = [...new TextEncoder().encode("KIM-7731 메모 홍길동")].map((b) => b.toString(16).padStart(2, "0")).join("");
  const t = new SourceTally("outline", index);
  t.add({ source: "outline", owner, key: "Title" }, textOf(c, PDFHexString.of(raw)));
  assert.equal(t.result().hits, 2, "PDFDoc 로 읽은 KIM-7731 과 UTF-8 로 읽은 홍길동 — 많은 쪽 셈");
  assert.equal(textOf(c, PDFString.of("plain")), "plain", "ASCII 는 한 가지로만");
});

test("BOM 없는 UTF-8 /V 글 스트림도 두 읽기로 찾는다(고침 2 m10)", async () => {
  const c = (await PDFDocument.create()).context;
  const t = new SourceTally("field", index);
  t.add({ source: "field", owner: c.obj({}), key: "V" }, textOf(c, c.stream(new TextEncoder().encode("KIM-7731 메모 홍길동"))));
  assert.equal(t.result().hits, 2);
});
