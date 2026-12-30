// 과제 6 재검토 r3 6g-I2: 읽지 못한 객체(다시 쓰기에서 null 이 된다)는 보이지 않는 자리(깨진 링크 주석·문서 정보·XMP·이름 목적지·
// 구조 정보)에서만 닿을 때만 편집 가능으로 열고(droppedObjects), 그 밖은 보기 전용(structure-mismatch)이다 — 남긴 쪽은 원본 그대로(가),
// 화면(정규화본) = 저장(라). 엔진 재검토 r4: 책갈피 아래 무효 객체는 보기 전용(Minor 2), 깨진 링크 판별은 날바이트 전체(Minor 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFInvalidObject } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";
import { HIDDEN_LINK_MAX, isHiddenLink } from "./invalid-visibility.ts";
import { textToBytes } from "./test-support/adversarial-encrypt.ts";
import { openDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import { renderPage } from "./test-support/build-check.ts";
import { HIDDEN_PLACES, SHOWN_PLACES, invalidPlaceDoc } from "./test-support/invalid-places.ts";
import type { HiddenPlace, ShownPlace } from "./test-support/invalid-places.ts";

const NOW = new Date(Date.UTC(2026, 11, 7));

for (const name of Object.keys(SHOWN_PLACES) as ShownPlace[]) {
  test(`보이는 자리의 읽지 못한 객체(${name})는 보기 전용`, async () => {
    await assert.rejects(openDocument(invalidPlaceDoc(name)), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch" && /읽지 못한 객체/.test(e.message));
  });
}

for (const name of Object.keys(HIDDEN_PLACES) as HiddenPlace[]) {
  test(`보이지 않는 자리의 읽지 못한 객체(${name})는 편집 가능, droppedObjects 1, 정규화본의 쪽이 원본과 같다`, async () => {
    const bytes = invalidPlaceDoc(name);
    const doc = await openDocument(bytes);
    assert.equal(doc.droppedObjects, 1);
    const normalized = await normalizeDocument(doc, { now: NOW });
    // 테두리 있는 깨진 링크는 poppler 가 그리던 테두리가 사라진다(받아들인 한계 — docs/stage2-notes.md)
    if (name !== "link-border") assert.deepEqual(renderPage(normalized, 1), renderPage(bytes, 1));
  });
}

test("실제 표본의 깨진 링크 주석 꼴(URI 문자열의 괄호 짝이 맞지 않아 뒤가 문자열로 읽힘)도 링크로 알아본다", async () => {
  const path = join(import.meta.dirname, "../../samples/public/clik-nia-gdx-2024.pdf");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch {
    return; // samples/ 는 저장소 밖(gitignore) — 없으면 합성 입력(parser-gaps annot)만으로 지킨다
  }
  assert.equal((await openDocument(bytes)).droppedObjects, 1);
});

test("깨진 링크 판별(엔진 재검토 r4 Minor 3): 날바이트 전체를 보고, 상한을 넘거나 키가 중복되면 링크로 보지 않는다", () => {
  const raw = (text: string): PDFInvalidObject => PDFInvalidObject.of(textToBytes(text));
  const pad = "x".repeat(70_000);
  assert.equal(isHiddenLink(raw(`<< /Type /Annot /Subtype /Link /Contents (${pad}) /Foo bar >>`)), true, "앞부분을 넘겨도 /AP 가 없으면 링크");
  assert.equal(isHiddenLink(raw(`<< /Type /Annot /Subtype /Link /Contents (${pad}) /AP << /N 5 0 R >> /Foo bar >>`)), false, "64KB 뒤의 /AP");
  assert.equal(isHiddenLink(raw(`<< /Type /Annot /Subtype /Link /Subtype /Link /Foo bar >>`)), false, "중복 /Subtype");
  assert.equal(isHiddenLink(raw(`<< /Type /Annot /Subtype /Link /Contents (${"y".repeat(HIDDEN_LINK_MAX)}) /Foo bar >>`)), false, "상한 넘음");
});
