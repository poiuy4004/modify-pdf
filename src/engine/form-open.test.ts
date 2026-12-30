// 열기 응답에 양식 칸 요약을 싣는지, preserveXFA 가 다시 쓰기 바이트를 바꾸지 않는지 본다(5단계 C 과제 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createSession } from "./session.ts";
import { formDoc } from "./test-support/form-docs.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { buildDocument } from "./build.ts";
import { session } from "./test-support/build-check.ts";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import { loadPdf } from "./load.ts";
import { openDocument, type OpenedDocument } from "./open.ts";
import { createDeadline } from "./deadline.ts";
import { readFormsSafe } from "./form-read.ts";
import { rotatePages } from "../core/page-ops.ts";

test("open: 양식 문서는 forms 를 싣고, 양식 없는 문서는 키가 없다", async () => {
  const s = createSession({ now: () => new Date(0) });
  const open = async (bytes: Uint8Array, id: number, sourceId: string) => {
    const r = await s.handle({ id, type: "open", sourceId, bytes: bytes.slice().buffer });
    assert.ok(r.response.ok && r.response.type === "open");
    return r.response.result;
  };
  assert.ok((await open(await formDoc({}), 1, "a")).forms!.fields.length > 0);
  const plain = await open(new Uint8Array(readFixture("ko-nanumgothic.pdf")), 2, "b");
  assert.equal(Object.hasOwn(plain, "forms"), false);
});

test("GC16 ②: preserveXFA 를 더해도 양식 문서의 다시 쓰기 바이트가 같다(기준 해시)", async () => {
  const { sources, state } = await session([["a", await formDoc({ xfa: true })]]);
  const out = await buildDocument(sources, rotatePages(state, [state.order[0]!], 90), { now: new Date(0) });
  assert.equal(createHash("sha256").update(out.bytes).digest("hex"), "cd9cf30a9d6c2d0c320c11b5aac6960cea0f6092c42430e01660b4fe5eff3892");
});

test("I1: preserveXFA — getForm() 을 시험 안에서 불러도 /AcroForm /XFA 가 남는다(옵션을 지우면 실패)", async () => {
  const pdf = await loadPdf(await formDoc({ xfa: true }), undefined);
  pdf.getForm(); // 엔진 코드는 부르지 않는다(D1). 시험에서만 부른다
  const acro = pdf.context.lookup(pdf.catalog.get(PDFName.of("AcroForm")), PDFDict);
  assert.ok(acro.has(PDFName.of("XFA")));
});

test("I2: readFormsSafe — 가짜 문서는 던지지 않고 complete 거짓, 이미 지난 마감도 complete 거짓", async () => {
  const bogus = readFormsSafe({ pdf: {} } as unknown as OpenedDocument);
  assert.equal(bogus?.complete, false);
  assert.deepEqual(bogus?.fields, []);
  const doc = await openDocument(await formDoc({}), undefined);
  const expired = createDeadline({ now: () => 0, timeLimitMs: -1 });
  const late = readFormsSafe(doc, expired);
  assert.equal(late?.complete, false);
});
