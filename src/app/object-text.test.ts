import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OBJECT_INSERTING_REASON, OBJECT_NO_DOC_REASON, OBJECT_VIEW_ONLY_REASON, copyStatusText, cutStatusText, duplicateStatusText, objectStatusText, rollbackText,
} from "./object-text.ts";

test("넣기·지우기·바꾸기·순서·붙여넣기 문구(하나는 이름, 여럿은 개수)", () => {
  assert.equal(objectStatusText("add", ["사각형"]), "넣었습니다: 사각형");
  assert.equal(objectStatusText("add", ["사각형", "선"]), "개체 2개를 넣었습니다");
  assert.equal(objectStatusText("remove", ["이미지"]), "지웠습니다: 이미지");
  assert.equal(objectStatusText("remove", ["a", "b", "c"]), "개체 3개를 지웠습니다");
  assert.equal(objectStatusText("change", ["타원"]), "바꿨습니다: 타원");
  assert.equal(objectStatusText("change", ["a", "b"]), "개체 2개를 바꿨습니다");
  assert.equal(objectStatusText("order", ["선"]), "순서를 바꿨습니다: 선");
  assert.equal(objectStatusText("order", ["a", "b"]), "개체 2개의 순서를 바꿨습니다");
  assert.equal(objectStatusText("paste", ["a"]), "개체 1개를 붙여넣었습니다");
  assert.equal(objectStatusText("paste", ["a", "b"]), "개체 2개를 붙여넣었습니다");
});

test("복제·복사·잘라내기·롤백 문구", () => {
  assert.equal(duplicateStatusText(2), "개체 2개를 복제했습니다");
  assert.equal(copyStatusText(1), "개체 1개를 복사했습니다");
  assert.equal(cutStatusText(["사각형"]), "잘라 냈습니다: 사각형");
  assert.equal(cutStatusText(["사각형", "선"]), "개체 2개를 잘라 냈습니다");
  assert.equal(rollbackText("이유"), "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. 이유");
});

test("막힘 문구", () => {
  assert.equal(OBJECT_VIEW_ONLY_REASON, "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다");
  assert.equal(OBJECT_INSERTING_REASON, "PDF 를 끼워 넣는 동안에는 내용을 넣거나 고칠 수 없습니다");
  assert.equal(OBJECT_NO_DOC_REASON, "열린 문서가 없습니다");
});
