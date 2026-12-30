// 판정 경로 재측정의 순수 셈(judge-reader-report.mjs)만 시험한다 — 파일을 읽지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRow, distribution, gateVerdict, groupTable, judgeableCounts, summaryMarkdown, twoPathDistance } from "./judge-reader-report.mjs";
import { pathFromDrawOps } from "../../src/judge/pdf-glyph-table.ts";

const F32 = { float16: 0, float32: 100 };

const row = (group, recorded, now, status = "ok") => ({ group, status, recorded, now });
const many = (n, make) => Array.from({ length: n }, make);
/** 표본 하한을 꼭 채운 행들(모두 판정이 같음) */
const enough = () => [...many(10, () => row("same", "accept", "accept")), ...many(15, () => row("neighbor", "reject", "reject")), ...many(30, () => row("other", "reject", "reject"))];

test("compareRow: 같음 계열은 다르면 어긋남, 이웃·남은 reject → accept 만 어긋남, 열지 못한 행은 비교하지 않음", () => {
  assert.deepEqual(compareRow(row("same", "accept", "accept")), { equal: true, breach: false, note: null });
  assert.deepEqual(compareRow(row("same-assumed", "accept", "unknown")), { equal: false, breach: true, note: "accept → unknown" });
  assert.equal(compareRow(row("neighbor", "reject", "accept")).breach, true);
  assert.equal(compareRow(row("other", "reject", "unknown")).breach, false);
  assert.equal(compareRow(row("other", "unknown", "accept")).breach, false);
  assert.equal(compareRow(row("diffver", "reject", "accept")).breach, false);
  assert.deepEqual(compareRow(row("same", "accept", "reject", "missing")), { equal: null, breach: false, note: null });
});

test("gateVerdict: 셋 모두 통과면 통과", () => {
  const g = gateVerdict(enough(), many(100, () => 0.1), F32);
  assert.equal(g.verdict, "통과");
  assert.deepEqual(g.sample, { same: 10, neighbor: 15, other: 30, enough: true });
});

test("gateVerdict ⓪: 하한보다 하나 적으면(열지 못함·바뀜은 세지 않음) 판정 불가", () => {
  const rows = enough();
  rows[0] = { ...rows[0], status: "changed" };
  assert.equal(gateVerdict(rows, [0], F32).verdict, "판정 불가(표본 부족)");
  const rows2 = enough();
  rows2.push(row("same-assumed", "accept", "accept", "missing"));
  rows2[11] = { ...rows2[11], status: "missing" }; // 이웃 14
  assert.equal(gateVerdict(rows2, [0], F32).verdict, "판정 불가(표본 부족)");
});

test("gateVerdict ⓐ: 같음 계열 하나라도 다르거나 남의 reject 가 accept 면 막힘", () => {
  const rows = enough();
  rows[3] = row("same", "accept", "reject");
  assert.equal(gateVerdict(rows, [0], F32).verdict, "막힘");
  const rows2 = enough();
  rows2.push(row("other", "reject", "accept"));
  const g = gateVerdict(rows2, [0], F32);
  assert.deepEqual([g.verdict, g.a.breaches], ["막힘", 1]);
  const rows3 = enough();
  rows3.push(row("other", "reject", "unknown"));
  assert.equal(gateVerdict(rows3, [0], F32).verdict, "통과");
});

test("gateVerdict ⓑ: 0.5‰ 이하가 99% 미만이면 막힘(정확히 99% 는 통과, 경계 0.5 포함)", () => {
  const at = (bad) => gateVerdict(enough(), [...many(100 - bad, () => 0.5), ...many(bad, () => 0.5001)], F32);
  assert.equal(at(1).verdict, "통과");
  assert.equal(at(2).verdict, "막힘");
  assert.equal(gateVerdict(enough(), [Infinity, ...many(99, () => 0)], F32).verdict, "통과");
  assert.equal(gateVerdict(enough(), [], F32).verdict, "막힘", "글자가 없으면 ⓑ 를 확인하지 못한 것");
});

test("gateVerdict 개정 1: Float16 경로가 하나라도 있거나 Float32 가 하나도 없으면 막힘", () => {
  assert.equal(gateVerdict(enough(), [0], { float16: 1, float32: 99 }).verdict, "막힘");
  assert.equal(gateVerdict(enough(), [0], { float16: 0, float32: 0 }).verdict, "막힘");
});

