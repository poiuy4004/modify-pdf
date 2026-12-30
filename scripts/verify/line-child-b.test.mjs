import { test } from "node:test";
import assert from "node:assert/strict";
import { batchErrors, replaceBatches, withFailures } from "./line-child-b.mjs";
import { judgeLineDoc, linesExitCode, summarizeLines } from "./line-report.mjs";

/** 쪽 하나짜리 가짜 문서: 찍히지 않은 글자 바꾸기(missing)만 던진다 */
const fakeDoc = () => ({
  pages: [{ index: 0, lines: [{ line: 0, text: "ab ab" }] }],
  state: { lineEdits: {} },
  session: {
    lineReplace: async (_id, page, { replacement }) => {
      if (replacement === "aЖ") throw new Error("엔진 오류(시험)");
      return { page, block: null, places: [], changes: [] };
    },
  },
});
const query = { query: "ab", replacement: "ba", missing: "aЖ", count: 2 };

test("replaceBatches(과제 12 수정 1 — I1): missing 이 던져도 replace 결과는 남고, 오류는 따로 돌려준다", async () => {
  const { replace, missing } = await replaceBatches(fakeDoc(), { workDir: "." }, query);
  assert.equal(replace.error, undefined);
  assert.equal(replace.results.length, 1);
  assert.match(missing.error, /엔진 오류/);
  assert.deepEqual(batchErrors([replace, missing]).map((e) => e.reason), ["b-replace-missing: 묶음 오류: 엔진 오류(시험)"]);
});

test("묶음 오류(과제 12 수정 1 — I1): 오류 행을 bScreen 에 실으면 문서는 FAIL, 종료 코드 1", async () => {
  const { replace, missing } = await replaceBatches(fakeDoc(), { workDir: "." }, query);
  const screen = withFailures({ status: "PASS", count: 3, failures: [] }, batchErrors([{ label: "b-bold", error: "x" }, replace, missing]));
  assert.equal(screen.status, "FAIL");
  assert.equal(screen.failures.length, 2);
  const doc = { name: "a.pdf", criteria: { bScreen: { ...screen, reason: "묶음 오류" } } };
  const verdict = judgeLineDoc(doc);
  assert.equal(verdict.status, "FAIL");
  assert.equal(linesExitCode(summarizeLines([{ ...doc, ...verdict }])), 1);
  assert.equal(withFailures({ status: "PASS", count: 1, failures: [] }, []).status, "PASS", "오류가 없으면 그대로");
});

test("runB 배선(과제 12 재검토 Minor 3): 서식 묶음 셋과 바꾸기 둘이 오류면 bScreen 에 다섯 행·갈래 기준과 bReplace 는 FAIL — 통과로 새지 않는다", async () => {
  const { runB } = await import("./line-child-b.mjs");
  const doc = {
    pages: [{ index: 0, lines: [{ line: 0, text: "ab ab cd", block: null, fill: "#000000", size: 10 }] }],
    state: { lineEdits: {} },
    facts: { printed: new Map([["base", new Map([..."ab cd"].map((c) => [c, 1]))]]) },
    session: { lineReplace: async () => { throw new Error("엔진 오류(시험)"); } },
  };
  const tools = {
    // 서식 묶음은 runBatch 를 감싸는 timed 에서 던지게 한다(묶음 오류 길) — 나머지는 그대로 돌린다
    timed: (key, fn) => (key === "b-batches" ? Promise.reject(new Error("묶음 오류(시험)")) : fn()),
    guarded: async (fn) => { try { return await fn(); } catch (e) { return { status: "FAIL", count: 0, failures: [], reason: String(e) }; } },
    withReason: (c) => c,
  };
  const { criteria } = await runB(doc, { name: "a.pdf", workDir: "." }, new Uint8Array(0), [], tools, []);
  assert.equal(criteria.bScreen.status, "FAIL");
  assert.deepEqual(criteria.bScreen.failures.map((f) => f.reason.split(":")[0]).sort(), ["b-bold", "b-color", "b-replace", "b-replace-missing", "b-size"]);
  for (const k of ["bColor", "bBold", "bSize", "bReplace"]) assert.equal(criteria[k].status, "FAIL", k);
  assert.match(criteria.bColor.reason, /묶음 오류/);
});
