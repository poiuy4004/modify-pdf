// 지운 쪽 내용 검사(verify-edits 의 (라)) 시험: 쪽마다 고유한 긴 줄 고르기, 결과에 남은 줄 찾기.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString, StandardFonts } from "@cantoo/pdf-lib";
import { leakedLines, removedLines } from "./leak-check.mjs";
import { docLevelOf } from "./doc-level.mjs";

test("removedLines: 지운 쪽의 줄 가운데 남는 쪽에 없는 것만 — 12자 미만은 빼고 앞뒤 공백을 떼고 비교한다", () => {
  const pages = [
    ["공통 머리말입니다 길게", "남는 쪽에만 있는 긴 문장", "짧은 줄"],
    ["  공통 머리말입니다 길게 ", "지운 쪽에만 있는 문장", "짧은 줄"],
  ];
  assert.deepEqual(removedLines(pages, new Set([0])), [[], ["지운 쪽에만 있는 문장"]]);
});

test("removedLines: 남는 쪽의 더 긴 줄 안에 든 줄(줄 바뀜을 건너도, 공백 차이 무시)은 빠진다", () => {
  const pages = [["할 수 있다.(개정  2015.12.31)  끝 문장"], ["(개정 2015.12.31)  끝", "지운 쪽 고유한 줄입니다"]];
  assert.deepEqual(removedLines(pages, new Set([0])), [[], ["지운 쪽 고유한 줄입니다"]]);
});

test("removedLines: 지운 두 쪽에만 함께 나오는 줄도 센다(최종 검토 m6 — 예전 uniqueLines 는 뺐다), 한 쪽 안의 겹침은 하나", () => {
  const pages = [["남는 쪽의 고유한 문장"], ["두 지운 쪽에 함께 있는 줄", "두 지운 쪽에 함께 있는 줄"], ["두 지운 쪽에 함께 있는 줄"]];
  assert.deepEqual(removedLines(pages, new Set([0])), [[], ["두 지운 쪽에 함께 있는 줄"], ["두 지운 쪽에 함께 있는 줄"]]);
});

test("removedLines: 다른 원본의 남는 쪽 글(otherKept)에 든 줄도 빠진다", () => {
  assert.deepEqual(removedLines([["끼워 넣은 문서와 같은 줄"]], new Set(), ["앞 끼워 넣은 문서와 같은 줄 뒤"]), [[]]);
});

/** 글자를 리터럴 문자열로 그린 내용 스트림(압축)을 가진 1쪽 PDF */
async function pdfWith(text) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([300, 200]);
  page.node.setFontDictionary(PDFName.of("F1"), font.ref);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(`BT /F1 10 Tf 10 100 Td (${text}) Tj ET`)));
  return doc.save({ useObjectStreams: false });
}

test("leakedLines: 결과 글자에 지운 줄이 있으면 그 줄을, 없으면 빈 배열", async () => {
  const bytes = await pdfWith("kept line of the result");
  const deleted = ["deleted page only line", "another removed sentence"];
  assert.deepEqual(await leakedLines({ resultBytes: bytes, resultText: "x\ndeleted page only line\ny", deletedLines: deleted }), ["deleted page only line"]);
  assert.deepEqual(await leakedLines({ resultBytes: bytes, resultText: "kept line of the result", deletedLines: deleted }), []);
});

test("leakedLines: 글자 추출에 없어도 파일 바이트(스트림)에 남았으면 찾는다", async () => {
  const bytes = await pdfWith("Secret Removed Text");
  assert.deepEqual(await leakedLines({ resultBytes: bytes, resultText: "", deletedLines: ["Secret Removed Text"] }), ["Secret Removed Text"]);
});

/** 제목(문서 정보)에 text 를 담고, withOutline 이면 같은 글을 제목으로 단 책갈피 항목도 둔 1쪽 PDF */
async function pdfTitled(text, withOutline) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([300, 200]);
  doc.setTitle(text);
  if (withOutline) {
    const item = doc.context.register(doc.context.obj({ Title: PDFString.of(text) }));
    doc.catalog.set(PDFName.of("Outlines"), doc.context.register(doc.context.obj({ First: item, Last: item, Count: 1 })));
  }
  return doc.save({ useObjectStreams: false });
}

test("leakedLines: 파일 안에만 있는 줄은 결과의 문서 수준 객체(문서 정보·XMP·첨부·글꼴 프로그램) 안에만 있을 때만 세지 않는다", async () => {
  const line = "Secret Removed Title";
  const titled = await pdfTitled(line, false);
  const base = { resultText: "", deletedLines: [line] };
  assert.deepEqual(await leakedLines({ ...base, resultBytes: titled, docLevel: await docLevelOf(titled) }), []);
  // 최종 검토 m6: 같은 글이 책갈피 제목으로도 남으면(문서 제목과 같아도) 센다
  const both = await pdfTitled(line, true);
  assert.deepEqual(await leakedLines({ ...base, resultBytes: both, docLevel: await docLevelOf(both) }), [line]);
  // 글자 추출에서 나오면 언제나 센다
  assert.deepEqual(await leakedLines({ ...base, resultText: line, resultBytes: titled, docLevel: await docLevelOf(titled) }), [line]);
});

test("leakedLines: 파일 안에서만 나온 줄이 원본의 남는 쪽 내용(keptContents)에도 있으면 세지 않는다", async () => {
  const bytes = await pdfWith("x /attributes/pgmk.registration y");
  const args = { resultBytes: bytes, resultText: "", deletedLines: ["registration"] };
  assert.deepEqual(await leakedLines(args), ["registration"]);
  assert.deepEqual(await leakedLines({ ...args, keptContents: () => [Buffer.from("(/attributes/pgmk.registration)")] }), []);
  assert.deepEqual(await leakedLines({ ...args, resultText: "registration", keptContents: () => [Buffer.from("registration")] }), ["registration"], "글자 추출에서 나오면 센다");
});

test("leakedLines: 쪽 경계를 건너 우연히 이어진 글은 세지 않는다", async () => {
  const bytes = await pdfWith("x");
  const deleted = ["2025 SAMSUNG SDI report"];
  assert.deepEqual(await leakedLines({ resultBytes: bytes, resultText: "a 2025\fSAMSUNG SDI report b", deletedLines: deleted }), []);
  assert.deepEqual(await leakedLines({ resultBytes: bytes, resultText: "a\f2025\nSAMSUNG SDI report", deletedLines: deleted }), deleted);
});
