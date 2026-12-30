// 엔진 마무리(fix5 검토 Minor 2·3·4·5): 암호 문서 다시 쓰기의 문자열 우회(decrypted-strings.ts·encrypt-strings.ts)를 지키는 방어.
//  - Minor 2: 세대가 0 이 아닌 간접 문자열 객체(객체 스트림 밖에 놓인다)도 암호화해 저장한다.
//  - Minor 3: 같은 PDFString 인스턴스·같은 사전을 여러 객체 번호가 나눠 쓰거나 같은 문서를 두 번 저장해도, 객체마다 자기 열쇠로 한 번씩만
//    암호화한다(저장 시점 사본). 저장 뒤 메모리 문서는 평문 그대로다.
//  - Minor 4: 갈고리가 실제로 걸리지 않았으면(설치본 모양이 바뀜) 깨진 결과를 내지 않고 오류로 멈춘다 — 문자열이 하나도 없는 문서는 거짓 오류가 없다.
//  - Minor 5(M1): 푼 리터럴의 CR 은 탈출해 적는다(날 CR 은 읽는 쪽이 LF 로 바꾼다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFParser, PDFRawStream, PDFString, PDFStreamWriter, decodePDFRawStream, defaultDocumentSnapshot } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { escapeLiteral } from "./decrypted-strings.ts";
import { loadPdf } from "./load.ts";
import { saveRewrite } from "./rewrite-io.ts";
import { SHAPE_PASSWORD, SHARED_VALUES, securityFor, sharedShapesDoc } from "./test-support/crypt-shapes.ts";
import { contextStrings } from "./test-support/object-strings.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";
import type { StringDocAlgorithm } from "./test-support/string-crypt-docs.ts";

const ALGORITHMS: StringDocAlgorithm[] = ["AES-256", "AES-128", "RC4-128"];
const text = (o: PDFObject | undefined): string => Buffer.from((o as PDFString).asBytes()).toString("latin1");
const utf = (o: PDFObject | undefined): string => (o as PDFString).decodeText();

/** 저장본을 풀어 읽어 나눠 쓰던 값들이 모두 원래 값인지(객체마다 자기 열쇠로 한 번씩 암호화됐는지) */
async function assertSharedValues(label: string, bytes: Uint8Array): Promise<void> {
  const pdf = await loadPdf(bytes, SHAPE_PASSWORD);
  const ctx = pdf.context;
  const leaf = pdf.getPages()[0]?.node as PDFDict;
  for (const holder of [pdf.catalog, leaf]) {
    assert.equal(utf(holder.lookup(PDFName.of("A"))), SHARED_VALUES.shared, `${label}: 나눠 쓴 문자열`);
    assert.equal(utf(holder.lookup(PDFName.of("D"), PDFDict).get(PDFName.of("S"))), SHARED_VALUES.inDict, `${label}: 나눠 쓴 직접 사전`);
  }
  for (const key of ["S1", "S2"]) assert.equal(utf(ctx.lookup(pdf.catalog.get(PDFName.of(key)), PDFDict).get(PDFName.of("N"))), SHARED_VALUES.twin, `${label}: ${key}`);
  assert.equal(text(ctx.lookup(pdf.catalog.get(PDFName.of("G")))), SHARED_VALUES.gen1, `${label}: 세대 1 간접 문자열`);
  const content = ctx.lookup(leaf.get(PDFName.of("Contents")));
  assert.ok(content instanceof PDFRawStream, `${label}: 내용 스트림`);
  assert.equal(Buffer.from(decodePDFRawStream(content).decode()).toString("latin1"), SHARED_VALUES.content, `${label}: 내용 스트림`);
  assert.equal(utf(content.dict.get(PDFName.of("Note"))), SHARED_VALUES.inDict, `${label}: 스트림 사전 문자열`);
  assert.deepEqual((await pdfjsStrings(bytes, SHAPE_PASSWORD)).warnings, [], `${label}: PDF.js 경고(잘린 파일 등)`);
}