test("judgeableCounts 개정 1: 다시 연 행 가운데 판정 가능 수가 선행 측정의 95% 이상", () => {
  const base = many(20, () => row("other", "reject", "reject"));
  assert.deepEqual(judgeableCounts(base), { recorded: 20, now: 20, ratio: 1, pass: true });
  const one = [...base.slice(1), row("other", "reject", "unknown")];
  assert.equal(judgeableCounts(one).pass, true, "19/20 = 95%");
  const two = [...base.slice(2), row("other", "reject", "unknown"), row("other", "reject", "unknown")];
  assert.equal(judgeableCounts(two).pass, false);
  assert.equal(judgeableCounts([...base, row("other", "unknown", "unknown"), row("other", "reject", "unknown", "missing")]).recorded, 20, "선행 unknown·열 수 없음은 세지 않는다");
  const rows = enough();
  rows.push(...many(3, () => row("other", "reject", "unknown")));
  assert.equal(gateVerdict(rows, [0], F32).verdict, "막힘", "58/55+3 < 95%");
});

test("gateVerdict 검토 수정 1: 문 그룹의 오류 행이 하나라도 있으면 막힘(다른 그룹·열 수 없음은 아님)", () => {
  const rows = enough();
  rows.push(row("neighbor", "reject", null, "error"));
  const g = gateVerdict(rows, [0], F32);
  assert.deepEqual([g.verdict, g.errors.n], ["막힘", 1]);
  const other = enough();
  other.push(row("repack", "accept", null, "error"), row("same", "accept", null, "missing"));
  assert.equal(gateVerdict(other, [0], F32).verdict, "통과");
});

test("gateVerdict 검토 수정 1: Float16Array 가 없던 자식이 있거나 하나도 재지 못했으면 판정 불가", () => {
  assert.equal(gateVerdict(enough(), [0], F32, [true, null, true]).verdict, "통과");
  assert.equal(gateVerdict(enough(), [0], F32, [true, false]).verdict, "판정 불가(Float16Array 없는 환경)");
  assert.equal(gateVerdict(enough(), [0], F32, [null]).verdict, "판정 불가(Float16Array 없는 환경)");
});

test("gateVerdict 검토 수정 1: 짝 없는 코드(∞ 로 넣음)도 ⓑ 분모에 든다", () => {
  assert.equal(gateVerdict(enough(), [...many(98, () => 0), Infinity, Infinity], F32).verdict, "막힘");
});

test("distribution: 문턱마다 그 이하 비율과 최댓값", () => {
  const d = distribution([0, 0.2, 0.5, 1.5, Infinity]);
  assert.deepEqual(d.le, { "0.1": 0.2, "0.25": 0.4, "0.5": 0.6, "1": 0.6, "2": 0.8 });
  assert.equal(d.max, Infinity);
  assert.deepEqual(distribution([]), { n: 0, le: { "0.1": null, "0.25": null, "0.5": null, "1": null, "2": null }, max: null });
});

test("twoPathDistance·pathFromDrawOps: 둘 다 잉크 없으면 0, 한쪽만·모름이면 ∞, 같은 경로는 0", () => {
  const sq = pathFromDrawOps([0, 0, 0, 1, 0.5, 0, 1, 0.5, 0.5, 4]);
  assert.deepEqual(sq, [["M", 0, 0], ["L", 0.5, 0], ["L", 0.5, 0.5], ["Z"]]);
  assert.equal(twoPathDistance([], []), 0);
  assert.equal(twoPathDistance([["M", 0, 0], ["Z"]], []), 0, "홀로 선 점은 잉크가 아니다");
  assert.equal(twoPathDistance(sq, []), Infinity);
  assert.equal(twoPathDistance(sq, null), Infinity);
  assert.equal(twoPathDistance(sq, sq), 0);
});

test("groupTable·summaryMarkdown: 첫 줄은 문 판정", () => {
  const rows = [...enough(), row("diffver", "reject", "accept"), row("repack", "accept", "accept", "missing")];
  const groups = groupTable(rows);
  assert.deepEqual(groups.diffver, { rows: 1, ok: 1, missing: 0, changed: 0, error: 0, equal: 0, differ: 1, breach: 0, now: { accept: 1 } });
  assert.equal(groups.repack.missing, 1);
  const md = summaryMarkdown({ gate: gateVerdict(rows, [0], F32), groups, distances: distribution([0]), changed: [], notes: ["메모"] });
  assert.equal(md.split("\n")[0], "문: 통과");
});
