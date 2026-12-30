import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDocument, PDFName, PDFNull, PDFNumber, PDFPageLeaf, PDFRef, degrees } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { openDocument } from "./open.ts";
import { MAX_PARENT_STEPS } from "./page-geometry.ts";
import { EngineError } from "./errors.ts";
import type { EngineErrorCode } from "./errors.ts";
import { loadPdf } from "./load.ts";
import { readEncryptionInfo } from "./encryption.ts";
import { encryptFixture, readFixture } from "./test-support/fixtures.ts";

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

async function rejectsWith(p: Promise<unknown>, code: EngineErrorCode): Promise<void> {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof EngineError, `EngineError 가 아님: ${String(e)}`);
    assert.equal(e.code, code);
    return true;
  });
}

test("openDocument: 일반 문서의 쪽 수·상자·회전·userUnit", async () => {
  // pdfinfo -box: Pages 1, MediaBox = CropBox = 0.00 0.00 595.30 841.89, Page rot 0.
  // 파일의 /MediaBox 는 [0 0 595.303937007874 841.889763779528] 이다.
  const doc = await openDocument(readFixture("ko-nanumgothic.pdf"));
  assert.equal(doc.pages.length, 1);
  assert.deepEqual(doc.pages[0], { box: [0, 0, 595.303937007874, 841.889763779528], rotation: 0, userUnit: 1 });
  assert.equal(doc.encryption, null);
  assert.equal(doc.openPassword, null);

  // pdfinfo -box: MediaBox = CropBox = 0.00 0.00 594.96 841.92
  const chrome = await openDocument(readFixture("ko-chrome-nanumgothic.pdf"));
  assert.equal(chrome.pages.length, 1);
  const box = chrome.pages[0]?.box;
  assert.ok(box);
  assert.deepEqual(box.map((v) => Math.round(v * 100) / 100), [0, 0, 594.96, 841.92]);
});

test("openDocument: 원본 바이트를 그대로 들고 있다", async () => {
  const bytes = readFixture("en-times.pdf");
  const copy = bytes.slice();
  const doc = await openDocument(bytes);
  assert.deepEqual(doc.original, copy);
});

test("openDocument: 열기 암호 문서", async () => {
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  await rejectsWith(openDocument(bytes), "password-required");
  await rejectsWith(openDocument(bytes, ""), "password-required");
  await rejectsWith(openDocument(bytes, "wrong"), "password-incorrect");
  const doc = await openDocument(bytes, "test1234");
  assert.equal(doc.openPassword, "test1234");
  assert.equal(doc.encryption?.hasOpenPassword, true);
  assert.equal(doc.pages.length, 1);
});

test("openDocument: 편집 제한 문서는 암호 없이 열린다", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic-restricted.pdf"));
  assert.equal(doc.openPassword, null);
  assert.equal(doc.encryption?.canModify, false);
  assert.equal(doc.encryption?.hasOpenPassword, false);
  // 권한 암호를 넣어도 열기 암호로 다루지 않는다(결과에 없던 열기 암호가 생기면 안 된다)
  const withOwner = await openDocument(readFixture("ko-nanumgothic-restricted.pdf"), "owner1234");
  assert.equal(withOwner.openPassword, null);
});

test("openDocument: PDF 가 아닌 입력과 깨진 입력", async () => {
  await rejectsWith(openDocument(new TextEncoder().encode("그냥 글자 파일입니다\n")), "not-pdf");
  await rejectsWith(openDocument(new Uint8Array(0)), "not-pdf");
  await rejectsWith(openDocument(new TextEncoder().encode("%PDF-1.7\n garbage")), "damaged");
});

test("openDocument: 뒤 절반을 잘라 낸 PDF", async () => {
  const bytes = readFixture("ko-nanumgothic.pdf");
  const half = bytes.slice(0, Math.floor(bytes.length / 2));
  // 계획은 "damaged 또는 열림" 을 허용했다. 실제로 확인한 결과 이 fixture 는 쪽 트리가 뒤쪽에 있어 damaged 다.
  await rejectsWith(openDocument(half), "damaged");
});

test("openDocument: 암호는 받아들였는데 첫 쪽 내용이 풀리지 않으면 undecryptable", async () => {
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  // 첫 쪽 내용 스트림의 데이터 가운데를 망가뜨린다(암호 사전·교차 참조는 그대로)
  const pdf = await PDFDocument.load(bytes, { password: "test1234", updateMetadata: false });
  const contents = pdf.getPage(0).node.get(PDFName.of("Contents"));
  const ref = contents instanceof PDFArray ? contents.get(0) : contents;
  assert.ok(ref instanceof PDFRef);
  const text = new TextDecoder("latin1").decode(bytes);
  const head = new RegExp(`(?:^|\\D)${ref.objectNumber} ${ref.generationNumber} obj`).exec(text);
  assert.ok(head);
  const dataStart = text.indexOf("stream", head.index) + "stream".length + 1;
  const broken = bytes.slice();
  for (let i = 2; i < 40; i++) broken[dataStart + i] = (broken[dataStart + i] ?? 0) ^ 0x5a;
  await rejectsWith(openDocument(broken, "test1234"), "undecryptable");
});

