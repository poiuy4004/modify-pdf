import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { FORM_DA_MAX } from "../core/form-limits.ts";
import { daWithFont, daWithSize, effectiveDa, fontHintOf, parseDa } from "./form-da.ts";
import { walkFields } from "./form-walk.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

test("parseDa·daWithFont: 크기 0·색을 지키고 글꼴 이름만 바꾼다", () => {
  assert.deepEqual(parseDa("/Helv 0 Tf 0 0 1 rg"), { font: "Helv", size: 0 });
  assert.equal(daWithFont("/Helv 0 Tf 0 0 1 rg", "MPKR"), "/MPKR 0 Tf 0 0 1 rg");
  assert.equal(daWithFont("0 g", "MPKR"), "0 g /MPKR 0 Tf");
  assert.equal(daWithFont("/A 9 Tf /B 10 Tf", "X"), "/A 9 Tf /X 10 Tf"); // 마지막 Tf 가 유효(pdf-lib findLastMatch 와 같게)
});

test("parseDa: 부호 있는 크기는 Tf 로 보지 않는다(pdf-lib tfRegex 와 같게, 개정 1 M11)", () => {
  assert.deepEqual(parseDa("/X -3 Tf"), { font: null, size: null });
  assert.deepEqual(parseDa("/X 9.5 Tf"), { font: "X", size: 9.5 });
  assert.deepEqual(parseDa(""), { font: null, size: null });
});

async function load(spec: object) {
  const d = await PDFDocument.load(await formDoc(spec), { updateMetadata: false });
  const acro = d.context.lookup(d.catalog.get(PDFName.of("AcroForm")), PDFDict);
  return { d, acro };
}

test("effectiveDa: 위젯 → 상속(부모) → AcroForm → 기본값, 단계마다 다른 값", async () => {
  const { d, acro } = await load({});
  const f = walkFields(d.context, acro).fields.find((x) => x.name === FIELD.single)!;
  const w = f.widgets[0]!.dict;
  const put = (o: PDFDict, v: string | null) => (v === null ? o.delete(PDFName.of("DA")) : o.set(PDFName.of("DA"), PDFString.of(v)));
  const parent = f.chain[0]!;
  put(w, "/F1 8 Tf"); put(parent, "/F2 7 Tf"); put(acro, "/F3 6 Tf");
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/F1 8 Tf");
  put(w, null);
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/F2 7 Tf");
  f.chain.forEach((c) => put(c, null));
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/F3 6 Tf");
  put(acro, null);
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/Helv 0 Tf 0 g");
});

test("fontHintOf: 부분 글꼴 접두(ABCDEF+)를 떼야 표준 14 로 본다(M3)", async () => {
  const { d, acro } = await load({});
  const c = d.context;
  const fonts = c.lookup(c.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  fonts.set(PDFName.of("PX"), c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ABCDEF+Helvetica" }));
  assert.deepEqual(fontHintOf(c, acro, "/PX 0 Tf"), { family: "helvetica", bold: false, standard: true });
});

test("fontHintOf: DR 표준 글꼴·넣은 글꼴·DR 에 없는 이름", async () => {
  const { d, acro } = await load({});
  const c = d.context;
  assert.deepEqual(fontHintOf(c, acro, "/Helv 0 Tf"), { family: "helvetica", bold: false, standard: true });
  const fonts = c.lookup(c.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  const tt = c.lookup(fonts.get(PDFName.of("TT0")), PDFDict);
  tt.set(PDFName.of("BaseFont"), PDFName.of("ABCDEF+TimesNewRomanPSMT"));
  assert.deepEqual(fontHintOf(c, acro, "/TT0 0 Tf"), { family: "times", bold: false, standard: false });
  assert.deepEqual(fontHintOf(c, acro, "/HelveticaLTStd-Bold 0 Tf"), { family: "helvetica", bold: true, standard: false });
  assert.deepEqual(fontHintOf(c, acro, "0 g"), { family: null, bold: false, standard: false });
});

// 최종 고침 E2: 긴 /DA 는 없는 것으로 보고(FORM_DA_MAX), 마지막 Tf 는 선형 스캔으로 찾는다 — 옛 정규식(pdf-lib tfRegex)과 같은 답인지 무작위 글로 대조한다
const OLD_TF = /\/([^\0\t\n\f\r ]+)[\0\t\n\f\r ]+(\d*\.\d+|\d+)[\0\t\n\f\r ]+Tf/g;
function oldLast(da: string): RegExpExecArray | null {
  let last: RegExpExecArray | null = null;
  for (const m of da.matchAll(OLD_TF)) last = m;
  return last;
}

test("parseDa·daWithFont·daWithSize: 선형 스캔이 옛 정규식과 같은 답(무작위 2만 글)", () => {
  const parts = ["/", "/A", "/Helv", "a/b", "Tf", "Tfx", "T", "f", "0", "12", "1.5", ".5", "-3", "1.2.3", " ", "  ", "\t", "\n", "\0", "\r", "g", "rg", "//"];
  let seed = 7;
  const rnd = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let i = 0; i < 20_000; i++) {
    let s = "";
    for (let k = rnd(12); k >= 0; k--) s += parts[rnd(parts.length)];
    const m = oldLast(s);
    const want = m === null ? { font: null, size: null } : { font: m[1]!, size: Number(m[2]) };
    assert.deepEqual(parseDa(s), want, JSON.stringify(s));
    const font = m === null ? `${s} /K 0 Tf` : s.slice(0, m.index + 1) + "K" + s.slice(m.index + 1 + m[1]!.length);
    assert.equal(daWithFont(s, "K"), font, JSON.stringify(s));
    const size = m === null ? s : s.slice(0, m.index) + `/${m[1]!} 7 Tf` + s.slice(m.index + m[0].length);
    assert.equal(daWithSize(s, 7), size, JSON.stringify(s));
  }
});

test("FORM_DA_MAX 를 넘는 /DA 는 없는 것으로 본다: parseDa 는 비고, effectiveDa 는 다음 단계로 내려간다", async () => {
  const long = "/A 9 Tf " + " ".repeat(FORM_DA_MAX);
  assert.deepEqual(parseDa(long), { font: null, size: null });
  assert.deepEqual(parseDa("/A 9 Tf".padEnd(FORM_DA_MAX)), { font: "A", size: 9 }); // 상한 길이까지는 읽는다
  const { d, acro } = await load({});
  const f = walkFields(d.context, acro).fields.find((x) => x.name === FIELD.single)!;
  const w = f.widgets[0]!.dict;
  w.set(PDFName.of("DA"), PDFString.of(long));
  f.chain[0]!.set(PDFName.of("DA"), PDFString.of("/F2 7 Tf"));
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/F2 7 Tf");
  f.chain.forEach((c) => c.set(PDFName.of("DA"), PDFString.of(long)));
  acro.set(PDFName.of("DA"), PDFString.of(long));
  assert.equal(effectiveDa(d.context, w, f.chain, acro), "/Helv 0 Tf 0 g");
});
