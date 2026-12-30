// 정규화본(과제 2b): 화면이 그릴 "엔진이 다시 쓴 바이트". 저장(buildDocument 의 전체 다시 쓰기)과 같은 읽기·쓰기 경로여야 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDocState } from "../core/doc-state.ts";
import { buildDocument } from "./build.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import { createSession } from "./session.ts";
import type { SessionReply } from "./session.ts";
import { OPEN_PASSWORD } from "./test-support/adversarial-encrypt.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { pdfjsSeesEncryption } from "../viewer/encryption-probe.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

async function rewritten(doc: OpenedDocument): Promise<Uint8Array> {
  const state = createDocState({ id: "s", name: "a.pdf", byteLength: doc.original.length, pageCount: doc.pages.length });
  return (await buildDocument(new Map([["s", doc]]), state, { forceRewrite: true, now: NOW })).bytes;
}

/** PDF.js(legacy)가 읽은 쪽별 글자와 암호 여부 */
async function pdfjsRead(bytes: Uint8Array, password?: string): Promise<{ text: string[]; encrypted: boolean }> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password !== undefined ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const text: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      text.push(tc.items.map((i) => ("str" in i ? i.str : "")).join(""));
    }
    return { text, encrypted: await pdfjsSeesEncryption(pdf as unknown as PDFDocumentProxy) };
  } finally {
    await task.destroy();
  }
}

// 정규화본도 저장과 같은 다시 짜기(쪽 트리 한 층·상속 속성 내려 적기·닿지 않는 객체 버리기·/ModDate)를 지난다(과제 6 검토 I1·I2 —
// rewrite.ts). 그래서 now 가 같으면 아무것도 고치지 않은 저장과 바이트까지 같다(화면이 그리는 구조 = 저장 구조).
test("정규화본: 암호 없는 문서·편집 제한 문서는 전체 다시 쓰기(forceRewrite) 결과와 바이트까지 같다(같은 읽기·다시 짜기·쓰기)", async () => {
  for (const name of ["ko-nanumgothic.pdf", "en-times.pdf", "ko-pretendard.pdf", "ko-nanumgothic-restricted.pdf"]) {
    const doc = await openDocument(readFixture(name));
    const normalized = await normalizeDocument(doc, { now: NOW });
    assert.deepEqual(normalized, await rewritten(doc), name);
    assert.ok((await pdfjsRead(normalized)).text.join("").length > 0, name);
    assert.notDeepEqual(normalized, doc.original, `${name}: 원본 그대로가 아니라 다시 쓴 것`);
  }
});

test("정규화본: 열기 암호 문서도 암호를 걸지 않고, 글자는 저장 결과(암호 걸림)와 같다", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic-open.pdf"), OPEN_PASSWORD);
  const normalized = await normalizeDocument(doc);
  const shown = await pdfjsRead(normalized); // 암호 없이 열린다
  assert.equal(shown.encrypted, false);
  const saved = await pdfjsRead(await rewritten(doc), OPEN_PASSWORD);
  assert.equal(saved.encrypted, true);
  assert.deepEqual(shown.text, saved.text);
  assert.ok(shown.text.join("").length > 0);
});

test("정규화본: 세션이 든 원본 바이트는 바뀌지 않는다", async () => {
  const bytes = readFixture("ko-nanumgothic.pdf");
  const doc = await openDocument(bytes.slice());
  await normalizeDocument(doc);
  assert.deepEqual(doc.original, bytes);
});

// ---- 세션의 normalize 요청 ----

function errorCode(reply: SessionReply): string | undefined {
  return reply.response.ok ? undefined : reply.response.error.code;
}
const fixtureBuffer = (name: string) => readFixture(name).slice().buffer as ArrayBuffer;

test("session: normalize 는 그 원본의 정규화본을 transfer 로 주고, 세션의 원본은 그대로다", async () => {
  // 시계를 고정한다: /ModDate 는 초 단위라 두 정규화가 초 경계를 넘으면 바이트가 갈린다(과제 6 검토 M2)
  const now = new Date(Date.UTC(2026, 11, 13, 9, 0, 0));
  const session = createSession({ onInternalError: () => undefined, now: () => now });
  const opened = await session.handle({ id: 1, type: "open", sourceId: "s1", bytes: fixtureBuffer("ko-nanumgothic.pdf") });
  assert.ok(opened.response.ok);
  const reply = await session.handle({ id: 2, type: "normalize", sourceId: "s1" });
  assert.ok(reply.response.ok && reply.response.type === "normalize", JSON.stringify(reply.response));
  const { bytes } = reply.response.result;
  assert.equal(reply.transfer.length, 1);
  assert.equal(reply.transfer[0], bytes);
  const expected = await normalizeDocument(await openDocument(readFixture("ko-nanumgothic.pdf")), { now });
  assert.deepEqual(new Uint8Array(bytes), expected);
  structuredClone(reply.response, { transfer: reply.transfer }); // 보낸 뒤에도
  const again = await session.handle({ id: 3, type: "normalize", sourceId: "s1" });
  assert.ok(again.response.ok && again.response.type === "normalize");
  assert.deepEqual(new Uint8Array(again.response.result.bytes), expected, "세션이 든 원본은 분리되지 않았다");
});

test("session: 끼워 넣은 원본도 normalize 할 수 있고, 세션에 없는 번호·열기 전·닫은 뒤는 source-missing", async () => {
  const session = createSession({ onInternalError: () => undefined });
  assert.equal(errorCode(await session.handle({ id: 1, type: "normalize", sourceId: "s1" })), "source-missing");
  await session.handle({ id: 2, type: "open", sourceId: "a", bytes: fixtureBuffer("ko-nanumgothic.pdf") });
  await session.handle({ id: 3, type: "add-source", sourceId: "b", bytes: fixtureBuffer("en-times.pdf") });
  const b = await session.handle({ id: 4, type: "normalize", sourceId: "b" });
  assert.ok(b.response.ok && b.response.type === "normalize");
  assert.equal(errorCode(await session.handle({ id: 5, type: "normalize", sourceId: "zz" })), "source-missing");
  await session.handle({ id: 6, type: "close" });
  assert.equal(errorCode(await session.handle({ id: 7, type: "normalize", sourceId: "a" })), "source-missing");
});
