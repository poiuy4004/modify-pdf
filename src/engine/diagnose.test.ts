import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { PdfLiteral } from "./test-support/synthetic-pdf.ts";
import { diagnose } from "./diagnose.ts";
import { openDocument } from "./open.ts";
import { hasRestrictions } from "./encryption.ts";
import { encryptFixture, readFixture } from "./test-support/fixtures.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

type FieldSpec = Record<string, PdfLiteral>;

/** 정확한 값을 단언할 때 마감을 사실상 끈다(느린 PC 에서 흔들리지 않게) */
const NO_DEADLINE = { timeLimitMs: 1e9 } as const;

/** AcroForm 에 저수준으로 필드를 넣고 저장한 뒤 엔진으로 연다 */
async function openWithFields(fields: (doc: PDFDocument) => FieldSpec[]) {
  const doc = await buildSynthetic({ pages: [{ content: "BT (a) Tj ET" }] });
  const ctx = doc.context;
  const refs = fields(doc).map((f) => ctx.register(ctx.obj(f)));
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: refs }));
  return openDocument(await doc.save({ useObjectStreams: false }));
}

const sigValue = (doc: PDFDocument): PDFDict =>
  doc.context.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", Contents: PDFString.of("") });

test("diagnose: 서명 필드가 없는 문서", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic.pdf"));
  const d = diagnose(doc, NO_DEADLINE);
  assert.equal(d.signatureCount, 0);
  assert.equal(d.restricted, false);
  assert.equal(d.encryptedWithOpenPassword, false);
  assert.deepEqual(d.oversize, { pages: false, bytes: false });
  assert.equal(d.scan?.total, 1);
  assert.equal(d.scan?.noText, 0);
});

test("diagnose: /FT /Sig 이고 /V 가 있는 필드는 서명 1", async () => {
  const doc = await openWithFields((pdf) => [{ FT: "Sig", T: PDFString.of("sig1"), V: sigValue(pdf) }]);
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 1);
});

test("diagnose: 값이 없는 서명 칸, 서명이 아닌 필드, /V 가 사전이 아닌 필드는 세지 않는다", async () => {
  const doc = await openWithFields((pdf) => [
    { FT: "Sig", T: PDFString.of("empty") },
    { FT: "Tx", T: PDFString.of("text"), V: PDFString.of("hello") },
    { FT: "Sig", T: PDFString.of("bad"), V: PDFString.of("not a dict") },
    { FT: "Sig", T: PDFString.of("ok"), V: sigValue(pdf) },
  ]);
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 1);
});

test("diagnose: 부모의 /FT 를 물려받는 필드, 위젯 자식이 여럿이어도 한 번만 센다", async () => {
  const doc = await openWithFields((pdf) => {
    const ctx = pdf.context;
    const w1 = ctx.register(ctx.obj({ Subtype: "Widget" }));
    const w2 = ctx.register(ctx.obj({ Subtype: "Widget" }));
    const leaf = ctx.register(ctx.obj({ T: PDFString.of("leaf"), V: sigValue(pdf), Kids: [w1, w2] }));
    return [{ FT: "Sig", T: PDFString.of("parent"), Kids: [leaf] }];
  });
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 1);
});

test("diagnose: 필드 트리가 순환해도 멈춘다(순환 안의 필드는 세지 않아도 된다)", async () => {
  const doc = await openWithFields((pdf) => {
    const ctx = pdf.context;
    const a = ctx.nextRef();
    const b = ctx.nextRef();
    ctx.assign(a, ctx.obj({ FT: "Sig", T: PDFString.of("a"), Kids: [b] }));
    ctx.assign(b, ctx.obj({ T: PDFString.of("b"), Kids: [a], V: sigValue(pdf) }));
    return [{ FT: "Sig", T: PDFString.of("root"), Kids: [a] }];
  });
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 0);
});

test("diagnose: AcroForm 이 없거나 Fields 가 비면 0", async () => {
  assert.equal(diagnose(await openWithFields(() => []), NO_DEADLINE).signatureCount, 0);
});

test("diagnose: 편집 제한 문서", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic-restricted.pdf"));
  const d = diagnose(doc, NO_DEADLINE);
  assert.equal(d.restricted, true);
  assert.equal(d.encryptedWithOpenPassword, false);
});

test("diagnose: 열기 암호 문서 fixture 는 열기 암호 true", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic-open.pdf"), "test1234");
  const d = diagnose(doc, NO_DEADLINE);
  assert.equal(d.encryptedWithOpenPassword, true);
  assert.equal(d.scan?.total, 1);
  assert.equal(d.restricted, hasRestrictions(doc.encryption as NonNullable<typeof doc.encryption>));
});

