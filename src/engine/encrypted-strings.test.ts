// 엔진 고침 5: 암호 문서를 다시 쓴 결과(정규화본·저장본)의 문자열.
// 근본 원인(설치본 @cantoo/pdf-lib 2.11.1 소스로 확인 — decrypted-strings.ts·encrypt-strings.ts 머리 주석):
//  (가) 읽기 — 푼 리터럴 문자열의 바이트를 탈출 없이 PDFString 값으로 둔다. 괄호 하나·역빗금·CR 이 든 값은 다시 쓰면 문법이 깨진다.
//  (나) 쓰기 — encrypt() 뒤 저장이 스트림만 암호화하고 문자열은 평문으로 둔다. 객체 스트림 밖 객체(카탈로그·쪽·스트림 사전)의 문자열을
//      뷰어가 "풀어" 엉뚱한 값을 본다.
// 단언: 두 뷰어(PDF.js·poppler) 오류 0, PDF.js 가 읽은 문자열이 원본과 같다, 엔진이 풀어 읽은 모든 객체(문자열·스트림)가 원본과 같다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFHexString, PDFString } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import { deletePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { loadPdf } from "./load.ts";
import { normalizeDocument } from "./rewrite.ts";
import { resolveXref } from "./xref-resolve.ts";
import { PIECE_VALUE, SHAPE_PASSWORD, duplicatedLeafDoc, toUncompressedXrefStream } from "./test-support/crypt-shapes.ts";
import { requirePoppler, withTempFile } from "./test-support/fixtures.ts";
import { diffObjects, objectStrings } from "./test-support/object-strings.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";
import { STRING_DOC_PASSWORD, STRING_DOC_VALUES, stringCryptDoc } from "./test-support/string-crypt-docs.ts";
import type { StringDocAlgorithm, StringDocKind } from "./test-support/string-crypt-docs.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));
const ALGORITHMS: StringDocAlgorithm[] = ["AES-256", "AES-128", "RC4-128"];

/** poppler(pdftotext)가 stderr 로 낸 Syntax Error·Error 줄 */
function popplerErrors(bytes: Uint8Array, password?: string): string[] {
  requirePoppler("pdftotext");
  return withTempFile(bytes, (path) => {
    const r = spawnSync("pdftotext", [...(password !== undefined ? ["-upw", password] : []), path, "-"], { encoding: "utf8" });
    return r.stderr.split("\n").filter((l) => /Error/.test(l));
  });
}

const stateOf = (doc: OpenedDocument): DocState =>
  createDocState({ id: "s", name: "a.pdf", byteLength: doc.original.length, pageCount: doc.pages.length });

async function build(doc: OpenedDocument, state: DocState): Promise<Uint8Array> {
  return (await buildDocument(new Map([["s", doc]]), state, { forceRewrite: true, now: NOW })).bytes;
}

/** 결과 하나를 원본과 견준다: 두 뷰어 오류 0, PDF.js 문자열 같음(keep: 남은 원본 쪽 번호), 엔진이 풀어 읽은 객체 같음 */
async function assertFaithful(label: string, input: Uint8Array, out: Uint8Array, outPassword: string | undefined, keep: number[]): Promise<void> {
  assert.deepEqual(popplerErrors(out, outPassword), [], `${label}: poppler 오류`);
  const want = await pdfjsStrings(input, STRING_DOC_PASSWORD);
  const got = await pdfjsStrings(out, outPassword);
  assert.deepEqual(got.warnings, [], `${label}: PDF.js 경고`);
  assert.equal(got.language, want.language, `${label}: /Lang`);
  assert.equal(got.title, want.title, `${label}: /Title`);
  assert.deepEqual(got.labels, keep.length === want.pages.length ? want.labels : got.labels, `${label}: 쪽 이름표`);
  assert.deepEqual(got.pages, keep.map((i) => want.pages[i]), `${label}: 쪽의 URL·주석 내용·글자`);
  // 쪽을 지운 저장은 쪽 이름표(/PageLabels)를 뺀다(build-dependents) — 그 키만 견주지 않는다
  const ignore = keep.length === want.pages.length ? [] : ["PageLabels"];
  const { differ, compared } = diffObjects(await objectStrings(input, STRING_DOC_PASSWORD, ignore), await objectStrings(out, outPassword, ignore));
  assert.ok(compared > 5, `${label}: 견준 객체 ${compared}개`);
  assert.deepEqual(differ, [], `${label}: 풀어 읽은 값이 다른 객체`);
}

for (const kind of ["proper", "pdflib"] as StringDocKind[]) {
  for (const algorithm of ALGORITHMS) {
    test(`암호 문서(${kind}, ${algorithm})의 정규화본·저장본·편집 저장본은 문자열을 그대로 싣는다`, async () => {
      const input = await stringCryptDoc(kind, algorithm);
      assert.deepEqual(popplerErrors(input, STRING_DOC_PASSWORD), [], "입력 자체는 poppler 오류 0");
      const doc = await openDocument(input, STRING_DOC_PASSWORD);
      if (kind === "proper") {
        // 시험 입력이 규격대로인지: PDF.js 가 평문 값을 읽는다
        const seen = await pdfjsStrings(input, STRING_DOC_PASSWORD);
        assert.equal(seen.language, STRING_DOC_VALUES.lang);
        assert.equal(seen.title, STRING_DOC_VALUES.title);
        assert.deepEqual(seen.pages.map((p) => p.urls[0]), [...STRING_DOC_VALUES.urls]);
      }
      await assertFaithful("정규화본", input, await normalizeDocument(doc, { now: NOW }), undefined, [0, 1]);
      await assertFaithful("저장본", input, await build(doc, stateOf(doc)), STRING_DOC_PASSWORD, [0, 1]);
      const edited = deletePages(stateOf(doc), ["s:0"]);
      await assertFaithful("편집 저장본", input, await build(doc, edited), STRING_DOC_PASSWORD, [1]);
    });
  }
}

