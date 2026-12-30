// 5단계 B1 과제 13 ⑨: 가리기 변이 표(redact-mutation-list.mjs)의 모양 — 이름이 겹치지 않고, 바꿀 글이 지금 소스에 정확히 한 번 있으며, 돌릴 시험 파일이 있다.
// 5단계 B2 과제 11: R19~R40(과제 12 앞 고침에서 R41, 그 고침 1 에서 R42~R48, 고침 2 에서 R49~R52, 최종 고침에서 R53~R59 더함) 은 저마다 그 변이를 잡을 시험 파일(test)을 적고, 그 파일이 있어야 한다.
// 5단계 B3 과제 17: R60~R71(남은 곳 찾기·지우기)을 더했다. 고침 2 에서 검증기 민감도 R72~R77, 최종 고침에서 R78(두 원본 추출·나누기) — 모두 78, 이름 R1~R78. 민감도 변이는 실패해야 할 합성 기준(expect)을 적는다. 가리기 시험 목록에 remnant-·scrub- 시험도 든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./common.mjs";
import { mutated } from "./glyph-mutation-list.mjs";
import { REDACT_MUTATIONS, redactTests } from "./redact-mutation-list.mjs";

test("REDACT_MUTATIONS: B1 열여덟과 B2 R19~R59·B3 R60~R78, 이름이 겹치지 않고 모든 바꿀 글이 지금 소스에 정확히 한 번 있다", () => {
  assert.equal(REDACT_MUTATIONS.length, 78);
  const names = REDACT_MUTATIONS.map((m) => m.name);
  assert.deepEqual(names, Array.from({ length: 78 }, (_, i) => `R${i + 1}`));
  for (const m of REDACT_MUTATIONS) {
    const r = mutated(readFileSync(join(ROOT, m.file), "utf8"), m);
    assert.ok(!r.error, `${m.name} ${m.file}: ${r.error}`);
  }
});

test("REDACT_MUTATIONS: R19~R78 은 저마다 잡을 시험 파일을 적고 그 파일이 있다(엔진 *.test.ts, 민감도 R72~R76·R78 은 합성 B3 시험과 실패해야 할 기준)", () => {
  for (const m of REDACT_MUTATIONS.slice(18)) {
    assert.equal(typeof m.test, "string", `${m.name} 시험 파일 없음`);
    const n = Number(m.name.slice(1));
    const synthetic = (n >= 72 && n <= 76) || n === 78;
    assert.match(m.test, synthetic ? /^scripts\/verify\/redact-b3-synthetic\.test\.mjs$/u : /^src\/.+\.test\.ts$/u, m.name);
    assert.equal(synthetic ? /^r[1-4]$/u.test(m.expect ?? "") : m.expect === undefined, true, `${m.name} expect(최종 고침 T17 m3)`);
    assert.ok(existsSync(join(ROOT, m.test)), `${m.name} ${m.test} 가 없음`);
  }
});

test("redactTests: 가리기 시험(build-redact·redact-page·redact-show·remnant-·scrub- 포함)이 있고 모두 읽힌다", () => {
  const tests = redactTests();
  for (const must of ["src/engine/build-redact.test.ts", "src/engine/redact-page.test.ts", "src/engine/redact-show.test.ts", "src/engine/remnant-search.test.ts", "src/engine/scrub-equal.test.ts"]) assert.ok(tests.includes(must), must);
  for (const t of tests) readFileSync(join(ROOT, t));
});