// 화면의 PDF.js 가 쓰는 page.view·rotate·userUnit 과 같아야 한다(좌표 변환의 기준이 같도록)
test("openDocument: 쪽 상자·회전·userUnit 이 PDF.js 와 같다", async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const arr = (...n: number[]) => ctx.obj(n);
  // 1) CropBox 가 MediaBox 밖으로 나간 쪽
  doc.addPage([200, 300]).node.set(PDFName.of("CropBox"), arr(-50, 100, 150, 500));
  // 2) CropBox 좌표가 뒤집힌 쪽
  doc.addPage([200, 300]).node.set(PDFName.of("CropBox"), arr(180, 250, 20, 30));
  // 3) 회전 90 쪽
  doc.addPage([200, 300]).setRotation(degrees(90));
  // 4) /UserUnit 2 쪽
  doc.addPage([200, 300]).node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
  // 5) 쪽 트리에서 MediaBox·Rotate 를 상속받는 쪽
  const inherit = doc.addPage([200, 300]);
  inherit.node.delete(PDFName.of("MediaBox"));
  inherit.node.delete(PDFName.of("Rotate"));
  const root = doc.catalog.Pages();
  root.set(PDFName.of("MediaBox"), arr(10, 20, 410, 620));
  root.set(PDFName.of("Rotate"), PDFNumber.of(-90));
  // 6) CropBox 와 MediaBox 가 겹치지 않는 쪽(PDF.js 는 MediaBox 를 쓴다)
  doc.addPage([200, 300]).node.set(PDFName.of("CropBox"), arr(500, 500, 600, 600));
  // 7) 넓이가 0 인 MediaBox(PDF.js 는 Letter 크기로 본다)와 450도 회전
  const zero = doc.addPage([200, 300]);
  zero.node.set(PDFName.of("MediaBox"), arr(0, 0, 0, 300));
  zero.node.set(PDFName.of("Rotate"), PDFNumber.of(450));
  // 8) 90 의 배수가 아닌 회전(PDF.js 는 0 으로 본다)
  doc.addPage([200, 300]).node.set(PDFName.of("Rotate"), PDFNumber.of(45));
  // 9~12) 키는 있으나 값이 null·없는 객체 참조: PDF.js 는 부모 값으로 올라가지 않고 거기서 멈춘다(Letter·회전 0)
  const own = (f: (node: PDFPageLeaf) => void) => {
    const p = doc.addPage([200, 300]);
    p.node.delete(PDFName.of("MediaBox"));
    f(p.node);
  };
  own((n) => n.set(PDFName.of("MediaBox"), PDFNull));
  own((n) => n.set(PDFName.of("MediaBox"), PDFRef.of(9999, 0)));
  own((n) => n.set(PDFName.of("Rotate"), PDFNull));
  own((n) => n.set(PDFName.of("Rotate"), PDFRef.of(9998, 0)));
  const bytes = await doc.save();

  const opened = await openDocument(bytes);
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const pdfjs = await task.promise;
  try {
    assert.equal(opened.pages.length, pdfjs.numPages);
    for (let i = 1; i <= pdfjs.numPages; i++) {
      const page = await pdfjs.getPage(i);
      assert.deepEqual(opened.pages[i - 1], {
        box: [...page.view], rotation: page.rotate, userUnit: page.userUnit,
      }, `쪽 ${i}`);
    }
  } finally {
    await task.destroy();
  }
});

test("암호 상태가 불확실하면 멈춘다: 교차 참조 스트림 암호 문서의 startxref 가 틀림", async () => {
  // 검토 재현: pdf-lib 로 AES-256 을 건 문서(교차 참조 스트림)에서 startxref 값만 7 로 바꾼다.
  // pdf-lib 는 트레일러를 못 찾아 암호 문서로 보지 않고 연다. 그대로 두면 암호문 스트림을 평문으로 다시 쓴다.
  const aes = await encryptFixture("en-times.pdf", { userPassword: "u", ownerPassword: "o" });
  const text = latin1(aes);
  const bad = toBytes(`${text.slice(0, text.lastIndexOf("startxref"))}startxref\n7\n%%EOF\n`);
  // 마지막 /Type /XRef 사전을 대체 후보로 보아 암호 사전을 찾는다
  const info = await readEncryptionInfo(bad);
  assert.equal(info?.method, "aes-256");
  assert.equal(info?.hasOpenPassword, true);
  // 우리는 암호 문서로 읽었는데 pdf-lib 는 풀지 않은 채 열었다 → 열기를 멈춘다
  await rejectsWith(openDocument(bad), "undecryptable");
  await rejectsWith(openDocument(bad, "u"), "undecryptable");
});

