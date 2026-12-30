import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { findEncryptDict, mentionsEncryptKey } from "./encrypt-dict.ts";
import { acceptsEmptyPassword, buildProbePdf } from "./empty-password-probe.ts";
import { encryptFixture, readFixture } from "./test-support/fixtures.ts";

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

test("findEncryptDict: 암호 없는 문서는 null, 교차 참조 표 문서의 간접 /Encrypt 를 찾는다", () => {
  assert.equal(findEncryptDict(readFixture("ko-nanumgothic.pdf")), null);
  const found = findEncryptDict(readFixture("ko-nanumgothic-open.pdf"));
  assert.ok(found);
  assert.equal(found.ref?.objectNumber, 15);
  assert.equal((found.dict.get(PDFName.of("V")) as PDFNumber).asNumber(), 2);
  assert.equal(found.fileId?.toString(), "<8881B088DDFA1A8FEFBCB91BBC21ED10>");
});

test("findEncryptDict: 교차 참조 스트림 문서(pdf-lib 저장본)", async () => {
  const found = findEncryptDict(await encryptFixture("en-times.pdf", { userPassword: "u", ownerPassword: "o" }));
  assert.ok(found);
  assert.equal((found.dict.get(PDFName.of("V")) as PDFNumber).asNumber(), 5);
  assert.notEqual(found.fileId, null);
});

test("트레일러에 직접 적힌 /Encrypt 사전도 읽고 빈 암호를 검사한다", async () => {
  const bytes = readFixture("ko-nanumgothic-restricted.pdf");
  const text = latin1(bytes);
  const objAt = text.lastIndexOf("15 0 obj");
  const dictText = text.slice(text.indexOf("<<", objAt), text.indexOf("endobj", objAt)).trim();
  // 트레일러는 교차 참조 표 뒤에 있어 길이가 바뀌어도 객체 위치·startxref 는 그대로다
  const inlined = text.slice(0, text.lastIndexOf("trailer")) +
    text.slice(text.lastIndexOf("trailer")).replace("/Encrypt 15 0 R", `/Encrypt ${dictText}`);
  const found = findEncryptDict(toBytes(inlined));
  assert.ok(found);
  assert.equal(found.ref, null);
  assert.equal(await acceptsEmptyPassword(found), true);
});

test("buildProbePdf: 파일 ID 가 없으면 검사하지 않는다(null), 빈 암호 검사는 false", async () => {
  const text = latin1(readFixture("ko-nanumgothic-open.pdf"));
  const t = text.lastIndexOf("trailer");
  const noId = text.slice(0, t) + text.slice(t).replace(/\/ID \[[^\]]*\]/, "");
  const found = findEncryptDict(toBytes(noId));
  assert.ok(found);
  assert.equal(found.fileId, null);
  assert.equal(buildProbePdf(found), null);
  assert.equal(await acceptsEmptyPassword(found), false);
});

test("findEncryptDict: 자기 자신을 가리키는 항목이 많은 /Encrypt 사전도 금방 끝난다(순환 참조)", () => {
  // 검토 재현: /Encrypt 사전(15 0 R)에 자기 자신을 가리키는 항목 k 개를 더한 정의를 파일 끝에 덧붙인다.
  // 방문 기록이 없을 때 k=8 에서 5.3초가 걸렸다(지수 시간).
  const text = latin1(readFixture("ko-nanumgothic-open.pdf"));
  const at = text.lastIndexOf("15 0 obj");
  const body = text.slice(text.indexOf("<<", at) + 2, text.indexOf("endobj", at));
  for (const k of [8, 64]) {
    const extra = Array.from({ length: k }, (_, i) => `/X${i} 15 0 R`).join(" ");
    const evil = toBytes(`${text}\n15 0 obj\n<< ${extra} ${body}\nendobj\n`);
    const t0 = performance.now();
    const found = findEncryptDict(evil);
    const ms = performance.now() - t0;
    assert.ok(found, `k=${k}`);
    assert.ok(ms < 500, `k=${k} ${ms.toFixed(0)}ms`);
  }
});

test("mentionsEncryptKey: /Encrypt 키가 있으면 참, /EncryptMetadata 같은 다른 이름은 아님", () => {
  assert.equal(mentionsEncryptKey(readFixture("ko-nanumgothic-open.pdf")), true);
  assert.equal(mentionsEncryptKey(readFixture("ko-nanumgothic.pdf")), false);
  assert.equal(mentionsEncryptKey(toBytes("<< /EncryptMetadata false >>")), false);
  assert.equal(mentionsEncryptKey(toBytes("<</Encrypt<</V 1>>>>")), true);
  assert.equal(mentionsEncryptKey(toBytes("/Encrypt 5 0 R")), true);
});

test("mentionsEncryptKey: 줄머리 주석과 스트림 본문 안의 /Encrypt 글자는 세지 않는다(최종 검토 F1)", () => {
  assert.equal(mentionsEncryptKey(toBytes("%PDF-1.7\n% see /Encrypt 5 0 R\n")), false);
  assert.equal(mentionsEncryptKey(toBytes("%PDF-1.7\r\n  %/Encrypt 5 0 R\r\n")), false);
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<< /Length 15 >>\nstream\n/Encrypt 5 0 R\nendstream\nendobj\n")), false);
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<< /Length 15 >> stream\r\n/Encrypt 5 0 R\r\nendstream\nendobj\n")), false);
  // 본문·주석에 <, >, ) 가 있으면 건너뛰지 않는다(재검토 R2-1 — 문자열 상태가 어긋났을 때 진짜 키를 숨길 수 있다)
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<< /Length 15 >> stream\r\n(x) Tj /Encrypt<<>>\r\nendstream\nendobj\n")), true);
});

test("mentionsEncryptKey: 스트림·주석 안이라고 확실히 말할 수 없으면 참(애매하면 늘 언급 있음 쪽 — 꾸민 입력 전체는 encrypt-safety.test.ts)", () => {
  // 줄 가운데의 % 는 문자열 안일 수 있다(트레일러의 /ID 리터럴 문자열)
  assert.equal(mentionsEncryptKey(toBytes("trailer\n<< /ID [(a%b)] /Encrypt 5 0 R >>")), true);
  // endstream 이 없는 스트림 뒤의 트레일러
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<< /Length 5 >>\nstream\nabc\nendobj\ntrailer\n<< /Encrypt 5 0 R >>")), true);
  // endstream 이 빠진 스트림이 뒤 스트림의 endstream 까지 트레일러를 삼키지 않는다
  assert.equal(
    mentionsEncryptKey(toBytes("1 0 obj\n<<>>\nstream\nabc\nendobj\ntrailer\n<< /Encrypt 5 0 R >>\n2 0 obj\n<<>>\nstream\nx\nendstream\nendobj\n")),
    true,
  );
  // 스트림 본문의 글자는 빼도, 그 뒤의 진짜 트레일러는 잡는다
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<<>>\nstream\n/Encrypt 1 0 R\nendstream\nendobj\ntrailer\n<< /Encrypt 5 0 R >>")), true);
  // 사전 없이 주석 속에 적힌 "stream" 은 스트림 시작이 아니다
  assert.equal(mentionsEncryptKey(toBytes("% stream\ntrailer\n<< /Encrypt 5 0 R >>\n% endstream\n")), true);
  // endstream 앞까지만 본문이다
  assert.equal(mentionsEncryptKey(toBytes("1 0 obj\n<<>>\nstream\nx\nendstream /Encrypt 5 0 R")), true);
});
