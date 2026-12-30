// 5단계 B3 최종 고침(앱 M-11·M-12, T18 걱정 1): B3 기준선 — 906cef9 전체 실행의 문서별 판정·판정 수·r2 면제 수(셈·문서 이름만, GC29).
// 문서별 PASS→SKIP·합계의 큰 감소·면제 수 늘어남은 실패. --only 실행은 그 문서들만 견주고, 코퍼스 공허는 기록(note)으로 낮춘다.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { baselineOf, compareB3 } from "./redact-b3-baseline.mjs";
import { summarizeB3 } from "./redact-b3-report.mjs";

const crit = (st, n, keptBy) => ({
  r1: { status: st.r1 ?? "PASS", judged: n }, r2: { status: st.r2 ?? "PASS", judged: n, valuesJudged: n, kept: 0, ...(keptBy ? { keptBy } : {}) },
  r3: { status: st.r3 ?? "SKIP", judged: st.r3 === "PASS" ? n : 0 }, r4: { status: st.r4 ?? "PASS", judged: n * 10 },
});
const doc = (name, st = {}, n = 10, keptBy) => ({ name, group: name.startsWith("synthetic") ? "synthetic" : "sample", status: "PASS", criteria: crit(st, n, keptBy) });
const report = { commit: "906cef9", docs: [doc("a.pdf"), doc("b.pdf"), doc("synthetic-b3-remnants.pdf", { r3: "PASS" })] };

test("baselineOf: 합계·문서별 판정·판정 수·면제 수만(말 없음)", () => {
  const b = baselineOf(report);
  assert.deepEqual(b.totals, { r1: 30, r2: 30, r3: 10, r4: 300 });
  assert.deepEqual(b.docs["a.pdf"], { status: { r1: "PASS", r2: "PASS", r3: "SKIP", r4: "PASS" }, judged: { r1: 10, r2: 10, r3: 0, r4: 100 }, keptBy: {} });
  assert.equal(b.commit, "906cef9");
});

test("compareB3: 같으면 문제 없음, PASS→SKIP·큰 감소·면제 늘어남·빠진 문서는 문제", () => {
  const b = baselineOf(report);
  assert.deepEqual(compareB3(b, report.docs).problems, []);
  const skip = compareB3(b, [doc("a.pdf", { r1: "SKIP" }), ...report.docs.slice(1)]).problems;
  assert.ok(skip.some((p) => p.doc === "a.pdf" && /r1 PASS→SKIP/.test(p.what)), JSON.stringify(skip));
  const drop = compareB3(b, [doc("a.pdf", {}, 5), doc("b.pdf", {}, 5), report.docs[2]]).problems;
  assert.ok(drop.some((p) => /합계 r4/.test(p.what)), JSON.stringify(drop));
  assert.deepEqual(compareB3(b, [doc("a.pdf", {}, 9), ...report.docs.slice(1)]).problems, [], "10% 안의 감소는 문제가 아니다");
  const kept = compareB3(b, [doc("a.pdf", {}, 10, { xmp: 2 }), ...report.docs.slice(1)]).problems;
  assert.ok(kept.some((p) => p.doc === "a.pdf" && /r2 면제 xmp 0→2/.test(p.what)));
  assert.ok(compareB3(b, report.docs.slice(1)).problems.some((p) => p.doc === "a.pdf"), "전체 실행에서 빠진 기준선 문서");
});

test("compareB3 --only: 그 문서만 견주고 빠진 문서·다른 문서의 합계는 보지 않는다", () => {
  const b = baselineOf(report);
  assert.deepEqual(compareB3(b, [report.docs[2]], { only: true }).problems, []);
  assert.ok(compareB3(b, [doc("synthetic-b3-remnants.pdf", { r3: "SKIP" })], { only: true }).problems.length > 0);
});

test("summarizeB3: 기준선 문제는 fail, 전체 실행인데 B3 기준선이 없으면 fail, --only 의 코퍼스 공허는 기록(T18 걱정 1)", () => {
  const b = baselineOf(report);
  assert.equal(summarizeB3(report.docs, { baseline: null, b3Baseline: b, leaks: [], only: true }).fail, false);
  assert.equal(summarizeB3([doc("a.pdf", { r1: "SKIP" }), ...report.docs.slice(1)], { baseline: null, b3Baseline: b, leaks: [], only: true }).fail, true);
  assert.equal(summarizeB3(report.docs, { baseline: [], b3Baseline: null, leaks: [], only: false }).fail, true);
  const onlySyn = [doc("synthetic-b3-remnants.pdf", { r3: "PASS" }), { ...doc("c.pdf", { r1: "SKIP", r2: "SKIP", r4: "SKIP" }, 0) }];
  const s = summarizeB3(onlySyn, { baseline: null, b3Baseline: b, leaks: [], only: true });
  assert.deepEqual([s.fail, s.vacuity.filter((v) => v.startsWith("corpus")), s.notes.length > 0], [false, [], true]);
  assert.equal(summarizeB3(onlySyn, { baseline: null, b3Baseline: b, leaks: [], only: false }).fail, true, "전체 실행의 코퍼스 공허는 그대로 실패");
});
