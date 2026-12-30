// 과제 12: 끼워 넣기 문구(insert-text.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FOLDER_INSERT_TEXT,
  INSERT_BUSY_DROP_TEXT,
  INSERT_DROP_TEXT,
  VIEW_ONLY_INSERT_REASON,
  insertEncryptionWarning,
  insertLargeText,
  insertRefusalReason,
  insertFailureLine,
  insertStepLabel,
  insertingText,
  type InsertRefusal,
  insertLandedText,
} from "./insert-text.ts";
import { VIEW_ONLY_CAUSE, type ViewOnlyReason } from "./diagnosis-messages.ts";

test("insertingText: 여러 파일이면 (n/N), 한 파일이면 붙이지 않는다. 읽는 중·넣는 중", () => {
  assert.equal(insertingText("보고서.pdf", 2, 3, "checking"), "보고서.pdf 넣는 중 (2/3)");
  assert.equal(insertingText("보고서.pdf", 1, 1, "reading"), "보고서.pdf 읽는 중");
  assert.equal(insertingText("보고서.pdf", 1, 1, "checking"), "보고서.pdf 넣는 중");
  assert.equal(insertingText("보고서.pdf", 3, 3, "reading"), "보고서.pdf 읽는 중 (3/3)");
});

test("insertingText: 암호·큰 파일 확인을 기다리는 동안도 이름이 들어간 문구", () => {
  assert.equal(insertingText("보고서.pdf", 1, 2, "password"), "보고서.pdf 암호를 기다리는 중 (1/2)");
  assert.equal(insertingText("보고서.pdf", 1, 2, "confirm-large"), "큰 파일 확인을 기다리는 중");
});

test("insertingText: 보이지 않는 글자를 뺀 이름", () => {
  assert.equal(insertingText("보고서‮.pdf", 1, 1, "checking"), "보고서.pdf 넣는 중");
});

test("insertFailureLine(이름, insertRefusalReason): 「이름 는 넣지 않았습니다: 이유」", () => {
  assert.equal(insertFailureLine("보고서.pdf", insertRefusalReason("not-pdf")), "보고서.pdf 는 넣지 않았습니다: PDF 파일이 아닙니다");
  assert.equal(insertFailureLine("보고서.pdf", insertRefusalReason("empty")), "보고서.pdf 는 넣지 않았습니다: 빈 파일입니다");
  assert.equal(insertFailureLine("보고서.pdf", insertRefusalReason("read-failed")), "보고서.pdf 는 넣지 않았습니다: 파일을 읽지 못했습니다");
  assert.equal(insertFailureLine("보고서.pdf", insertRefusalReason("password-skipped")), "보고서.pdf 는 넣지 않았습니다: 암호를 입력하지 않았습니다");
  assert.equal(insertFailureLine("보고서.pdf", insertRefusalReason("open-failed")), "보고서.pdf 는 넣지 않았습니다: 파일이 손상되어 열 수 없습니다");
});

test("insertRefusalReason: 보기 전용 사유는 사유 문구 표(diagnosis-messages 의 VIEW_ONLY_CAUSE)를 가공 없이 쓴다 — 「편집을 막았습니다」 없이(과제 12 검토 Minor 2·3)", () => {
  assert.equal(
    insertFailureLine("a.pdf", insertRefusalReason("encryption-mismatch")),
    "a.pdf 는 넣지 않았습니다: 화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다",
  );
  assert.equal(
    insertFailureLine("a.pdf", insertRefusalReason("structure-mismatch")),
    "a.pdf 는 넣지 않았습니다: 화면과 편집 엔진이 이 문서의 구조를 다르게 읽었습니다",
  );
  assert.equal(insertFailureLine("a.pdf", insertRefusalReason("damaged")), "a.pdf 는 넣지 않았습니다: 편집 엔진이 문서 구조를 읽지 못했습니다");
  assert.equal(insertFailureLine("a.pdf", insertRefusalReason("page-count-mismatch")), "a.pdf 는 넣지 않았습니다: 편집 엔진과 화면 표시가 문서의 쪽 수를 다르게 읽었습니다");
});

