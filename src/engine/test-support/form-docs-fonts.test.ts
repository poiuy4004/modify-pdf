import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { formDoc, manyFieldsDoc } from "./form-docs.ts";
import { acro, deref, fieldsOf, load, named, num } from "./form-docs-read.ts";

test("formDoc: pages, DR 글꼴(KR 은 서술자와 글꼴 파일을 가진다), manyFieldsDoc", async () => {
  const d = await load(await formDoc({ pages: 1 }));
  assert.equal(d.getPageCount(), 1);
  const fonts = deref(d, deref(d, acro(d).get(PDFName.of("DR"))).get(PDFName.of("Font")));
  for (const k of ["Helv", "ZaDb", "TT0", "KR"]) assert.ok(fonts.get(PDFName.of(k)), k);
  const tt0 = deref(d, fonts.get(PDFName.of("TT0")));
  assert.ok(deref(d, tt0.get(PDFName.of("FontDescriptor"))).get(PDFName.of("FontFile2")));
  const kr = deref(d, fonts.get(PDFName.of("KR")));
  const cid = deref(d, d.context.lookup(kr.get(PDFName.of("DescendantFonts")), PDFArray).get(0));
  const desc = deref(d, cid.get(PDFName.of("FontDescriptor")));
  assert.ok(desc.get(PDFName.of("FontFile2")) ?? desc.get(PDFName.of("FontFile3")));
  const many = await load(await manyFieldsDoc(30, 3));
  assert.equal(fieldsOf(many).length, 30);
  assert.equal(new Set(fieldsOf(many).map((f) => String(deref(many, f.get(PDFName.of("AP"))).get(PDFName.of("N"))))).size, 30);
});

test("formDoc: plantText 는 한글도 쪽 글로 읽힌다(PDF.js 글 추출)", async () => {
  const said = "홍길동 KIM-7731 (비밀)";
  const task = getDocument({ data: (await formDoc({ plantText: said })).slice(), verbosity: 0 });
  const page = await (await task.promise).getPage(1);
  const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
  assert.ok(text.includes(said), text);
  assert.ok(text.includes("FORM-0-BODY"));
  await task.destroy();
});

test("formDoc: 대표 칸의 Ff·MaxLen·Opt·DA, cycle 고리, helv 모양 글자", async () => {
  const d = await load(await formDoc({ cycle: true }));
  const person = named(d, "person")[0]!;
  const personRef = d.context.getObjectRef(person)!;
  const childRef = d.context.lookup(person.get(PDFName.of("Kids")), PDFArray).get(0);
  assert.equal(String(person.get(PDFName.of("Parent"))), String(childRef));
  assert.equal(String(deref(d, childRef).get(PDFName.of("Parent"))), String(personRef));
  const f = (n: string): PDFDict => named(d, n)[0]!;
  assert.equal(num(f("memo"), "Ff"), 4096);
  assert.equal(num(f("zip"), "Ff"), 16777216);
  assert.equal(num(f("zip"), "MaxLen"), 5);
  assert.equal(num(f("code"), "MaxLen"), 4);
  assert.equal(num(f("city"), "Ff"), 131072);
  assert.equal(num(f("langs"), "Ff"), 2097152);
  assert.equal(num(f("fixed"), "Ff"), 1);
  assert.equal(num(f("phone"), "Ff"), 2);
  assert.equal((f("memo0").get(PDFName.of("DA")) as PDFString).decodeText(), "/Helv 0 Tf 0 g");
  assert.equal((f("auto").get(PDFName.of("DA")) as PDFString).decodeText(), "/Helv 0 Tf 0 0 1 rg");
  assert.equal((f("korean").get(PDFName.of("DA")) as PDFString).decodeText(), "/KR 10 Tf 0 g");
  const opt = d.context.lookup(f("city").get(PDFName.of("Opt")), PDFArray);
  assert.equal(opt.size(), 2);
  const ap = d.context.lookup(deref(d, f("helv").get(PDFName.of("AP"))).get(PDFName.of("N")) as never) as PDFRawStream;
  assert.match(Buffer.from(decodePDFRawStream(ap).decode()).toString("latin1"), /AP-HELV/);
});
