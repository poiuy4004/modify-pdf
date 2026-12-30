// 화면과 엔진이 같은 파일에서 다른 문서를 읽는 입력(같은 번호 객체·트레일러 미끼, 과제 2 검토 C1)은 엔진이 열지 않는다.
// 정상적인 증분 갱신·hybrid·선형화 문서는 그대로 열린다. 미끼 입력이 실제로 두 해석기를 갈라놓는지도 함께 못 박는다
// (이 단언이 깨지면 입력이 무뎌진 것이다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFInvalidObject, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { EngineError } from "./errors.ts";
import { loadPdf } from "./load.ts";
import { openDocument } from "./open.ts";
import { bytesToText, textToBytes } from "./test-support/adversarial-encrypt.ts";
import {
  ALLOWED_NAMES,
  ALLOWED_TEXT,
  allowedDoc,
  BLOCKED_NAMES,
  blockedDoc,
  DECOY_TEXT,
  REAL_TEXT,
  SECRET_TEXT,
} from "./test-support/duplicate-objects.ts";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { OPEN_PASSWORD } from "./test-support/adversarial-encrypt.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { GAP_REAL, INVALID_UNUSED, INVALID_USED, INVALID_VISIBLE, invalidObjectDoc, parserGapDoc } from "./test-support/parser-gaps.ts";
import { xrefStreamEncryptDoc } from "./test-support/xref-stream-encrypt.ts";
import { danglingEncryptedXrefStreamDoc, danglingRefDoc, objectStreamInnerDoc, objectStreamInnerNoXrefDoc } from "./test-support/rewrite-gaps.ts";

/** PDF.js(화면과 같은 해석기, legacy 빌드)가 읽은 1쪽 글자 */
async function pdfjsText(bytes: Uint8Array): Promise<string> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const tc = await page.getTextContent();
    return tc.items.map((i) => ("str" in i ? i.str : "")).join("");
  } finally {
    await task.destroy();
  }
}

/** pdf-lib 가 읽은 1쪽 내용 스트림의 글자(풀어서) */
function pdfLibContent(pdf: PDFDocument): string {
  const contents = pdf.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
  return streams.map((s) => (s instanceof PDFRawStream ? bytesToText(decodePDFRawStream(s).decode()) : "")).join("");
}

async function openCode(bytes: Uint8Array): Promise<string> {
  try {
    await openDocument(bytes);
    return "opened";
  } catch (e) {
    return e instanceof EngineError ? e.code : `throw:${String(e)}`;
  }
}

test("미끼 입력은 화면(PDF.js)과 pdf-lib 가 실제로 다른 문서를 본다", async () => {
  for (const name of BLOCKED_NAMES) {
    const bytes = await blockedDoc(name);
    const encrypted = name.startsWith("T13");
    assert.equal(await pdfjsText(bytes), encrypted ? SECRET_TEXT : REAL_TEXT, name);
    // 엔진의 확인을 거치지 않은 pdf-lib 읽기: 미끼를 따른다(암호 미끼는 엉뚱한 키로 풀어 원문이 나오지 않는다)
    const seen = pdfLibContent(await loadPdf(bytes, encrypted ? "" : undefined));
    if (encrypted) assert.ok(!seen.includes(SECRET_TEXT), name);
    else assert.ok(seen.includes(DECOY_TEXT), name);
  }
});

test("미끼 입력은 엔진이 structure-mismatch 로 열지 않는다(T13a·T13b·내용·객체 스트림·트레일러)", async () => {
  for (const name of BLOCKED_NAMES) {
    assert.equal(await openCode(await blockedDoc(name)), "structure-mismatch", name);
  }
});

test("정상 증분 갱신·hybrid·선형화 문서는 열리고, 엔진과 화면이 같은 1쪽 글자를 본다", async () => {
  for (const name of ALLOWED_NAMES) {
    const bytes = await allowedDoc(name);
    assert.equal(await pdfjsText(bytes), ALLOWED_TEXT[name], name);
    const doc = await openDocument(bytes);
    assert.ok(pdfLibContent(doc.pdf as PDFDocument).includes(ALLOWED_TEXT[name]), name);
  }
});

/** 마지막 startxref 값을 틀리게 바꾼다(교차 참조를 풀 수 없게) */
const breakStartxref = (bytes: Uint8Array) => {
  const t = bytesToText(bytes);
  const at = t.lastIndexOf("startxref");
  return textToBytes(t.slice(0, at) + t.slice(at).replace(/startxref\s+\d+/, "startxref\n7"));
};

test("교차 참조를 풀 수 없을 때: 같은 번호 객체가 있으면 막고, 없으면 그대로 연다", async () => {
  assert.equal(await openCode(breakStartxref(await blockedDoc("content-after-eof"))), "structure-mismatch");
  assert.equal(await openCode(breakStartxref(await allowedDoc("inc-table"))), "structure-mismatch"); // 정의 둘 — 어느 쪽인지 확정 못 함
  // 중복 없는 표 문서(증분 갱신의 첫 구역만): 빠른 길이라 교차 참조를 보지 않는다
  const t = bytesToText(await allowedDoc("inc-table"));
  const single = textToBytes(t.slice(0, t.indexOf("%%EOF") + "%%EOF\n".length));
  assert.equal(await openCode(breakStartxref(single)), "opened");
});

