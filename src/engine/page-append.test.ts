// 감싸기·자원 이름(2단계 build-flatten.ts 에서 옮김 — 굳히기 시험이 바이트를 지킨다)과 3단계에서 더한 "이어 붙여 다시 세기"(덧붙임 A1 S3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { PageNames, wrapAndAppend } from "./page-append.ts";
import { contentsOf, open, pagesBytes, rawOf, resourceNames } from "./test-support/object-docs.ts";

const N = (s: string) => PDFName.of(s);
const text = (doc: Awaited<ReturnType<typeof open>>, ref: unknown) =>
  Buffer.from(decodePDFRawStream(doc.context.lookup(ref as never) as PDFRawStream).decode()).toString("latin1");

test("PageNames: 있는 이름을 피하고, 같은 값은 같은 이름, 나눠 쓰는 자원 사전은 그대로", async () => {
  const doc = await open(await pagesBytes(["", ""], { sharedResources: true, xobjects: { MPIm0: { kind: "image" } } }));
  // 두 쪽 모두 /XObject /MPIm0 을 쓰도록 하기 위해 쪽의 uses 대신 공유 사전에 직접 이름을 넣는다
  const shared = doc.getPages()[0]!.node.lookup(N("Resources"), PDFDict);
  shared.set(N("XObject"), doc.context.obj({ MPIm0: doc.context.obj({}) }));
  const leaf = doc.getPages()[0]!.node;
  const names = new PageNames(doc.context, leaf);
  const a = doc.context.register(doc.context.obj({ Type: "ExtGState", ca: 0.5 }));
  const b = doc.context.register(doc.context.obj({}));
  assert.equal(names.add("XObject", "MPIm", b), "MPIm1");
  assert.equal(names.add("XObject", "MPIm", b), "MPIm1");
  assert.equal(names.add("ExtGState", "MPGs", a), "MPGs0");
  assert.deepEqual(resourceNames(doc, 0, "XObject"), ["MPIm0", "MPIm1"]);
  assert.deepEqual(resourceNames(doc, 1, "XObject"), ["MPIm0"]);
  assert.deepEqual(resourceNames(doc, 1, "ExtGState"), []);
});

