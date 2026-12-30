// 과제 2b 재검토(I1·I2) 반영: 다시 쓰기 읽기(reopenForRewrite)가 읽지 못한 객체를 null 로 바꾸고, 결과에서 닿지 않는 객체를 버리고,
// 선형화 표시를 지운다 — 그래서 정규화본(화면)과 저장본을 PDF.js·poppler 가 같은 글자로 읽는다. 무효가 된 객체 스트림 안쪽을
// 문서가 쓰면(미정의 참조) 보기 전용이다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import { buildDocument } from "./build.ts";
import { EngineError } from "./errors.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import { createSession } from "./session.ts";
import { pageText } from "./test-support/build-check.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { invalidObjectDoc, parserGapDoc } from "./test-support/parser-gaps.ts";
import { pdfjsPages } from "./test-support/pdfjs-view.ts";
import {
  RG_EVIL, RG_PASSWORD, RG_REAL, linearizedDoc, linearizedEncryptedDoc, objectStreamInnerDoc, recoveryDoc,
} from "./test-support/rewrite-gaps.ts";
import type { LinearizedMode } from "./test-support/rewrite-gaps.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

async function saved(doc: OpenedDocument): Promise<Uint8Array> {
  const state = createDocState({ id: "s", name: "x.pdf", byteLength: doc.original.length, pageCount: doc.pages.length });
  return (await buildDocument(new Map([["s", doc]]), state, { forceRewrite: true, now: NOW })).bytes;
}

/**
 * /L 이 정규화본 길이와 같아지도록 맞춘 입력(검토자의 방법 — 정규화는 결정적이다). 고친 뒤에는 선형화 사전이 사라져 길이가
 * 맞지 않을 수 있다(그래도 아래 단언은 같다). 맞춘 입력·열린 문서·정규화본을 돌려준다.
 */
async function fitted(make: (length: number) => Uint8Array | Promise<Uint8Array>, password?: string) {
  let length = 1000;
  let orig = await make(length);
  let doc = await openDocument(orig, password);
  let normalized = await normalizeDocument(doc, { now: NOW });
  for (let i = 0; i < 8 && normalized.length !== length; i++) {
    length = normalized.length;
    orig = await make(length);
    doc = await openDocument(orig, password);
    normalized = await normalizeDocument(doc, { now: NOW });
  }
  return { orig, doc, normalized };
}

/** 정규화본 안에 선형화 사전이 남지 않았다 */
async function noLinearized(bytes: Uint8Array): Promise<void> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFRawStream ? obj.dict : obj;
    if (dict instanceof PDFDict) assert.equal(dict.get(PDFName.of("Linearized")), undefined, ref.tag);
  }
}

for (const mode of ["orphan", "invalid", "info"] as const satisfies readonly LinearizedMode[]) {
  test(`선형화 사전(${mode}): 정규화본·저장본을 PDF.js·poppler 가 모두 원본 쪽으로 읽고, 둘은 바이트까지 같다`, async () => {
    const { normalized, doc } = await fitted((length) => linearizedDoc(mode, length));
    assert.deepEqual((await pdfjsPages(normalized)).map((p) => p.text), [RG_REAL]);
    assert.equal(pageText(normalized, 1), RG_REAL);
    assert.deepEqual(await saved(doc), normalized);
    await noLinearized(normalized);
  });
}

test("선형화 사전 + 열기 암호: 화면용 정규화본(암호 없음) = 저장본(암호로 풀어) — PDF.js·poppler 글자", async () => {
  const { normalized, doc } = await fitted(linearizedEncryptedDoc, RG_PASSWORD);
  const out = await saved(doc);
  const screen = await pdfjsPages(normalized);
  assert.deepEqual(screen.map((p) => p.text), [RG_REAL]);
  assert.deepEqual(await pdfjsPages(out, RG_PASSWORD), screen);
  assert.equal(pageText(out, 1, RG_PASSWORD), pageText(normalized, 1));
});

for (const variant of ["invalid", "stream"] as const) {
  test(`닿지 않는 객체의 날바이트 속 가짜 정의(${variant}): 정규화본·저장본에 실리지 않고 두 뷰어가 원본 쪽을 읽는다`, async () => {
    const { normalized, doc } = await fitted((length) => recoveryDoc(variant, length));
    assert.deepEqual((await pdfjsPages(normalized)).map((p) => p.text), [RG_REAL]);
    assert.equal(pageText(normalized, 1), RG_REAL);
    const out = await saved(doc);
    for (const bytes of [normalized, out]) assert.equal(await appearsAnywhere(bytes, RG_EVIL), false);
  });
}

test("읽지 못한 객체는 null 로 바뀌어 날바이트가 결과에 없다: 고아(버려짐)·쪽의 주석(닿음 — 열림, 개수를 알림)", async () => {
  const orphan = await openDocument(await invalidObjectDoc("orphan"));
  assert.equal(orphan.droppedObjects, 0);
  const annot = await openDocument(await invalidObjectDoc("annot"));
  assert.equal(annot.droppedObjects, 1);
  for (const doc of [orphan, annot]) {
    const normalized = await normalizeDocument(doc, { now: NOW });
    assert.deepEqual(await saved(doc), normalized, "정규화본 = 저장본");
    assert.equal(await appearsAnywhere(normalized, "/Foo bar"), false);
    assert.equal(await appearsAnywhere(normalized, "a.example/x(y"), false, "깨진 링크 주석의 날바이트");
    const screen = await pdfjsPages(normalized);
    assert.deepEqual(screen.map((p) => [p.text, p.annotations]), [["REAL TEXT", 0]]);
  }
});

test("R10(쓰는 내용 스트림을 읽지 못함)은 보기 전용(structure-mismatch) — 열면 화면·저장에서 쪽 내용이 조용히 사라진다", async () => {
  await assert.rejects(openDocument(await parserGapDoc("R10")), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch");
});

test("무효가 된 객체 스트림 안쪽을 문서가 쓰면(미정의 참조) structure-mismatch — 바탕 열기와 끼워 넣기 모두", async () => {
  const bytes = objectStreamInnerDoc();
  await assert.rejects(openDocument(bytes), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch" && /없는 객체/.test(e.message));
  const session = createSession({ onInternalError: () => undefined });
  const ok = await session.handle({ id: 1, type: "open", sourceId: "a", bytes: (await invalidObjectDoc("orphan")).slice().buffer as ArrayBuffer });
  assert.ok(ok.response.ok);
  const added = await session.handle({ id: 2, type: "add-source", sourceId: "b", bytes: bytes.slice().buffer as ArrayBuffer });
  assert.ok(!added.response.ok && added.response.error.code === "structure-mismatch");
});

test("열기 결과(OpenResult)는 null 로 바꾼 닿는 무효 객체 수를 droppedObjects 로 싣는다(없으면 싣지 않는다)", async () => {
  const session = createSession({ onInternalError: () => undefined });
  const open = async (id: number, bytes: Uint8Array) => {
    const reply = await session.handle({ id, type: "open", sourceId: `s${id}`, bytes: bytes.slice().buffer as ArrayBuffer });
    assert.ok(reply.response.ok && reply.response.type === "open");
    return reply.response.result;
  };
  assert.equal((await open(1, await invalidObjectDoc("annot"))).droppedObjects, 1);
  assert.equal("droppedObjects" in (await open(2, await invalidObjectDoc("orphan"))), false);
});