test("선형화 문서는 PDF.js 처럼 첫 쪽 교차 참조부터 읽는다(끝의 startxref 가 틀려도 같은 문서)", async () => {
  // 길이를 그대로 두어야 선형화 사전의 /L 이 맞는다
  const t = bytesToText(await allowedDoc("linearized"));
  const at = t.lastIndexOf("startxref");
  const bytes = textToBytes(t.slice(0, at) + t.slice(at).replace(/startxref\n\d{10}/, "startxref\n0000000007"));
  assert.equal(await pdfjsText(bytes), REAL_TEXT);
  assert.equal(await openCode(bytes), "opened");
});

test("교차 참조가 free 로 지운 번호를 미끼가 다시 정의하면 막는다", async () => {
  // inc-table 의 덧붙인 구역 항목을 free 로 바꾼다: 화면은 5번을 앞 구역(원래 내용)으로 보지 않고 없는 객체로 본다
  const t = bytesToText(await allowedDoc("inc-table"));
  const last = t.lastIndexOf("\nxref\n");
  const changed = t.slice(0, last) + t.slice(last).replace(/(\d{10}) 00000 n/, "$1 00000 f");
  assert.equal(await openCode(textToBytes(changed)), "structure-mismatch");
});

// ── pdf-lib 가 읽지 못한 객체(PDFInvalidObject, 과제 2b 검토 I1) ──

test("문서가 쓰는 읽지 못한 객체가 보이지 않는 것(주석·암호 문서의 주석)뿐이면 막지 않고 그 수를 센다 — 다시 쓰기에서 null 이 된다", async () => {
  for (const name of INVALID_USED) assert.equal((await openDocument(await invalidObjectDoc(name))).droppedObjects, 1, name);
});

test("쪽에 보이는 것(내용 스트림 R10·/Contents 배열 원소·자원의 글꼴·주석 모양)이 읽지 못한 객체면 structure-mismatch — 내용이 조용히 사라지는 편집을 막는다", async () => {
  const r10 = await parserGapDoc("R10");
  assert.equal(await pdfjsText(r10), GAP_REAL, "화면은 원본 글자를 본다");
  assert.equal(await openCode(r10), "structure-mismatch", "R10");
  for (const name of INVALID_VISIBLE) assert.equal(await openCode(await invalidObjectDoc(name)), "structure-mismatch", name);
});

test("교차 참조 스트림 꼴 암호 문서(교차 참조 스트림이 늘 무효 객체)에 흔한 미정의 참조 하나가 있어도 편집 가능으로 연다", async () => {
  const bytes = await danglingEncryptedXrefStreamDoc();
  assert.ok((await loadPdf(bytes, "")).context.enumerateIndirectObjects().some(([, o]) => o instanceof PDFInvalidObject), "전제: 무효 객체가 있다");
  assert.equal(await pdfjsText(bytes), "REAL TEXT");
  const doc = await openDocument(bytes);
  assert.ok(doc.encryption !== null);
  assert.equal(doc.droppedObjects, 0);
});

test("교차 참조를 풀 수 없어도 무효 객체가 객체 스트림(/Type /ObjStm)이고 미정의 참조가 있으면 structure-mismatch", async () => {
  assert.equal(await openCode(objectStreamInnerNoXrefDoc()), "structure-mismatch");
});

test("아무도 쓰지 않는 읽지 못한 객체(고아·객체 스트림 껍데기·암호 문서의 교차 참조 스트림)는 막지 않고 세지도 않는다", async () => {
  for (const name of INVALID_UNUSED) assert.equal((await openDocument(await invalidObjectDoc(name))).droppedObjects, 0, name);
  // 꾸미지 않은 교차 참조 스트림 암호 문서: pdf-lib 가 두 번째 읽기에서 교차 참조 스트림까지 풀어 읽다 실패해 무효 객체가 늘 생긴다
  const xs0 = await xrefStreamEncryptDoc("XS0");
  const pdf = await loadPdf(xs0, "");
  assert.ok(pdf.context.enumerateIndirectObjects().some(([, o]) => o instanceof PDFInvalidObject), "전제: 무효 객체가 있다");
  assert.equal(await openCode(xs0), "opened");
});

test("무효 객체가 있고 문서가 쓰는 객체가 없으면(무효가 된 객체 스트림 안쪽) structure-mismatch, 이유에 그 번호를 적는다", async () => {
  await assert.rejects(openDocument(objectStreamInnerDoc()), (e: unknown) => {
    assert.ok(e instanceof EngineError && e.code === "structure-mismatch");
    assert.match(e.message, /없는 객체 2개.*10 0 R, 12 0 R/);
    return true;
  });
  // 무효 객체가 없는 문서의 미정의 참조는 지금처럼 받아들인다
  assert.equal(await openCode(danglingRefDoc()), "opened");
});

test("정상 fixture(spike/fixtures/pdf) 전부: 읽지 못한 객체 판정에 걸리지 않고 열린다", async () => {
  const dir = join(import.meta.dirname, "../../spike/fixtures/pdf");
  const names = readdirSync(dir).filter((n) => n.endsWith(".pdf"));
  assert.ok(names.length >= 20);
  for (const name of names) {
    const password = name.endsWith("-open.pdf") ? OPEN_PASSWORD : undefined;
    await openDocument(readFixture(name), password); // 던지면 실패
  }
});