for (const algorithm of ALGORITHMS) {
  test(`${algorithm}: 나눠 쓰는 값·같은 사전 두 번호·세대 1 간접 문자열을 객체마다 한 번씩 암호화하고, 두 번 저장해도 같으며 메모리는 평문 그대로다`, async () => {
    const { doc } = await sharedShapesDoc(algorithm);
    const before = contextStrings(doc.context);
    const first = await saveRewrite(doc);
    assert.deepEqual(contextStrings(doc.context), before, "첫 저장 뒤 메모리 문서");
    const second = await saveRewrite(doc);
    assert.deepEqual(contextStrings(doc.context), before, "두 번째 저장 뒤 메모리 문서");
    await assertSharedValues("첫 저장", first);
    await assertSharedValues("두 번째 저장", second);
  });
}

test("문자열이 하나도 없는 암호 문서도 거짓 오류 없이 열고 저장한다", async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([100, 100]);
  doc.encrypt(securityFor("AES-256"));
  const input = await doc.save({ useObjectStreams: false, addDefaultPage: false });
  const opened = await loadPdf(input, SHAPE_PASSWORD);
  opened.encrypt(securityFor("AES-256")); // 풀어 연 문서는 암호 없이 저장되므로 build.ts 처럼 다시 건다
  const back = await loadPdf(await saveRewrite(opened), SHAPE_PASSWORD);
  assert.equal(back.context.isDecrypted, true);
  assert.equal(back.getPageCount(), 1);
});

test("푸는 읽기가 고친 파서를 거치지 않으면(설치본 모양이 바뀜) 암호 문서를 열지 않는다", async () => {
  const input = await (await sharedShapesDoc("AES-128")).doc.save({ addDefaultPage: false });
  await loadPdf(input, SHAPE_PASSWORD); // 갈고리를 먼저 건다
  const hooked = PDFParser.forBytesWithOptions;
  PDFParser.forBytesWithOptions = (...args: Parameters<typeof hooked>) => new PDFParser(...args);
  try {
    await assert.rejects(loadPdf(input, SHAPE_PASSWORD), (e: unknown) => (e as { code?: string }).code === "internal");
  } finally {
    PDFParser.forBytesWithOptions = hooked;
  }
  assert.equal((await loadPdf(input, SHAPE_PASSWORD)).context.isDecrypted, true, "되돌리면 다시 연다");
});

test("암호 저장이 문자열 암호화 단계를 거치지 않으면(writer 를 감싸지 못함) 저장을 멈춘다", async () => {
  const { doc } = await sharedShapesDoc("AES-256");
  await saveRewrite(doc); // 갈고리를 먼저 건다
  const hooked = PDFStreamWriter.forContext;
  // 감싸지 않은 다른 정적 함수로 writer 를 만든다(save 가 forContext 를 거치지 않게 바뀐 설치본 흉내)
  PDFStreamWriter.forContext = (ctx, objectsPerTick, encodeStreams, objectsPerStream) =>
    PDFStreamWriter.forContextWithSnapshot(ctx, objectsPerTick, defaultDocumentSnapshot, encodeStreams, objectsPerStream);
  try {
    await assert.rejects(saveRewrite(doc), (e: unknown) => (e as { code?: string }).code === "internal");
  } finally {
    PDFStreamWriter.forContext = hooked;
  }
  // 멈춘 저장의 문서는 버린다(pdf-lib 자신이 스트림을 제자리에서 암호화했다 — 엔진은 저장마다 새로 읽는다)
  await assertSharedValues("되돌린 뒤 새 문서 저장", await saveRewrite((await sharedShapesDoc("AES-256")).doc));
});

test("푼 리터럴의 탈출: \\ ( ) CR LF 를 탈출하고, 다시 읽으면 같은 바이트(날 CR·LF 가 없다)", () => {
  const raw = "a\rb\nc\r\nd(e)f\\g\\053h";
  const escaped = escapeLiteral(raw);
  assert.equal(/[\r\n]/.test(escaped), false);
  assert.equal(Buffer.from(PDFString.of(escaped).asBytes()).toString("latin1"), raw);
});