test("암호 상태가 불확실하면 멈춘다: 마지막 트레일러에 /Encrypt 가 없는 증분 갱신", async () => {
  // 우리 읽기(마지막 트레일러 기준)는 암호 사전을 못 찾지만 파일에는 /Encrypt 가 있다
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  let text = latin1(bytes);
  const prev = /startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf("startxref")))?.[1];
  assert.ok(prev);
  const objAt = text.length + 1;
  text += "\n16 0 obj\n<< >>\nendobj\n";
  const xrefAt = text.length;
  text += `xref\n16 1\n${String(objAt).padStart(10, "0")} 00000 n \ntrailer\n<< /Size 17 /Root 13 0 R /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  const appended = toBytes(text);
  assert.equal(await readEncryptionInfo(appended), null);
  // 사전을 못 찾았으므로 "암호는 맞지만 풀 수 없음"이 아니라 "암호 정보를 확인하지 못함"이다(최종 검토 F1)
  await rejectsWith(openDocument(appended, "test1234"), "encryption-unverified");
  await rejectsWith(openDocument(appended), "encryption-unverified");

  // 주석·스트림 본문에 /Encrypt 를 더해도 앞 트레일러의 진짜 키로 멈춘다(문자열·이름 꾸밈까지는 encrypt-safety.test.ts)
  const decorated = toBytes(`${text}% see /Encrypt 5 0 R\n99 0 obj\n<< /Length 15 >>\nstream\n/Encrypt 5 0 R\nendstream\nendobj\n`);
  await rejectsWith(openDocument(decorated, "test1234"), "encryption-unverified");
});

test("평문 문서의 주석·스트림 본문에 /Encrypt 글자가 있어도 편집할 수 있게 열린다(최종 검토 F1)", async () => {
  // 바이트 그대로 잇는다(TextDecoder 의 "latin1" 은 windows-1252 라 0x80~0x9F 를 바꿔 글자로 되돌리면 압축 스트림이 깨진다)
  const plain = readFixture("ko-nanumgothic.pdf");
  const withTail = (tail: string) => new Uint8Array([...plain, ...toBytes(`\n${tail}`)]);
  for (const tail of ["% see /Encrypt 5 0 R\n", "99 0 obj\n<< /Length 15 >>\nstream\n/Encrypt 5 0 R\nendstream\nendobj\n"]) {
    const doc = await openDocument(withTail(tail));
    assert.equal(doc.encryption, null);
    assert.equal(doc.pages.length, 1);
  }
  // 줄 가운데(문자열 안일 수 있음)의 /Encrypt 는 여전히 확인하지 못한 것으로 보고 멈춘다
  await rejectsWith(openDocument(withTail("99 0 obj\n(a%b) /Encrypt 5 0 R\nendobj\n")), "encryption-unverified");
});

test("undecryptable 분류: pdf-lib 가 암호 문서로 알아본 것을 암호 없이 열 때, 알 수 없는 방식(V 9)", async () => {
  // 반대 방향 안전망: 암호 문서를 암호 없이(password undefined) 열면 pdf-lib 가 EncryptedPDFError 를 던진다
  await rejectsWith(loadPdf(readFixture("ko-nanumgothic-open.pdf"), undefined), "undecryptable");
  // /V 2 → /V 9: pdf-lib 가 "unsupported encryption algorithm" 을 던진다
  const text = latin1(readFixture("ko-nanumgothic-open.pdf"));
  assert.ok(text.includes("/V 2/"));
  const v9 = toBytes(text.replace("/V 2/", "/V 9/"));
  const info = await readEncryptionInfo(v9);
  assert.equal(info?.method, "unknown");
  await rejectsWith(openDocument(v9, "test1234"), "undecryptable");
});

test("쪽 트리 상속 조회에 단계 상한이 있다: 너무 깊은 /Parent 사슬은 damaged(최종 검토 F13, scan-detect 와 같은 상한)", async () => {
  const build = async (depth: number) => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const ctx = doc.context;
    const page = doc.addPage([200, 300]);
    page.node.delete(PDFName.of("MediaBox"));
    const root = doc.catalog.Pages();
    root.set(PDFName.of("MediaBox"), ctx.obj([0, 0, 400, 600]));
    // 쪽 → 중간 사전 depth 개 → 쪽 트리 뿌리. MediaBox 는 뿌리에만 있다
    let parent = ctx.register(root);
    for (let i = 0; i < depth; i++) parent = ctx.register(ctx.obj({ Parent: parent }));
    page.node.set(PDFName.of("Parent"), parent);
    return doc.save({ useObjectStreams: false });
  };
  const shallow = await openDocument(await build(MAX_PARENT_STEPS - 2));
  assert.deepEqual(shallow.pages[0]?.box, [0, 0, 400, 600]);
  await rejectsWith(openDocument(await build(MAX_PARENT_STEPS + 10)), "damaged");
});
