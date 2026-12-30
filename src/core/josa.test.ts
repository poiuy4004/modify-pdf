// 목적격 조사 을/를을 앞말의 받침(읽는 소리)으로 고른다(과제 13 검토 Minor 4 — 「을(를)」 기계적 조사를 걷는다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { withObjectParticle } from "./josa.ts";

test("한글로 끝나면 받침으로: 받침 있으면 을, 없으면 를", () => {
  assert.equal(withObjectParticle("연말정산"), "연말정산을");
  assert.equal(withObjectParticle("보고서"), "보고서를");
  assert.equal(withObjectParticle("부록 1편"), "부록 1편을");
});

test("영문자로 끝나면 알파벳 이름의 소리로(l·m·n 은 받침, 그 밖은 없음): .pdf 는 「에프」라 를", () => {
  assert.equal(withObjectParticle("보고서.pdf"), "보고서.pdf를");
  assert.equal(withObjectParticle("report.PDF"), "report.PDF를");
  assert.equal(withObjectParticle("form"), "form을");
  assert.equal(withObjectParticle("plan"), "plan을");
  assert.equal(withObjectParticle("final"), "final을");
});

test("숫자로 끝나면 숫자 이름의 소리로(영·일·삼·육·칠·팔은 받침)", () => {
  assert.equal(withObjectParticle("문서 0"), "문서 0을");
  assert.equal(withObjectParticle("문서 1"), "문서 1을");
  assert.equal(withObjectParticle("문서 2"), "문서 2를");
  assert.equal(withObjectParticle("문서 3"), "문서 3을");
  assert.equal(withObjectParticle("문서 5"), "문서 5를");
  assert.equal(withObjectParticle("문서 6"), "문서 6을");
  assert.equal(withObjectParticle("문서 9"), "문서 9를");
});

test("끝의 닫는 괄호·따옴표·공백은 건너뛰고 그 앞 글자로 본다", () => {
  assert.equal(withObjectParticle("보고서(최종)"), "보고서(최종)을");
  assert.equal(withObjectParticle("「계약서」"), "「계약서」를");
});

test("소리를 알 수 없는 끝(기호·이모지·한자·빈 이름)은 「을(를)」", () => {
  assert.equal(withObjectParticle("v2_#"), "v2_#을(를)");
  assert.equal(withObjectParticle("報告"), "報告을(를)");
  assert.equal(withObjectParticle(""), "을(를)");
});

test("최종 검토 Minor 7: 끝이 확장자면 그 확장자를 읽는 소리로 — .zip(집)은 을, .pdf(피디에프)는 를", () => {
  assert.equal(withObjectParticle("보고서-나누기.zip"), "보고서-나누기.zip을");
  assert.equal(withObjectParticle("보고서-편집.pdf"), "보고서-편집.pdf를");
  assert.equal(withObjectParticle("A.ZIP"), "A.ZIP을");
});