test("wrapAndAppend: [q, …원래, 꼬리] — 꼬리는 열린 BT 를 닫고 닫지 않은 q 수 + 1 만큼 Q 뒤에 본문", async () => {
  const doc = await open(await pagesBytes([["q 1 0 0 rg", "BT /F1 9 Tf"]]));
  const before = contentsOf(doc, 0);
  assert.equal(wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY"), true);
  const after = contentsOf(doc, 0);
  assert.equal(after.length, 4);
  assert.deepEqual(after.slice(1, 3), before);
  assert.equal(text(doc, after[0]), "q\n");
  assert.equal(text(doc, after[3]), "\nET\nQ\nQ\nBODY\n");
});

test("wrapAndAppend: 풀 수 없는 필터의 내용 → false 이고 아무것도 바꾸지 않는다", async () => {
  const doc = await open(await pagesBytes(["0 0 1 rg 0 0 50 50 re f"]));
  const leaf = doc.getPages()[0]!.node;
  const [ref] = contentsOf(doc, 0);
  (doc.context.lookup(ref as never) as PDFRawStream).dict.set(N("Filter"), N("NoSuchDecode"));
  const res = leaf.get(N("Resources"));
  const contents = leaf.get(N("Contents"));
  assert.equal(wrapAndAppend(doc.context, leaf, () => "BODY"), false);
  assert.equal(leaf.get(N("Resources")), res);
  assert.equal(leaf.get(N("Contents")), contents);
});

test("wrapAndAppend: 스트림 경계가 토큰 한가운데면 하나씩은 못 세고 이어 붙여 센다 — 원래 스트림 객체 그대로", async () => {
  const doc = await open(await pagesBytes([["/Span <</MCID ", "0 >>BDC q 0 0 1 rg 0 0 50 50 re f EMC"]]));
  const before = contentsOf(doc, 0);
  assert.equal(wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY"), true);
  const after = contentsOf(doc, 0);
  assert.deepEqual(after.slice(1, 3), before);
  assert.equal(text(doc, after[3]), "\nQ\nQ\nBODY\n"); // 닫지 않은 q 하나 + 우리 q
});

test("wrapAndAppend: 이어 붙여 센 내용의 짝 없는 Q 는 그 Q 가 든 스트림만 사본(제자리를 공백으로)", async () => {
  const second = "0 >>BDC EMC Q 0 0 1 rg 0 0 50 50 re f";
  const doc = await open(await pagesBytes([["/Span <</MCID ", second]]));
  const before = contentsOf(doc, 0);
  const firstBytes = rawOf(doc, before[0]!);
  assert.equal(wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY"), true);
  const after = contentsOf(doc, 0);
  assert.equal(after[1], before[0]);
  assert.deepEqual(rawOf(doc, after[1]!), firstBytes);
  assert.notEqual(after[2], before[1]);
  assert.equal(text(doc, after[2]), second.replace(" Q ", "   "));
  assert.equal(text(doc, after[3]), "\nQ\nBODY\n");
});

// ── 수정 1회차 C1: 열어 둔 표시 내용(BMC/BDC)·글자 개체(BT)·호환 구역(BX)을 열린 차례의 역순으로 닫는다 ──

/** 쪽 하나(내용 contents)를 감싼 꼬리 글. 감싸지 못하면 null */
async function tailOf(contents: string | readonly string[]): Promise<string | null> {
  const doc = await open(await pagesBytes([contents]));
  if (!wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY")) return null;
  const after = contentsOf(doc, 0);
  return text(doc, after[after.length - 1]);
}

test("C1: 꼬리가 닫는 것 — 열린 차례의 역순, 같은 종류는 가장 최근 것을 닫는다", async () => {
  const cases: [string | readonly string[], string][] = [
    ["/P <</MCID 0>> BDC /P <</MCID 1>> BDC 0 0 1 rg", "\nEMC\nEMC\nQ\nBODY\n"],
    ["/Artifact BMC", "\nEMC\nQ\nBODY\n"],
    ["q /OC /oc1 BDC", "\nEMC\nQ\nQ\nBODY\n"],
    ["/OC /oc1 BDC q", "\nQ\nEMC\nQ\nBODY\n"],
    ["q /OC /oc1 BDC Q", "\nEMC\nQ\nBODY\n"], // q 와 BDC 가 엇갈려 닫힘 — Q 는 q 를, 남은 것은 BDC
    ["/OC /oc1 BDC q EMC", "\nQ\nQ\nBODY\n"],
    ["BT /P <</MCID 0>> BDC", "\nEMC\nET\nQ\nBODY\n"],
    ["/P <</MCID 0>> BDC BT", "\nET\nEMC\nQ\nBODY\n"],
    ["q BT", "\nET\nQ\nQ\nBODY\n"], // 2단계와 같은 바이트
    ["BX q", "\nQ\nEX\nQ\nBODY\n"],
    ["/P <<>> BDC q /P <<>> BDC EMC", "\nQ\nEMC\nQ\nBODY\n"], // 같은 종류 둘 사이에 다른 종류 — EMC 는 안쪽 BDC 를 닫는다(재검토 M5)
    [["/Span <</MCID ", "0 >>BDC 0 0 1 rg"], "\nEMC\nQ\nBODY\n"], // 이어 붙여 센 길도 같다
    ["0 0 1 rg 0 0 50 50 re f 1 0 0", "\nQ\nBODY\n"], // 끝에 남은 피연산자 — 거절하지 않는다(PDF.js·poppler 가 버린다)
  ];
  for (const [contents, want] of cases) assert.equal(await tailOf(contents), want, JSON.stringify(contents));
});

test("C1: 짝 없는 EMC·ET·EX 는 덧붙인 내용에 닿지 않으므로 그대로 둔다(사본 없음)", async () => {
  const doc = await open(await pagesBytes(["EMC ET EX 0 0 1 rg 0 0 50 50 re f EMC"]));
  const before = contentsOf(doc, 0);
  assert.equal(wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY"), true);
  const after = contentsOf(doc, 0);
  assert.equal(after[1], before[0]);
  assert.equal(text(doc, after[2]), "\nQ\nBODY\n");
});

test("C1: 닫을 수 없는 꼴 — 인라인 그림·문자열·사전 한가운데에서 끝남 → false", async () => {
  assert.equal(await tailOf("q BI /W 1 /H 1 /CS /G /BPC 8 ID \u0000"), null);
  assert.equal(await tailOf("BT (abc"), null);
  assert.equal(await tailOf("/P <</MCID 0"), null);
});

// ── 수정 2회차 M1: 공백 없이 붙은 연산자 — PDF.js 렉서처럼 나눠 센다(앱의 그림이 PDF.js) ──

test("M1: 붙은 연산자 BDCq·qBT·ETQ·EMCQ 는 PDF.js 처럼 둘로 나눠 센다", async () => {
  const cases: [string, string][] = [
    ["/OC /oc1 BDCq 0 1 0 rg", "\nQ\nEMC\nQ\nBODY\n"],
    ["qBT /F1 9 Tf", "\nET\nQ\nQ\nBODY\n"],
    ["q BT ETQ", "\nQ\nBODY\n"],
    ["q /X BMC EMCQ", "\nQ\nBODY\n"],
    ["q/OC /oc1 BDC", "\nEMC\nQ\nQ\nBODY\n"],
    ["BXq", "\nQ\nEX\nQ\nBODY\n"],
    ["q xq", "\nQ\nQ\nBODY\n"], // 모르는 글자로 시작하면 PDF.js 도 끊지 않는다(xq 하나 — 모르는 연산자)
    ["q trueQ", "\nQ\nBODY\n"], // true 는 피연산자, 뒤 Q 가 q 를 닫는다
  ];
  for (const [contents, want] of cases) assert.equal(await tailOf(contents), want, contents);
});

test("M1: 붙은 낱말 안의 짝 없는 Q 는 그 한 글자만 지운 사본", async () => {
  const doc = await open(await pagesBytes(["BT ETQ 0 0 1 rg 0 0 50 50 re f"]));
  assert.equal(wrapAndAppend(doc.context, doc.getPages()[0]!.node, () => "BODY"), true);
  const after = contentsOf(doc, 0);
  assert.equal(text(doc, after[1]), "BT ET  0 0 1 rg 0 0 50 50 re f");
  assert.equal(text(doc, after[2]), "\nQ\nBODY\n");
});

test("M1: PDF.js 와 같게 셀 수 없는 붙은 꼴 — 끊긴 뒤가 숫자·인라인 그림 연산자 → false", async () => {
  assert.equal(await tailOf("q0 0 1 rg"), null);
  assert.equal(await tailOf("qBI /W 1 /H 1 /CS /G /BPC 8 ID \u0000 EI"), null);
  assert.equal(await tailOf("q BIq"), null);
});
