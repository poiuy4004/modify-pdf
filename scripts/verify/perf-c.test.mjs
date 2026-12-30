// 4단계 C 성능 도구(과제 14 수정 2 — I1)의 시험: [모두 바꾸기] 둘째 걸음 대상(B 표본 + 100곳 문서)과 3초 판정
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphReplaceSampleRecord, glyphReplaceTargets, glyphReplaceVerdict, measureGlyphReplace } from "./perf-c.mjs";
import { buildReplaceFixture } from "./line-fixture.mjs";

test("glyphReplaceTargets: 100곳 문서(알파) + B 표본 행 가운데 찍히지 않은 바꿀 말(missing)이 있는 것만, 바꿀 말은 missing", () => {
  const b = [
    { name: "line-fixture-replace.pdf", kind: "fixture", path: "f.pdf", password: null, query: "alpha", replacement: "omega" },
    { name: "line-fixture-replace-slow.pdf", kind: "slow", path: "s.pdf", password: null, query: "alpha", replacement: "omega" },
    { name: "a.pdf", kind: "sample", path: "a.pdf", password: null, query: "the", replacement: "het", missing: "thЖ", engineAll: 378 },
    { name: "b.pdf", kind: "sample", path: "b.pdf", password: null, query: "또는", replacement: "는또", engineAll: 106 },
  ];
  assert.deepEqual(glyphReplaceTargets(b), [
    { name: "line-fixture-replace.pdf", kind: "fixture", path: "f.pdf", password: null, query: "alpha", replacement: "알파" },
    { name: "a.pdf", kind: "sample", path: "a.pdf", password: null, query: "the", replacement: "thЖ", engineAll: 378 },
  ]);
});

test("glyphReplaceVerdict(수정 2 보충): 3초 판정은 100곳 문서 하나만(B 관례) — 표본은 판정하지 않는다, 행이 없거나 건너뛰면 null", () => {
  assert.equal(glyphReplaceVerdict([{ kind: "fixture", totalMs: 974 }, { kind: "sample", totalMs: 9000 }], 3000), true);
  assert.equal(glyphReplaceVerdict([{ kind: "fixture", totalMs: 3001 }], 3000), false);
  assert.equal(glyphReplaceVerdict([{ kind: "fixture", skip: "시간 한도" }, { kind: "sample", totalMs: 1 }], 3000), null);
  assert.equal(glyphReplaceVerdict([], 3000), null);
});

test("glyphReplaceSampleRecord: 표본 행의 기록(판정 없음) — 곳·합·첫/둘째 걸음과 각각의 100곳당 ms, 건너뛴 행은 이름과 까닭만", () => {
  const rows = [
    { name: "f", kind: "fixture", places: 100, firstMs: 300, secondMs: 700, totalMs: 1000 },
    { name: "a", kind: "sample", places: 400, glyphMissing: 380, accepted: 370, firstMs: 1000, secondMs: 3000, totalMs: 4000 },
    { name: "c", kind: "sample", skip: "시간 한도" },
  ];
  assert.deepEqual(glyphReplaceSampleRecord(rows), [
    { name: "a", places: 400, glyphMissing: 380, accepted: 370, totalMs: 4000, firstMs: 1000, secondMs: 3000, per100Ms: 1000, firstPer100Ms: 250, secondPer100Ms: 750 },
    { name: "c", skip: "시간 한도" },
  ]);
  assert.ok(!("pass" in glyphReplaceSampleRecord(rows)[0]) && !("verdict" in glyphReplaceSampleRecord(rows)[0]));
});

test("measureGlyphReplace: 100곳 문서 — 화면 찾기로 고른 쪽 10, 첫 걸음 100곳 모두 glyph-missing, 둘째 걸음 뒤 모두 받음(대체)", async () => {
  const r = await measureGlyphReplace(await buildReplaceFixture(), null, { query: "alpha", replacement: "알파" });
  assert.equal(r.askedPages, 10);
  assert.equal(r.screenTotal, 100);
  assert.equal(r.glyphMissing, 100);
  assert.equal(r.places, 100);
  assert.equal(r.accepted, 100);
  assert.equal(r.secondPages, 10, "둘째 걸음이 다시 물은 쪽");
  assert.ok(r.totalMs > 0 && r.totalMs === Math.round((r.firstMs + r.secondMs) * 10) / 10);
});
