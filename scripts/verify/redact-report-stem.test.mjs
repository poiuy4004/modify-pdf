// 5단계 B3 최종 고침: 보고 이름(--name=)과 덮지 않기 — 같은 날 전체 실행 보고(redact-<날짜>.json)를 새 실행이 덮어 앞 기록이 사라지던 것
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { reportStem } from "./redact-report-stem.mjs";

test("reportStem: 기본 이름, --only 는 시각, --name 은 그 이름, 이미 있으면 시각을 붙인다", () => {
  const none = () => false;
  assert.equal(reportStem({ dir: "d", date: "2026-12-29", only: null, name: null, time: "101010", exists: none }), "d/redact-2026-12-29");
  assert.equal(reportStem({ dir: "d", date: "2026-12-29", only: ["a.pdf"], name: null, time: "101010", exists: none }), "d/redact-2026-12-29-only-101010");
  assert.equal(reportStem({ dir: "d", date: "2026-12-29", only: null, name: "final", time: "101010", exists: none }), "d/redact-2026-12-29-final");
  const taken = (p) => p === "d/redact-2026-12-29.json";
  assert.equal(reportStem({ dir: "d", date: "2026-12-29", only: null, name: null, time: "101010", exists: taken }), "d/redact-2026-12-29-101010");
  assert.throws(() => reportStem({ dir: "d", date: "2026-12-29", only: null, name: "../x", time: "1", exists: none }), /이름/);
  // 5단계 C 과제 17: verify:forms 는 앞말만 다르다
  assert.equal(reportStem({ dir: "d", date: "2026-12-29", only: null, name: "t", time: "1", exists: none, prefix: "forms" }), "d/forms-2026-12-29-t");
});
