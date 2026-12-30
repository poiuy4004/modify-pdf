// 암호 안전망 두 겹(최종 수정 재검토 R2-1): 꾸민 암호 문서가 「암호 없는 편집 가능 문서」로 열리지 않는다.
//  1) 글자 검사(mentionsEncryptKey): 사전을 못 찾았을 때 /Encrypt 키 언급이 있으면 멈춘다.
//  2) 풀어 보기(assertContentDecodes): 암호 없다고 본 문서도 내용 스트림 몇 개를 풀어 보고, 풀리지 않으면 멈춘다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findEncryptDict, mentionsEncryptKey } from "./encrypt-dict.ts";
import { EngineError } from "./errors.ts";
import { loadPdf } from "./load.ts";
import { assertContentDecodes, openDocument } from "./open.ts";
import { adversarialDoc, OPEN_PASSWORD, type AdversarialName } from "./test-support/adversarial-encrypt.ts";
import { xrefStreamEncryptDoc } from "./test-support/xref-stream-encrypt.ts";

/** 암호 문서로 정상 열려야 하는 것(사전을 찾는다) */
const ENCRYPTED_OK: AdversarialName[] = ["V0", "V6", "V8", "X0", "X1"];
/** 사전을 못 찾고 pdf-lib 도 Encrypt 를 못 읽게 숨긴 것 — 수정 전에는 V2·V3·V3r·V5·V7 이 평문으로 열렸다 */
const HIDDEN: AdversarialName[] = ["V1", "V2", "V3", "V3r", "V5", "V7"];
/** 사전을 못 찾지만 pdf-lib 는 Encrypt 를 알아보는 것 */
const UNFOUND: AdversarialName[] = ["V9", "W1", "W2", "W3", "W4", "W5"];

const passwordOf = (n: AdversarialName) => (n.startsWith("W") ? OPEN_PASSWORD : undefined);

async function openCode(n: AdversarialName): Promise<string> {
  try {
    const doc = await openDocument(await adversarialDoc(n), passwordOf(n));
    return doc.encryption === null ? "plain" : "encrypted";
  } catch (e) {
    return e instanceof EngineError ? e.code : `throw:${String(e)}`;
  }
}

test("꾸민 암호 문서: 사전을 찾는 것은 암호 문서로 정상 열린다(V0·V6·V8·X0·X1)", async () => {
  for (const n of ENCRYPTED_OK) {
    assert.notEqual(findEncryptDict(await adversarialDoc(n)), null, n);
    assert.equal(await openCode(n), "encrypted", n);
  }
});

test("꾸민 암호 문서: 숨긴 것·사전을 못 찾는 것은 모두 거절된다(평문 편집 가능으로 열리지 않는다)", async () => {
  for (const n of [...HIDDEN, ...UNFOUND]) {
    assert.equal(findEncryptDict(await adversarialDoc(n)), null, n);
    const code = await openCode(n);
    assert.ok(code !== "plain" && code !== "encrypted", `${n}: ${code}`);
  }
});

test("첫 겹 — 글자 검사: 사전을 못 찾은 꾸민 문서에서 모두 /Encrypt 키 언급을 본다", async () => {
  for (const n of [...HIDDEN, ...UNFOUND]) assert.equal(mentionsEncryptKey(await adversarialDoc(n)), true, n);
});

test("둘째 겹 — 풀어 보기: 숨긴 암호 문서를 암호 없이 열면 내용 스트림이 풀리지 않아 멈춘다(글자 검사와 따로)", async () => {
  for (const n of HIDDEN) {
    const pdf = await loadPdf(await adversarialDoc(n), undefined);
    assert.equal(pdf.isEncrypted, false, `${n}: pdf-lib 가 Encrypt 를 못 읽어야 시험이 뜻이 있다`);
    assert.throws(() => assertContentDecodes(pdf), (e: unknown) => e instanceof EngineError && e.code === "content-undecodable", n);
  }
});

test("R3-1 재현 입력 기준(XS0): 교차 참조 스트림 암호 문서는 글자 검사가 키를 보고 엔진이 암호 문서로 연다", async () => {
  const bytes = await xrefStreamEncryptDoc("XS0");
  assert.equal(mentionsEncryptKey(bytes), true);
  assert.notEqual((await openDocument(bytes)).encryption, null);
});