test("엔진이 암호를 다시 건 저장본(객체 스트림 있음)을 다시 열어 정규화·저장해도 문자열이 같다", async () => {
  const input = await stringCryptDoc("proper", "AES-256");
  const first = await openDocument(input, STRING_DOC_PASSWORD);
  const saved = await build(first, stateOf(first));
  const again = await openDocument(saved, STRING_DOC_PASSWORD);
  await assertFaithful("다시 연 정규화본", input, await normalizeDocument(again, { now: NOW }), undefined, [0, 1]);
  await assertFaithful("다시 연 저장본", input, await build(again, stateOf(again)), STRING_DOC_PASSWORD, [0, 1]);
});

test("pdf-lib 가 객체 스트림으로 저장한 암호 문서도 정규화본·저장본의 문자열이 같다", async () => {
  const input = await stringCryptDoc("pdflib", "AES-256", { objectStreams: true });
  const doc = await openDocument(input, STRING_DOC_PASSWORD);
  await assertFaithful("정규화본", input, await normalizeDocument(doc, { now: NOW }), undefined, [0, 1]);
  await assertFaithful("저장본", input, await build(doc, stateOf(doc)), STRING_DOC_PASSWORD, [0, 1]);
});

test("편집 제한만 걸린 문서(빈 열기 암호)는 정규화본 = 아무것도 고치지 않은 저장 바이트이고 문자열이 같다", async () => {
  const input = await stringCryptDoc("proper", "AES-256", { restricted: true });
  const doc = await openDocument(input);
  const normalized = await normalizeDocument(doc, { now: NOW });
  assert.deepEqual(normalized, await build(doc, stateOf(doc)));
  assert.deepEqual(popplerErrors(normalized), []);
  const got = await pdfjsStrings(normalized);
  assert.deepEqual(got.warnings, []);
  assert.equal(got.language, STRING_DOC_VALUES.lang);
  assert.deepEqual(got.pages.map((p) => p.urls[0]), [...STRING_DOC_VALUES.urls]);
});

/** 파일 트레일러의 /ID(풀지 않은 날 값 — 화면이 쓰는 xref-resolve)를 16진 글로 */
function rawId(bytes: Uint8Array): string {
  const id = resolveXref(bytes)?.trailer.get(PDFName.of("ID"));
  assert.ok(id instanceof PDFArray, "트레일러 /ID");
  return id.asArray().map((x) => Buffer.from((x as PDFHexString).asBytes()).toString("hex")).join(" ");
}

// 엔진 마무리(fix5 검토 Minor 5 M8·Minor 7): 교차 참조 스트림 꼴 암호 문서의 정규화본(평문)은 원본 트레일러의 /ID 를 그대로 싣는다.
// 교차 참조 스트림이 압축되지 않았으면 pdf-lib 의 푸는 읽기가 그 사전의 /ID 를 "풀어" 엉뚱한 값을 싣는다 — 화면 트레일러 값으로 덮는다.
for (const algorithm of ALGORITHMS) {
  test(`교차 참조 스트림(압축·비압축) 암호 문서(${algorithm})의 정규화본 /ID 는 원본 날 값이고 문자열이 같다`, async () => {
    const inputs = [await stringCryptDoc("pdflib", algorithm, { objectStreams: true }), toUncompressedXrefStream(await stringCryptDoc("proper", algorithm))];
    for (const [i, input] of inputs.entries()) {
      const normalized = await normalizeDocument(await openDocument(input, STRING_DOC_PASSWORD), { now: NOW });
      assert.equal(rawId(normalized), rawId(input), `입력 ${i}: /ID`);
      if (i === 1) await assertFaithful("비압축 교차 참조 스트림 정규화본", input, normalized, undefined, [0, 1]);
    }
  });
}

// 엔진 마무리(fix5 검토 Minor 5 M13): 같은 쪽 잎이 쪽 트리에 두 번이면 엔진이 잎을 얕게 복제해 두 잎이 직접 사전을 나눠 쓴다 —
// 그 안의 문자열은 잎마다 자기 열쇠로 한 번씩 암호화된다(나눠 쓰는 직접 사전을 제자리에서 고치면 두 번 암호화된다).
for (const algorithm of ALGORITHMS) {
  test(`같은 쪽 잎이 두 번인 암호 문서(${algorithm})의 저장본: 두 쪽 모두 직접 사전 속 문자열이 원본 값`, async () => {
    const input = await duplicatedLeafDoc(algorithm);
    const doc = await openDocument(input, SHAPE_PASSWORD);
    assert.equal(doc.pages.length, 2);
    const out = await buildDocument(new Map([["s", doc]]), stateOf(doc), { forceRewrite: true, now: NOW });
    const back = await loadPdf(out.bytes, SHAPE_PASSWORD);
    const pieces = back.getPages().map((p) => p.node.lookup(PDFName.of("PieceInfo"), PDFDict).lookup(PDFName.of("X"), PDFDict).get(PDFName.of("S")));
    assert.deepEqual(pieces.map((s) => Buffer.from((s as PDFString).asBytes()).toString("latin1")), [PIECE_VALUE, PIECE_VALUE]);
    assert.deepEqual((await pdfjsStrings(out.bytes, SHAPE_PASSWORD)).warnings, []);
  });
}
