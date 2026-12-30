import { test } from "node:test";
import assert from "node:assert/strict";
import { encryptionAgrees } from "./encryption-cross-check.ts";
import type { EncryptionInfo } from "../engine/protocol.ts";
import { openDocument } from "../engine/open.ts";
import { isEngineError } from "../engine/errors.ts";
import { ADVERSARIAL_NAMES, adversarialDoc, OPEN_PASSWORD } from "../engine/test-support/adversarial-encrypt.ts";
import { seenByPdfjs } from "../viewer/test-support/pdfjs-encryption-node.ts";

const INFO: EncryptionInfo = {
  method: "aes-256", keyBits: 256, v: 5, r: 6, permissionBits: -4, canModify: true, hasOpenPassword: false,
};

test("encryptionAgrees: 어느 방향이든 어긋나면 거짓", () => {
  assert.equal(encryptionAgrees(true, null), false);
  assert.equal(encryptionAgrees(false, null), true);
  assert.equal(encryptionAgrees(true, INFO), true);
  assert.equal(encryptionAgrees(false, INFO), false);
});

test("꾸민 암호 문서 17개: 엔진 거절·둘이 같음·어긋나서 보기 전용 가운데 하나 — 「엔진은 암호 없음, PDF.js 는 암호, 그런데 편집 가능」 0건", async () => {
  const outcomes: string[] = [];
  for (const n of ADVERSARIAL_NAMES) {
    const password = n.startsWith("W") ? OPEN_PASSWORD : undefined;
    const bytes = await adversarialDoc(n);
    const pdfjsEncrypted = await seenByPdfjs(bytes, password);
    let encryption: EncryptionInfo | null;
    try {
      encryption = (await openDocument(bytes, password)).encryption;
    } catch (e) {
      assert.ok(isEngineError(e), `${n}: ${String(e)}`);
      outcomes.push(`${n}:거절`);
      continue;
    }
    const agrees = encryptionAgrees(pdfjsEncrypted, encryption);
    assert.ok(!(encryption === null && pdfjsEncrypted && agrees), `${n}: 편집 가능으로 열림`);
    outcomes.push(`${n}:${agrees ? "같음" : "보기 전용"}`);
  }
  assert.equal(outcomes.length, ADVERSARIAL_NAMES.length);
});
