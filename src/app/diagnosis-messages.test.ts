import { test } from "node:test";
import assert from "node:assert/strict";
import type { Diagnosis } from "../engine/protocol.ts";
import { noticesFor } from "./diagnosis-messages.ts";

type Scan = NonNullable<Diagnosis["scan"]>;

function diag(over: Partial<Diagnosis> = {}): Diagnosis {
  return {
    scan: { sampled: 3, noText: 0, invisibleOnly: 0, unknown: 0, total: 3 },
    signatureCount: 0,
    restricted: false,
    encryptedWithOpenPassword: false,
    oversize: { pages: false, bytes: false },
    ...over,
  };
}
const scan = (s: Partial<Scan>): Partial<Diagnosis> => ({
  scan: { sampled: 10, noText: 0, invisibleOnly: 0, unknown: 0, total: 10, ...s },
});
const texts = (d: Diagnosis | null, v: Parameters<typeof noticesFor>[1] = null, pages?: number) =>
  noticesFor(d, v, pages).map((n) => n.text);

const FULL_SCAN = "스캔한 문서로 보입니다. 글자 정보가 없어 기존 글자는 고칠 수 없습니다. 새로 넣기와 쪽 편집은 할 수 있습니다.";
const SCAN_UNKNOWN =
  "일부 쪽은 내용이 복잡해 스캔 여부를 확인하지 못했습니다. 스캔한 쪽의 기존 글자는 고칠 수 없습니다.";
const SIGNED = "전자서명이 들어 있는 문서입니다. 수정하면 서명이 무효가 됩니다.";
const SIGN_UNKNOWN = "전자서명이 있는지 확인하지 못했습니다. 서명이 있는 문서라면 수정할 때 서명이 무효가 됩니다.";
const RESTRICTED = "작성자가 편집을 제한한 문서입니다.";
const CAN_DO = " 보기·찾기·복사와 원본 파일 내려받기는 할 수 있고, 내용은 고칠 수 없습니다.";

test("아무것도 해당하지 않으면 빈 배열", () => {
  assert.deepEqual(noticesFor(diag(), null), []);
});

test("스캔 전체: 글자 없음 + 보이지 않는 글자만 = 표본 수", () => {
  assert.deepEqual(texts(diag(scan({ noText: 6, invisibleOnly: 4 }))), [FULL_SCAN]);
});

test("스캔 일부: ○쪽 중 △쪽", () => {
  assert.deepEqual(texts(diag(scan({ noText: 2, invisibleOnly: 1 }))), [
    "10쪽 중 3쪽은 스캔한 그림이라 그 쪽의 기존 글자는 고칠 수 없습니다.",
  ]);
});

test("스캔 일부: 표본이 전체보다 적으면 앞 ○쪽 기준임을 밝힌다", () => {
  const d = diag({ scan: { sampled: 100, noText: 5, invisibleOnly: 0, unknown: 0, total: 250 } });
  assert.deepEqual(texts(d), ["100쪽 중 5쪽은 스캔한 그림이라 그 쪽의 기존 글자는 고칠 수 없습니다. (앞 100쪽 기준)"]);
});

test("스캔 요약을 못 읽었으면(null) 확인하지 못했다고 알린다", () => {
  assert.deepEqual(texts(diag({ scan: null })), [SCAN_UNKNOWN]);
});

test("글자가 확인된 쪽이 하나도 없고 판정 못 한 쪽이 있으면 확인하지 못했다고 알린다", () => {
  assert.deepEqual(texts(diag(scan({ noText: 3, unknown: 7 }))), [SCAN_UNKNOWN]);
  assert.deepEqual(texts(diag(scan({ unknown: 10 }))), [SCAN_UNKNOWN]);
});

test("글자가 확인된 쪽이 있고 판정 못 한 쪽만 조금 있으면 안내하지 않는다", () => {
  assert.deepEqual(texts(diag(scan({ unknown: 2 }))), []);
});

test("글자 쪽·스캔 쪽·판정 못 한 쪽이 섞이면 아는 만큼 일부 스캔으로 알린다", () => {
  assert.deepEqual(texts(diag(scan({ noText: 2, unknown: 1 }))), [
    "10쪽 중 2쪽은 스캔한 그림이라 그 쪽의 기존 글자는 고칠 수 없습니다.",
  ]);
});

test("서명이 있으면 무효 경고, 세지 못했으면(null) 확인하지 못했다고 알린다", () => {
  assert.deepEqual(texts(diag({ signatureCount: 2 })), [SIGNED]);
  assert.deepEqual(texts(diag({ signatureCount: null })), [SIGN_UNKNOWN]);
});

test("편집 제한", () => {
  assert.deepEqual(texts(diag({ restricted: true })), [RESTRICTED]);
});

test("100쪽 초과: 쪽 수를 함께 알린다. 50MB 는 다시 알리지 않는다", () => {
  const d = diag({ oversize: { pages: true, bytes: true }, scan: { sampled: 100, noText: 0, invisibleOnly: 0, unknown: 0, total: 240 } });
  assert.deepEqual(texts(d, null, 240), ["100쪽을 넘는 문서입니다(240쪽). 느려질 수 있습니다."]);
});