test("diagnose: 열기 암호만 걸고 권한은 전부 허용한 문서는 restricted false", async () => {
  const bytes = await encryptFixture("ko-nanumgothic.pdf", {
    userPassword: "pw1234",
    ownerPassword: "pw1234",
    algorithm: "AES-256",
    permissions: {
      printing: "highResolution", modifying: true, copying: true, annotating: true,
      fillingForms: true, contentAccessibility: true, documentAssembly: true,
    },
  });
  const d = diagnose(await openDocument(bytes, "pw1234"), NO_DEADLINE);
  assert.equal(d.encryptedWithOpenPassword, true);
  assert.equal(d.restricted, false);
  assert.ok(d.scan?.noText === 0);
});

test("diagnose: 100쪽·50MB 초과 표시와 스캔 요약", async () => {
  const pages = Array.from({ length: 101 }, () => ({ content: "" }));
  const doc = await openDocument(await (await buildSynthetic({ pages })).save({ useObjectStreams: false }));
  const d = diagnose(doc, NO_DEADLINE);
  assert.deepEqual(d.oversize, { pages: true, bytes: false });
  assert.equal(d.scan?.sampled, 100);
  assert.equal(d.scan?.total, 101);
  assert.equal(d.scan?.noText, 100);
  // 바이트 초과는 크기만 보므로 원본 바이트 길이를 부풀린 문서 객체로 시험한다
  const big = { ...doc, original: { length: 50 * 1024 * 1024 + 1 } as Uint8Array };
  assert.deepEqual(diagnose(big, NO_DEADLINE).oversize, { pages: true, bytes: true });
});

/** 검토 재현: 양식 구조의 형식이 어긋난 문서 4가지. 서명 세기만 실패하고 나머지 진단은 남는다 */
async function openWithBrokenForm(setup: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic({ pages: [{ content: "BT (a) Tj ET" }, { content: "" }] });
  setup(doc);
  return openDocument(await doc.save({ useObjectStreams: false }));
}

const BROKEN_FORMS: [string, (doc: PDFDocument) => void][] = [
  ["AcroForm 이 숫자", (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj(7))],
  ["Fields 가 사전", (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: {} }))],
  [
    "FT 가 문자열",
    (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: [d.context.register(d.context.obj({ FT: PDFString.of("Sig"), T: PDFString.of("x") }))] })),
  ],
  [
    "Kids 가 숫자",
    (d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj({ Fields: [d.context.register(d.context.obj({ FT: "Sig", T: PDFString.of("x"), Kids: 3 }))] })),
  ],
];

for (const [label, setup] of BROKEN_FORMS) {
  test(`diagnose: ${label} 이어도 진단 전체가 죽지 않고 서명 수만 null`, async (t) => {
    t.mock.method(console, "warn", () => {});
    const d = diagnose(await openWithBrokenForm(setup), NO_DEADLINE);
    assert.equal(d.signatureCount, null);
    // 다른 부분은 그대로: 스캔(글자 있는 쪽 1, 빈 쪽 1)·제한·크기
    assert.deepEqual(d.scan, { sampled: 2, noText: 1, invisibleOnly: 0, unknown: 0, total: 2 });
    assert.equal(d.restricted, false);
    assert.deepEqual(d.oversize, { pages: false, bytes: false });
  });
}

test("diagnose: 정상 fixture 에서는 scan·signatureCount 가 null 이 아니고 경고도 없다", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  for (const name of ["ko-nanumgothic.pdf", "en-times.pdf", "ko-chrome-nanumgothic.pdf"]) {
    const d = diagnose(await openDocument(readFixture(name)));
    assert.notEqual(d.scan, null, name);
    assert.notEqual(d.signatureCount, null, name);
  }
  assert.equal(warn.mock.callCount(), 0);
  const d = diagnose(await openDocument(readFixture("ko-nanumgothic.pdf")), NO_DEADLINE);
  assert.equal(d.signatureCount, 0);
  assert.equal("incomplete" in d, false);
});

test("diagnose: 스캔이 실패해도 서명·제한·크기는 남는다(scan 은 null)", async (t) => {
  t.mock.method(console, "warn", () => {});
  const real = await openWithFields((pdf) => [{ FT: "Sig", T: PDFString.of("s"), V: sigValue(pdf) }]);
  // 쪽 수를 실제보다 크게 속여 summarizeScan 안의 쪽 조회를 실패시킨다
  const fake = { ...real, pages: [...real.pages, ...real.pages] };
  const d = diagnose(fake, NO_DEADLINE);
  assert.equal(d.scan, null);
  assert.equal(d.signatureCount, 1);
  assert.deepEqual(d.oversize, { pages: false, bytes: false });
});

