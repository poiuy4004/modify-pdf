import { test } from "node:test";
import assert from "node:assert/strict";
import { LINE_CRITERIA, judgeLineDoc, linesExitCode, linesMarkdown, refusalTable, summarizeLines } from "./line-report.mjs";

const doc = (name, criteria, extra = {}) => ({ name, group: "sample", criteria, ...extra });
const pass = (n = 1) => ({ status: "PASS", count: n });

test("기준별 합산: 통과·실패·기록·없음", () => {
  const docs = [
    doc("a.pdf", { keep: pass(3), retype: pass(), relayout: { status: "RECORD", count: 4 } }),
    doc("b.pdf", { keep: { status: "FAIL", count: 2, failures: [{ page: 1, line: 4, reason: "원점 0.2pt" }] }, retype: { status: "NONE", count: 0 } }),
  ].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  const s = summarizeLines(docs);
  assert.deepEqual(s.per.keep, { pass: 1, fail: 1, record: 0, none: 0, count: 5, failDocs: ["b.pdf"] });
  assert.deepEqual(s.per.retype, { pass: 1, fail: 0, record: 0, none: 1, count: 1, failDocs: [] });
  assert.equal(s.per.relayout.record, 1);
  assert.equal(s.fail, 1);
  assert.deepEqual(s.failures, [{ doc: "b.pdf", criterion: "keep", page: 1, line: 4, reason: "원점 0.2pt" }]);
});

test("까닭별 거절 비율 표: LineRefusal 마다, blocked 는 LineBlock 마다", () => {
  const docs = [
    doc("a.pdf", {}, { judged: { total: 10, ok: 6, refusals: { "glyph-missing": 3, blocked: 1 }, blocks: { form: 1 } } }),
    doc("b.pdf", {}, { judged: { total: 10, ok: 8, refusals: { "glyph-missing": 1, blocked: 1 }, blocks: { "": 1 } } }),
  ];
  const t = refusalTable(docs);
  assert.equal(t.total, 20);
  assert.equal(t.ok, 14);
  assert.deepEqual(t.reasons["glyph-missing"], { count: 4, ratio: 0.2 });
  assert.deepEqual(t.reasons.blocked, { count: 2, ratio: 0.1 });
  assert.deepEqual(t.blocks, { form: 1, "(쪽 수준)": 1 });
});

test("종료 코드: 통과 기준의 실패나 자식 오류가 있으면 1, 기록 기준·돌리지 못한 표본만이면 0", () => {
  const ok = [doc("a.pdf", { keep: pass(), relayout: { status: "FAIL", count: 1 } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.equal(linesExitCode(summarizeLines(ok)), 0); // 7① 은 기록 기준이라 FAIL 이어도 종료 코드에 들지 않는다
  const skipped = [{ name: "big.pdf", group: "sample", timedOut: true }].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.equal(skipped[0].status, "SKIP");
  assert.equal(linesExitCode(summarizeLines(skipped)), 0);
  const bad = [doc("a.pdf", { push: { status: "FAIL", count: 1, failures: [] } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.equal(linesExitCode(summarizeLines(bad)), 1);
  const crashed = [{ name: "c.pdf", group: "fixture", fail: "boom" }].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.equal(linesExitCode(summarizeLines(crashed)), 1);
});

test("보고서: 기준마다 한 절과 문서별 표", () => {
  const docs = [doc("a.pdf", { keep: pass() })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  const md = linesMarkdown({ date: "2026-12-22", exitCode: 0, elapsedMs: 1000, maxRss: 0, summary: summarizeLines(docs), refusals: refusalTable(docs), docs, extra: {} });
  for (const [, label] of LINE_CRITERIA) assert.match(md, new RegExp(`## ${label.replace(/[()]/g, "\\$&")}`));
  assert.match(md, /\| a\.pdf \|/);
});

test("B 기준(과제 12, 수정 1 에서 4 를 통과 기준으로): 보고서에 B 줄이 들고, 종료 코드에는 B 의 통과 기준(1 B·3·4·5·6·10·크기 밀기)만 든다", async () => {
  const { B_CRITERIA, B_PASS_KEYS, refusalTableB } = await import("./line-report.mjs");
  assert.deepEqual([...B_PASS_KEYS].sort(), ["bColor", "bCrypt", "bOrphan", "bOthers", "bReadable", "bScreen", "bSize"]);
  for (const k of ["bBold", "bReplace", "bFindDiff", "bRevert"]) assert.ok(B_CRITERIA.some(([key, , p]) => key === k && p === false), k);
  for (const k of B_PASS_KEYS) {
    const bad = [doc("a.pdf", { [k]: { status: "FAIL", count: 1, failures: [] } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
    assert.equal(linesExitCode(summarizeLines(bad)), 1, k);
  }
  const rec = [doc("a.pdf", { bBold: { status: "FAIL", count: 1, failures: [] }, bFindDiff: { status: "RECORD", count: 3 } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.equal(linesExitCode(summarizeLines(rec)), 0);
  const docs = [doc("a.pdf", { bColor: pass(2) }, { judgedB: { color: { total: 4, ok: 2, refusals: { "format-ops": 2 }, blocks: {} }, size: { total: 2, ok: 1, refusals: { "format-overflow": 1 }, blocks: {} } } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  const t = refusalTableB(docs);
  assert.deepEqual(t.color.reasons["format-ops"], { count: 2, ratio: 0.5 });
  const md = linesMarkdown({ date: "2026-12-22", exitCode: 0, elapsedMs: 1000, maxRss: 0, summary: summarizeLines(docs), refusals: refusalTable(docs), refusalsB: t, docs, extra: {} });
  for (const [, label] of B_CRITERIA) assert.match(md, new RegExp(`## ${label.replace(/[()·]/g, "\\$&")}`));
  assert.match(md, /## B 서식 판정의 거절 — 갈래·까닭별/);
  assert.match(md, /format-overflow/);
});

test("전역 하한(과제 12 수정 1): floor 면 B 통과 기준·10 마다 문서 하나 이상이 PASS 여야 한다 — 모두 NONE 이면 종료 코드 1", async () => {
  const { FLOOR_KEYS } = await import("./line-report.mjs");
  assert.ok(FLOOR_KEYS.includes("bCrypt") && FLOOR_KEYS.includes("crypt"));
  const all = Object.fromEntries(FLOOR_KEYS.map((k) => [k, { status: "PASS", count: 1, failures: [] }]));
  const ok = [doc("a.pdf", all)].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  assert.deepEqual(summarizeLines(ok, { floor: true }).floorFails, []);
  assert.equal(linesExitCode(summarizeLines(ok, { floor: true })), 0);
  const none = [doc("a.pdf", { ...all, bCrypt: { status: "NONE", count: 0, failures: [] } })].map((d) => ({ ...d, ...judgeLineDoc(d) }));
  const s = summarizeLines(none, { floor: true });
  assert.deepEqual(s.floorFails, ["bCrypt"]);
  assert.equal(linesExitCode(s), 1);
  assert.equal(linesExitCode(summarizeLines(none)), 0, "floor 가 없으면(--only) 하한을 보지 않는다");
  assert.match(linesMarkdown({ date: "d", exitCode: 1, elapsedMs: 0, maxRss: 0, summary: s, refusals: refusalTable(none), docs: none, extra: {} }), /전역 하한 실패: bCrypt/);
});