// 두 겹(글자 검사·풀어 보기)은 여전히 지나간다. 다만 pdf-lib 가 암호를 모른 채 읽어 암호문 객체 스트림이 무효가 되고, 그 안의
// 객체를 쪽이 쓰므로(없는 객체) 과제 2b 재검토의 열기 판정이 엔진에서 먼저 막는다(structure-mismatch). 화면 쪽 맞대기
// (src/app/encryption-cross-check.ts)는 그대로 두 번째 방어다. 이 단언이 깨지면 재현 입력이나 판정이 바뀐 것이다.
test("R3-1 재현 입력(U-XSA·U-XSV·Upw-XSA)은 두 겹을 지나지만, 엔진의 무효 객체 판정이 structure-mismatch 로 막는다", async () => {
  for (const n of ["U-XSA", "U-XSV", "Upw-XSA"] as const) {
    const bytes = await xrefStreamEncryptDoc(n);
    assert.equal(mentionsEncryptKey(bytes), false, n);
    assert.equal(findEncryptDict(bytes), null, n);
    await assert.rejects(openDocument(bytes, n === "Upw-XSA" ? OPEN_PASSWORD : undefined), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch", n);
  }
});

test("mentionsEncryptKey: 문자열·이름 이스케이프·주석 꾸밈으로 키를 숨기지 못한다", () => {
  const t = (s: string) => mentionsEncryptKey(Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff));
  // 여러 줄 문자열 안의 줄머리 % 는 주석이 아니다(LF·CR)
  assert.equal(t("trailer\n<< /Foo (a\n%) /Encrypt 5 0 R >>"), true);
  assert.equal(t("trailer\r<< /Foo (a\r%) /Encrypt 5 0 R >>"), true);
  // 이스케이프한 괄호·중첩 괄호를 따라간다
  assert.equal(t("trailer\n<< /Foo (a\\)\n%) /Encrypt 5 0 R >>"), true);
  assert.equal(t("trailer\n<< /Foo (a(b)\n%) /Encrypt 5 0 R >>"), true);
  // 문자열로 꾸민 가짜 스트림
  assert.equal(t("trailer\n<< /Foo (>> stream\n) /Encrypt 5 0 R /Bar (endstream) >>"), true);
  // 이름의 #xx 이스케이프, 키 바로 뒤의 주석·구분자
  assert.equal(t("trailer\n<< /Encr#79pt 5 0 R >>"), true);
  assert.equal(t("trailer\n<< /#45ncrypt 5 0 R >>"), true);
  assert.equal(t("trailer\n<< /Encrypt%c\n 5 0 R >>"), true);
  assert.equal(t("trailer\n<< /Encrypt(x) >>"), true);
  // 16진 문자열 안의 % 는 주석이 아니다
  assert.equal(t("trailer\n<< /ID [<ab\n%cd>] /Encrypt 5 0 R >>"), true);
  // 다른 이름은 아니다
  assert.equal(t("<< /EncryptMetadata false /Encrypted 1 >>"), false);
});

test("mentionsEncryptKey: 건너뛰는 주석·스트림 본문에 <, >, ) 가 있으면 건너뛰지 않는다(문자열 상태가 어긋났을 때 숨길 수 없게)", () => {
  const t = (s: string) => mentionsEncryptKey(Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff));
  assert.equal(t("%PDF-1.7\n% x) /Encrypt 5 0 R\n"), true);
  assert.equal(t("%PDF-1.7\n% << /Encrypt 5 0 R >>\n"), true);
  assert.equal(t("1 0 obj\n<<>>\nstream\n) /Encrypt 5 0 R\nendstream\nendobj\n"), true);
  // 닫히지 않은 문자열 뒤는 끝까지 문자열 — 그 안의 글자도 센다
  assert.equal(t("(abc\n% /Encrypt 5 0 R\n"), true);
});

test("mentionsEncryptKey: 22.9MB 크기의 입력도 한 번 훑기로 끝난다", () => {
  const big = new Uint8Array(23 * 1024 * 1024);
  for (let i = 0; i < big.length; i++) big[i] = (i * 2654435761) >>> 24; // 고르게 섞인 바이트
  const start = performance.now();
  mentionsEncryptKey(big);
  const ms = performance.now() - start;
  assert.ok(ms < 2000, `${ms.toFixed(0)}ms`);
});