test("diagnose: 필드 트리가 깊이 한도를 넘으면 0 이 아니라 null", async (t) => {
  t.mock.method(console, "warn", () => {});
  const doc = await openWithFields((pdf) => {
    const ctx = pdf.context;
    let child = ctx.register(ctx.obj({ FT: "Sig", T: PDFString.of("leaf"), V: sigValue(pdf) }));
    for (let i = 0; i < 40; i++) child = ctx.register(ctx.obj({ T: PDFString.of(`n${i}`), Kids: [child] }));
    return [{ T: PDFString.of("root"), Kids: [child] }];
  });
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, null);
});

test("diagnose: 깊이 한도 안(깊이 10)의 서명은 센다", async () => {
  const doc = await openWithFields((pdf) => {
    const ctx = pdf.context;
    let child = ctx.register(ctx.obj({ FT: "Sig", T: PDFString.of("leaf"), V: sigValue(pdf) }));
    for (let i = 0; i < 10; i++) child = ctx.register(ctx.obj({ T: PDFString.of(`n${i}`), Kids: [child] }));
    return [{ T: PDFString.of("root"), Kids: [child] }];
  });
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 1);
});

test("diagnose: 삼킨 예외는 부분 이름과 예외 이름만 console.warn 으로 남긴다", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const doc = await openWithBrokenForm((d) => d.catalog.set(PDFName.of("AcroForm"), d.context.obj(7)));
  diagnose(doc, NO_DEADLINE);
  assert.equal(warn.mock.callCount(), 1);
  const message = String(warn.mock.calls[0]?.arguments[0]);
  assert.match(message, /signatures/);
  assert.match(message, /FormStructureError/);
});

test("diagnose: 스캔 시계 옵션을 넘기면 마감이 적용된다", async () => {
  let t = 0;
  const doc = await openDocument(await (await buildSynthetic({ pages: Array.from({ length: 10 }, () => ({ content: "q Q ".repeat(10_000) })) })).save({ useObjectStreams: false }));
  const d = diagnose(doc, { now: () => ++t, timeLimitMs: 10 });
  assert.ok((d.scan?.unknown ?? 0) > 0);
});

/** 필드 fields 개가 참조 refs 개짜리 /Kids 배열(간접 객체 하나)을 공유하는 문서 */
async function openWithSharedKids(fields: number, refs: number) {
  return openWithFields((pdf) => {
    const ctx = pdf.context;
    const widget = ctx.register(ctx.obj({ Subtype: "Widget" }));
    const kids = ctx.register(ctx.obj(Array.from({ length: refs }, () => widget)));
    return Array.from({ length: fields }, (_, i) => ({ FT: "Sig", T: PDFString.of(`f${i}`), V: sigValue(pdf), Kids: kids }));
  });
}

test("diagnose: 여러 필드가 긴 /Kids 배열을 공유하면 훑는 항목 수 합에 상한이 걸려 null(검토 N11)", async (t) => {
  t.mock.method(console, "warn", () => {});
  // 노드는 11개뿐이지만 훑는 항목은 10 × 20만 = 200만
  assert.equal(diagnose(await openWithSharedKids(10, 200_000), NO_DEADLINE).signatureCount, null);
  // 상한 안(5 × 10만 = 50만)은 센다
  assert.equal(diagnose(await openWithSharedKids(5, 100_000), NO_DEADLINE).signatureCount, 5);
});

test("diagnose: 스캔과 서명 세기가 하나의 마감을 나눠 쓴다(마감이 지나면 서명 수도 null)", async (t) => {
  t.mock.method(console, "warn", () => {});
  const doc = await openWithFields((pdf) => [{ FT: "Sig", T: PDFString.of("s"), V: sigValue(pdf) }]);
  // 마감을 만든 직후부터 시계가 한참 뒤로 간다
  let first = true;
  const now = () => (first ? ((first = false), 0) : 1e12);
  const d = diagnose(doc, { now, timeLimitMs: 1000 });
  assert.equal(d.signatureCount, null);
  assert.deepEqual(d.scan, { sampled: 1, noText: 0, invisibleOnly: 0, unknown: 1, total: 1 });
  // 제한·크기는 마감과 무관
  assert.equal(d.restricted, false);
  assert.deepEqual(diagnose(doc, NO_DEADLINE).signatureCount, 1);
});

test("diagnose: 필드 노드가 많으면 서명 세기 중에도 시계를 본다", async (t) => {
  t.mock.method(console, "warn", () => {});
  const doc = await openWithFields((pdf) => {
    const ctx = pdf.context;
    return Array.from({ length: 20_000 }, (_, i) => ({ FT: "Tx", T: PDFString.of(`t${i}`), Kids: [ctx.register(ctx.obj({ Subtype: "Widget" }))] }));
  });
  let t0 = 0;
  // 부를 때마다 1 씩 가는 시계: 수천 항목마다 보면 마감(수십 번 뒤)에 걸린다
  assert.equal(diagnose(doc, { now: () => ++t0, timeLimitMs: 5 }).signatureCount, null);
  assert.equal(diagnose(doc, NO_DEADLINE).signatureCount, 0);
});
