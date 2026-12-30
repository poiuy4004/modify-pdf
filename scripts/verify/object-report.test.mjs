import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeObjectDoc, mutationOutcome, objectsExitCode, objectsMarkdown, summarizeObjects } from "./object-report.mjs";

const report = (mutations) => ({ date: "2026-12-21", only: null, exitCode: 1, elapsedMs: 0, maxRss: 0, summary: summarizeObjects([]), coords: null, mutations, docs: [] });

test("대조 변형 자식이 실패·시간 초과·메모리 초과면 보고서가 죽지 않고 그 까닭을 적는다(최종 검토 A.m5)", () => {
  for (const [m, want] of [[{ fail: "자식 프로세스 출력 없음: boom" }, "자식 프로세스 출력 없음: boom"], [{ timedOut: true, rssExceeded: false }, "시간 한도"], [{ timedOut: false, rssExceeded: true }, "메모리 한도"]]) {
    const md = objectsMarkdown(report(m));
    assert.match(md, new RegExp(`돌리지 못함 — ${want}`));
    assert.equal(mutationOutcome(m).allCaught, false);
  }
  assert.match(objectsMarkdown(report(null)), /## 대조 변형\n\n돌리지 않음/);
});

test("대조 변형 판정: 다 잡았을 때만 통과, 돌리지 못했으면 종료 코드 1", () => {
  const s = summarizeObjects([]);
  const ok = { allCaught: true, mutations: [{ name: "a", before: "PASS", after: "FAIL", caught: true }] };
  assert.equal(objectsExitCode(s, null, mutationOutcome(ok)), 0);
  assert.equal(objectsExitCode(s, null, mutationOutcome({ timedOut: true })), 1);
  assert.equal(mutationOutcome(null), null);
});

test("기준 10 의 재지 못함(NONE)은 실패도 통과도 아니고 따로 센다", () => {
  const r = { criteria: { screen: { status: "PASS" }, lines: { status: "NONE", note: "고칠 수 있는 줄 없음" } } };
  assert.equal(judgeObjectDoc(r).status, "PASS");
  const s = summarizeObjects([{ name: "a", status: "PASS", ...r }]);
  assert.deepEqual([s.per.lines.pass, s.per.lines.fail, s.per.lines.none], [0, [], 1]);
  assert.equal(judgeObjectDoc({ criteria: { lines: { status: "FAIL", reason: "x" } } }).status, "FAIL");
});
