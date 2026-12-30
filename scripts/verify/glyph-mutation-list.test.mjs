// 4단계 C 과제 14 수정 2(m4): 안전 검사 변이 표(glyph-mutation-list.mjs)의 순수 부분 — 변이 적용·TAP 에서 실패한 시험 이름 고르기·표의 모양
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GLYPH_MUTATIONS, failedTests, mutated } from "./glyph-mutation-list.mjs";
import { ROOT } from "./common.mjs";

test("mutated: 바꿀 글이 정확히 한 번 있을 때만 바꾸고 그 줄 번호를 준다, 아니면 error", () => {
  assert.deepEqual(mutated("a\nb x c\nd", { old: "x", new: "y" }), { src: "a\nb y c\nd", line: 2 });
  assert.deepEqual(mutated("x x", { old: "x", new: "y" }), { error: "찾은 수 2" });
  assert.deepEqual(mutated("abc", { old: "x", new: "y" }), { error: "찾은 수 0" });
});

test("failedTests: TAP 의 not ok 줄에서 시험 이름만(파일 단위 줄은 뺀다), 차례 정렬·중복 없음", () => {
  const tap = [
    "TAP version 13",
    "# Subtest: 가 시험",
    "    not ok 1 - 안쪽 시험",
    "not ok 1 - 가 시험",
    "ok 2 - 나 시험",
    "not ok 3 - /x/src/engine/line-encode.test.ts",
    "not ok 4 - src/engine/line-encode.test.ts",
    "not ok 5 - 가 시험",
    "# pass 1",
    "# fail 3",
  ].join("\n");
  assert.deepEqual(failedTests(tap, ["src/engine/line-encode.test.ts"], "/x"), ["가 시험", "안쪽 시험"]);
  assert.deepEqual(failedTests("ok 1 - a\n# fail 0", [], "/x"), []);
});

test("GLYPH_MUTATIONS: 이름이 겹치지 않고, 모든 변이의 바꿀 글이 지금 소스에 정확히 한 번 있으며, 시험 파일이 있다", () => {
  const names = GLYPH_MUTATIONS.map((m) => m.name);
  assert.equal(new Set(names).size, names.length);
  for (const m of GLYPH_MUTATIONS) {
    const r = mutated(readFileSync(join(ROOT, m.file), "utf8"), m);
    assert.ok(!r.error, `${m.name} ${m.file}: ${r.error}`);
    assert.ok(m.tests.length > 0, m.name);
    for (const t of m.tests) readFileSync(join(ROOT, t));
  }
});