test("보기 전용: 이유별 문구", () => {
  assert.deepEqual(texts(null, "damaged"), ["이 문서는 보기 전용입니다. (편집 엔진이 문서 구조를 읽지 못했습니다)" + CAN_DO]);
  assert.deepEqual(texts(null, "undecryptable"), ["이 문서는 보기 전용입니다. (편집 엔진이 이 문서의 암호를 풀지 못했습니다)" + CAN_DO]);
  assert.deepEqual(texts(null, "encryption-unverified"), [
    "이 문서는 보기 전용입니다. (암호가 걸린 문서인지 확인하지 못해 안전을 위해 편집을 막았습니다)" + CAN_DO,
  ]);
  assert.deepEqual(texts(null, "content-undecodable"), [
    "이 문서는 보기 전용입니다. (편집 엔진이 문서 내용 일부를 풀지 못해 안전을 위해 편집을 막았습니다 — 암호가 걸렸거나 손상된 문서일 수 있습니다)" + CAN_DO,
  ]);
  assert.deepEqual(texts(null, "internal"), ["이 문서는 보기 전용입니다. (편집 엔진에 문제가 생겼습니다)" + CAN_DO]);
  // 원본 다시 읽기 실패는 만들기·끼워 넣기의 실패이지 문서의 상태가 아니다 — 열기에서는 나오지 않고, 나와도 internal 과 같은 문구
  assert.deepEqual(texts(null, "source-unreadable"), texts(null, "internal"));
  assert.deepEqual(texts(null, "source-missing"), texts(null, "internal")); // 놓은 원본을 가리킨 늦은 요청 — 열기에서는 나오지 않는다
  assert.deepEqual(texts(null, "page-count-mismatch"), [
    "이 문서는 보기 전용입니다. (편집 엔진과 화면 표시가 문서의 쪽 수를 다르게 읽었습니다)" + CAN_DO,
  ]);
  assert.deepEqual(texts(null, "encryption-mismatch"), [
    "이 문서는 보기 전용입니다. (화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다 — 안전을 위해 편집을 막았습니다)" + CAN_DO,
  ]);
  assert.deepEqual(texts(null, "structure-mismatch"), [
    "이 문서는 보기 전용입니다. (화면과 편집 엔진이 이 문서의 구조를 다르게 읽었습니다 — 고쳐 저장하면 화면과 다른 파일이 될 수 있어 편집을 막았습니다)" +
      CAN_DO,
  ]);
  assert.deepEqual(texts(null, "normalize-failed"), [
    "이 문서는 보기 전용입니다. (편집용으로 다시 읽은 결과를 화면에 표시하지 못했습니다 — 안전을 위해 편집을 막았습니다)" + CAN_DO,
  ]);
});

test("보기 전용의 다른 엔진 코드는 사실인 이유로 묶는다(암호를 물은 적 없는 문서에 「암호는 맞지만」을 쓰지 않는다 — F1)", () => {
  assert.match(texts(null, "not-pdf")[0]!, /문서 구조를 읽지 못했습니다/);
  assert.match(texts(null, "password-incorrect")[0]!, /\(편집 엔진이 이 문서의 암호를 받아들이지 않았습니다\)/);
  assert.match(texts(null, "password-required")[0]!, /\(편집 엔진이 이 문서의 암호를 받아들이지 않았습니다\)/);
  for (const code of ["undecryptable", "encryption-unverified", "content-undecodable", "password-required", "password-incorrect"] as const) {
    assert.doesNotMatch(texts(null, code)[0]!, /암호는 맞지만/);
  }
});

test("보기 전용인 큰 문서는 진단 없이도 쪽 수로 크기를 알린다", () => {
  assert.deepEqual(texts(null, "damaged", 150), [
    "이 문서는 보기 전용입니다. (편집 엔진이 문서 구조를 읽지 못했습니다)" + CAN_DO,
    "100쪽을 넘는 문서입니다(150쪽). 느려질 수 있습니다.",
  ]);
});

test("겹치면 보기 전용 → 스캔 → 서명 → 제한 → 크기 순서", () => {
  const d = diag({
    scan: { sampled: 100, noText: 100, invisibleOnly: 0, unknown: 0, total: 120 },
    signatureCount: 1,
    restricted: true,
    oversize: { pages: true, bytes: false },
  });
  const notices = noticesFor(d, "internal", 120);
  assert.deepEqual(
    notices.map((n) => n.id),
    ["view-only", "scan-full", "signature", "restricted", "oversize-pages"],
  );
  assert.equal(new Set(notices.map((n) => n.id)).size, notices.length);
});

test("수준: 보기 전용·서명은 warn, 나머지는 info", () => {
  const d = diag({ signatureCount: null, restricted: true, ...scan({ noText: 10 }) });
  const levels = Object.fromEntries(noticesFor(d, "damaged").map((n) => [n.id, n.level]));
  assert.deepEqual(levels, { "view-only": "warn", "scan-full": "info", "signature-unknown": "warn", restricted: "info" });
});

test("암호 판정 어긋남(encryption-mismatch)은 다른 보기 전용과 같은 종류·모양의 안내 하나", () => {
  const list = noticesFor(null, "encryption-mismatch");
  assert.equal(list.length, 1);
  assert.equal(list[0]!.id, "view-only");
  assert.equal(list[0]!.level, "warn");
  assert.match(list[0]!.text, /화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다/);
  assert.match(list[0]!.text, /원본 파일 내려받기는 할 수 있고/);
});

test("큰 그림 쪽을 세지 못한 문서(엔진이 열었고 largeImagePages 가 null)에는 정보 한 줄", () => {
  const unchecked = noticesFor(diag(), null, 3, { largeImagesUnchecked: true });
  assert.deepEqual(unchecked, [
    {
      id: "large-images-unchecked",
      level: "info",
      text: "아주 큰 그림이 있으면 화면에서 그 자리가 비어 보일 수 있습니다(이 문서는 확인하지 못했습니다).",
    },
  ]);
  assert.deepEqual(noticesFor(diag(), null, 3), [], "세었으면(또는 알 수 없는 보기 전용이면) 붙이지 않는다");
});