test("insertRefusalReason: 모든 보기 전용 사유에 비지 않은 이유가 있고 1단계 문장의 앞뒤(보기 전용입니다·할 수 있고)는 들어오지 않는다", () => {
  const reasons: ViewOnlyReason[] = [
    "not-pdf", "damaged", "password-required", "password-incorrect", "undecryptable", "encryption-unverified", "content-undecodable",
    "structure-mismatch", "cancelled", "source-unreadable", "source-missing", "unsafe-unreadable", "unsafe-limit", "unsafe-remnant", "pdfa-unencryptable",
    "content-unwrappable", "object-unwritable", "font-unavailable", "internal", "page-count-mismatch", "encryption-mismatch", "normalize-failed",
  ];
  for (const r of reasons) {
    const text = insertRefusalReason(r);
    assert.ok(text.length > 4, r);
    assert.ok(!text.includes("보기 전용입니다"), r);
    assert.ok(!text.includes("할 수 있고"), r);
    assert.ok(!text.startsWith("(") && !text.endsWith(")"), r);
    assert.ok(!text.includes("막았습니다"), `${r}: 끼워 넣기 문맥에 바탕 문서용 「편집을 막았습니다」가 섞이지 않는다`);
    // not-pdf 는 끼워 넣기에서 따로 「PDF 파일이 아닙니다」(머리 검사의 사유와 같다)
    if (r !== "not-pdf") assert.equal(text, VIEW_ONLY_CAUSE[r], r);
  }
});

test("insertRefusalReason: 쪽을 넣지 못함(insertSource 거절)", () => {
  const r: InsertRefusal = "insert-failed";
  assert.equal(insertRefusalReason(r), "이 파일의 쪽을 넣지 못했습니다");
});

test("고정 문구", () => {
  assert.equal(VIEW_ONLY_INSERT_REASON, "보기 전용 문서에는 다른 PDF 를 끼워 넣을 수 없습니다");
  assert.equal(INSERT_DROP_TEXT, "여기에 놓으면 끼워 넣기");
  assert.equal(INSERT_BUSY_DROP_TEXT, "끼워 넣는 중이라 지금은 놓을 수 없습니다");
  assert.equal(FOLDER_INSERT_TEXT, "폴더는 끼워 넣을 수 없습니다. PDF 파일을 놓아 주세요.");
});

test("insertEncryptionWarning: 과제 7 알림과 같은 문장", () => {
  assert.equal(insertEncryptionWarning("보고서.pdf"), "끼워 넣은 보고서.pdf 의 암호는 결과 파일에 걸리지 않습니다");
});

test("insertLargeText: 합계를 MB 로 말한다(1단계 큰 파일 창의 틀)", () => {
  assert.equal(
    insertLargeText(55 * 1024 * 1024),
    "열어 둔 파일까지 합쳐 55.0MB 입니다. 50MB를 넘으면 느려지거나 메모리가 부족할 수 있습니다.",
  );
});

test("insertStepLabel: 한 파일 안의 단계 이름과 n/N", () => {
  assert.equal(insertStepLabel(1), "1/3 단계: 파일 읽기");
  assert.equal(insertStepLabel(2), "2/3 단계: 열기·확인");
  assert.equal(insertStepLabel(3), "3/3 단계: 화면용 준비");
});

test("insertFailureLine: 이름이 있으면 「이름 는 넣지 않았습니다: 이유」, 없으면 이유만", async () => {
  const { insertFailureLine } = await import("./insert-text.ts");
  assert.equal(insertFailureLine("b.pdf", "빈 파일입니다"), "b.pdf 는 넣지 않았습니다: 빈 파일입니다");
  assert.equal(insertFailureLine("", FOLDER_INSERT_TEXT), FOLDER_INSERT_TEXT);
});

test("insertProgress: 파일 n/N·단계 s/3 를 전체로 환산하고 뒤로 가지 않는다", async () => {
  const { insertProgress } = await import("./insert-text.ts");
  assert.equal(insertProgress(1, 1, 1, 3), 0);
  assert.equal(insertProgress(1, 2, 3, 3), 2 / 6);
  assert.equal(insertProgress(2, 2, 1, 3), 3 / 6);
  assert.ok(insertProgress(2, 2, 3, 3) < 1);
  assert.equal(insertProgress(1, 0, 1, 3), 0);
});

test("최종 검토 Minor 12: insertLandedText — 여러 파일을 넣고 끝난 알림(자리는 0부터 받아 1부터 적는다, 자리 구분)", () => {
  assert.equal(insertLandedText(3, 6, 3), "파일 3개의 쪽 6개를 4번째 자리부터 넣었습니다");
  assert.equal(insertLandedText(2, 1500, 999), "파일 2개의 쪽 1,500개를 1,000번째 자리부터 넣었습니다");
});
