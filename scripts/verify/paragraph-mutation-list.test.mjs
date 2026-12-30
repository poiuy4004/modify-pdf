// 문단 변이 표(paragraph-mutation-list.mjs — 5단계 D 과제 16)의 모양: 바꿀 글이 지금 소스에 정확히 한 번, 잡아야 할 시험 이름이 문단 시험에 실제로 있다, 이름이 겹치지 않는다
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./common.mjs";
import { mutated } from "./glyph-mutation-list.mjs";
import { PARAGRAPH_MUTATIONS, paragraphTests } from "./paragraph-mutation-list.mjs";

test("paragraphTests: src/{engine,app,core,ui} 의 paragraph-*.test.ts 와 사각형 판별 시험(path-rect — 고침 3), 쓰기 문 시험(writing-gate·note-gate — 최종 검토 I1), 정렬", () => {
  const files = paragraphTests();
  assert.ok(files.length > 0);
  assert.deepEqual(files, [...files].sort());
  for (const f of files) assert.match(f, /^src\/(engine|app|core|ui)\/(paragraph-[^/]+|path-rect|writing-gate|note-gate)\.test\.ts$/u);
  assert.ok(files.includes("src/engine/paragraph-plan.test.ts") && files.includes("src/app/paragraph-flow.test.ts"));
  assert.ok(files.includes("src/engine/path-rect.test.ts"));
  assert.ok(files.includes("src/ui/writing-gate.test.ts") && files.includes("src/ui/note-gate.test.ts"));
});

test("PARAGRAPH_MUTATIONS: 이름이 겹치지 않고, 모든 변이의 old 가 그 파일에 정확히 한 번 있으며 old !== new", () => {
  const names = PARAGRAPH_MUTATIONS.map((m) => m.name);
  assert.equal(new Set(names).size, names.length);
  for (const m of PARAGRAPH_MUTATIONS) {
    assert.notEqual(m.old, m.new, m.name);
    const r = mutated(readFileSync(join(ROOT, m.file), "utf8"), m);
    assert.ok(!r.error, `${m.name} ${m.file}: ${r.error}`);
  }
});

test("PARAGRAPH_MUTATIONS: 모든 test 가 문단 시험 파일의 시험 이름 일부로 실제로 있다", () => {
  const names = paragraphTests().flatMap((f) => [...readFileSync(join(ROOT, f), "utf8").matchAll(/^test\("((?:[^"\\]|\\.)*)"/gmu)].map((x) => x[1]));
  for (const m of PARAGRAPH_MUTATIONS) assert.ok(names.some((n) => n.includes(m.test)), `${m.name}: "${m.test}" 를 이름에 담은 시험이 없다`);
});

test("PARAGRAPH_MUTATIONS: 계획의 34개(P-a~P-ah)와 과제 16 이 더한 셋(P-ai stampClash·P-aj/P-ak dropRedacted), 고침 1 의 다섯(P-al~P-ap — F1·F2·F3), 고침 2 의 하나(P-aq — 쪽 상자 자르기), 고침 3 의 하나(P-ar — h 닫기), 최종 검토 고침의 하나(P-as — held 로 넘어감)", () => {
  const names = PARAGRAPH_MUTATIONS.map((m) => m.name);
  assert.equal(names.length, 45);
  for (const n of ["P-a", "P-p", "P-ah", "P-ai", "P-aj", "P-ak", "P-al", "P-am", "P-an", "P-ao", "P-ap", "P-aq", "P-ar", "P-as"]) assert.ok(names.includes(n), n);
});
