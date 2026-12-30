import assert from "node:assert/strict";
import { test } from "node:test";
import { paragraphSummary } from "./paragraph-summary.ts";

// 이 시험은 문구 표(paragraph-text.ts)를 가져오지 않는다 — 요약은 첫 화면에, 문구 표는 조각에 든다(D38)
test("paragraphSummary(D24): 0 인 항목은 빼고 가운뎃점으로 잇는다", () => {
  assert.equal(paragraphSummary({ total: 0, fallback: 0, overlap: 0 }), "");
  assert.equal(paragraphSummary({ total: 2, fallback: 0, overlap: 0 }), "다시 흘린 문단 2개");
  assert.equal(paragraphSummary({ total: 3, fallback: 1, overlap: 2 }), "다시 흘린 문단 3개 · 대체 글꼴로 찍은 문단 1개 · 겹침을 알고 적용한 문단 2개");
  assert.equal(paragraphSummary({ total: 0, fallback: 1, overlap: 1 }), ""); // total 이 0 이면 다른 셈이 있어도 빈 줄
});
