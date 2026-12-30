// 5단계 B3 과제 17: B3 요약·B2 비회귀·새 internal·보고의 심은 말 확인(GC29) 시험
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { b2Regressions, newInternals, summarizeB3 } from "./redact-b3-report.mjs";
import { plantedLeaks } from "./redact-b3-checks.mjs";
import { baselineOf } from "./redact-b3-baseline.mjs";
import { judgeRedactDoc, redactExitCode, summarizeRedact } from "./redact-report.mjs";

const area = (o) => ({ id: 1, kind: "line", rect: [1, 2, 3, 4], open: true, reasons: [], glyphs: 5, ...o });
const doc = (o) => ({
  name: "a.pdf", status: "PASS", judgedAreas: 1, blocked: { areas: 1, blocked: 0 }, picks: [{ page: 1, areas: [area({})] }],
  criteria: { c1: { status: "PASS" }, r1: { status: "PASS", judged: 2 }, r2: { status: "PASS", judged: 1, valuesJudged: 1 }, r3: { status: "PASS", judged: 1 }, r4: { status: "PASS", judged: 3 } },
  group: "sample", b3: { remnantMs: 4, remnants: { terms: 2 } }, ...o,
});

test("B2 비회귀: 열린 영역이 막히거나 B2 셈·기준이 바뀌면 문서 id 로 적는다", () => {
  assert.deepEqual(b2Regressions([doc({})], [doc({})]), []);
  const blocked = doc({ picks: [{ page: 1, areas: [area({ open: false })] }], blocked: { areas: 1, blocked: 1 }, judgedAreas: 0 });
  const got = b2Regressions([doc({})], [blocked]);
  assert.ok(got.some((x) => x.doc === "a.pdf" && /막힘/.test(x.what)));
  assert.ok(got.some((x) => /셈/.test(x.what)));
  assert.ok(b2Regressions([doc({})], [doc({ criteria: { ...doc({}).criteria, c1: { status: "FAIL" } } })]).some((x) => /c1/.test(x.what)));
  // r 기준(B3)의 변화는 B2 비회귀가 아니다
  assert.deepEqual(b2Regressions([doc({})], [doc({ criteria: { ...doc({}).criteria, r2: { status: "FAIL", judged: 1 } } })]), []);
  // 기준선에 없는 문서(합성 B3)는 견주지 않는다
  assert.deepEqual(b2Regressions([doc({})], [doc({ name: "a.pdf" }), doc({ name: "synthetic-b3-remnants.pdf" })]), []);
  // 고침 1 M5: 그림·폼 객체 셈, formTwice, 길 셈, 막힘 까닭도 견준다. 전체 실행에서 기준선 문서가 빠지면 적는다
  assert.ok(b2Regressions([doc({ imageObjectsKept: 0 })], [doc({ imageObjectsKept: 1 })]).some((x) => /imageObjectsKept/.test(x.what)));
  assert.ok(b2Regressions([doc({ vacuity: { "inline.half": { stepped: 1 } } })], [doc({ vacuity: { "inline.half": { stepped: 0 } } })]).some((x) => /vacuity/.test(x.what)));
  const why = (r) => doc({ picks: [{ page: 1, areas: [area({ open: false, reasons: [r] })] }] });
  assert.ok(b2Regressions([why("form")], [why("image")]).some((x) => /까닭/.test(x.what)));
  assert.ok(b2Regressions([doc({}), doc({ name: "b.pdf" })], [doc({})], { full: true }).some((x) => x.doc === "b.pdf"));
  assert.deepEqual(b2Regressions([doc({}), doc({ name: "b.pdf" })], [doc({})], { full: false }), []);
});

test("새 internal: 기준선에 없던 internal 오류를 문서 이름으로만 적는다 — 기준선의 internal 과 까닭이 다르면 새 것(고침 1 M10)", () => {
  assert.deepEqual(newInternals([doc({})], [doc({ status: "FAIL", reason: "검증 자식 프로세스 오류: internal: x" })]), ["a.pdf"]);
  assert.deepEqual(newInternals([doc({ status: "FAIL", reason: "internal: x 12쪽" })], [doc({ status: "FAIL", reason: "internal: x 3쪽" })]), []);
  assert.deepEqual(newInternals([doc({ status: "FAIL", reason: "internal: x" })], [doc({ status: "FAIL", reason: "internal: y" })]), ["a.pdf"]);
  assert.deepEqual(newInternals([doc({})], [doc({})]), []);
});

test("B3 요약: 공허(판정 0)·회귀·internal·말 새어 나감이 있으면 fail, 종료 코드에 들어간다", () => {
  const syn = doc({ name: "synthetic-b3-remnants.pdf", group: "synthetic" });
  const b3Baseline = baselineOf({ docs: [doc({}), syn] });
  const ok = summarizeB3([doc({}), syn], { baseline: [doc({})], b3Baseline, leaks: [] });
  assert.equal(ok.fail, false);
  assert.deepEqual(ok.vacuity, []);
  assert.equal(ok.remnantMs.max, 4);
  const s = summarizeRedact([doc({})]);
  assert.equal(redactExitCode({ ...s, b3: ok }), 0);
  const vac = summarizeB3([doc({ criteria: { r1: { status: "SKIP", judged: 0 } } }), syn], { baseline: [doc({})], b3Baseline, leaks: [] });
  assert.equal(vac.fail, true);
  assert.ok(vac.vacuity.includes("corpus:r1"));
  assert.equal(redactExitCode({ ...s, b3: vac }), 1);
  assert.equal(summarizeB3([doc({})], { baseline: null, leaks: ["kim7731"] }).fail, true);
  assert.equal(summarizeB3([doc({})], { baseline: null, leaks: [] }).baseline, false);
  // 고침 1 M5: 전체 실행인데 기준 보고가 없으면 fail. 일부 문서 실행은 기록만
  assert.equal(summarizeB3([doc({}), syn], { baseline: null, leaks: [], only: false }).fail, true);
  assert.equal(summarizeB3([doc({}), syn], { baseline: null, leaks: [], only: true }).fail, false);
  // 고침 1 I4·I5: 면제한 값 수·암호 문서의 16-① 못 견줌 수를 요약에 둔다
  const kept = doc({ criteria: { ...doc({}).criteria, r2: { status: "PASS", judged: 1, valuesJudged: 1, kept: 2, pristineNull: true } } });
  const s2 = summarizeB3([kept], { baseline: null, leaks: [], only: true });
  assert.deepEqual([s2.kept, s2.pristineNull], [2, 1]);
});

test("자식이 출력에서 말을 지웠으면(termLeak) 문서는 FAIL(고침 1 I7)", () => {
  assert.equal(judgeRedactDoc(doc({ b3: { termLeak: 1 } })).status, "FAIL");
  assert.equal(judgeRedactDoc(doc({ b3: { termLeak: 0 } })).status, "PASS");
});

test("GC29: 가짜 실행의 보고 JSON 에 심은 말이 없다(셈·쪽·id 만)", () => {
  const s = summarizeB3([doc({ name: "synthetic-b3-remnants.pdf" })], { baseline: null, leaks: [] });
  const json = JSON.stringify({ summary: s, docs: [doc({})] });
  assert.deepEqual(plantedLeaks(json), []);
  assert.doesNotMatch(json, /kim7731|KIM-7731/u);
  assert.deepEqual(plantedLeaks(`${json} KIM-7731`), ["KIM-7731", "kim-7731"]);
});
