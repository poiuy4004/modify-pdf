import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPenProbeFixture, buildUnembeddedFixture, PEN_CASES, PEN_PROBE } from "./line-fixture.mjs";
import { compareOrigins, penOrigins } from "./line-pen.mjs";

test("펜 원점: TJ 조정값 −200 뒤 글자의 원점이 손으로 센 값이다", async () => {
  const bytes = await buildUnembeddedFixture();
  const glyphs = await penOrigins(bytes, PEN_PROBE.page);
  const line = glyphs.filter((g) => Math.abs(g.y - PEN_PROBE.y) < 1e-6);
  assert.deepEqual(line.map((g) => g.text).join(""), "ABCD");
  const c = line.find((g) => g.text === PEN_PROBE.text);
  assert.ok(Math.abs(c.x - PEN_PROBE.x) < 1e-3, `C 의 x ${c.x} ≠ ${PEN_PROBE.x}`);
  // 앞 글자: A 는 72, B 는 72 + 667 × 14 / 1000
  assert.ok(Math.abs(line[0].x - 72) < 1e-3 && Math.abs(line[1].x - (72 + 9.338)) < 1e-3, JSON.stringify(line.slice(0, 2)));
});

test("펜 원점: Tc·Tw 와 Tm 을 따른다(Tw 는 낱말 공백에만)", async () => {
  const bytes = await buildUnembeddedFixture();
  const glyphs = await penOrigins(bytes, 0);
  const spaced = glyphs.filter((g) => Math.abs(g.y - 620) < 1e-6);
  // "Spaced" — S(667)·p(556): p 의 x = 72 + 667 × 12/1000 + 1.5(Tc)
  assert.ok(Math.abs(spaced[1].x - (72 + 8.004 + 1.5)) < 1e-3, String(spaced[1].x));
  const words = glyphs.filter((g) => Math.abs(g.y - 600) < 1e-6);
  // "word spacing": 'd' 다음 공백(278)에 Tw 3 이 붙는다. 앞 줄의 Tc 1.5 는 ET 뒤에도 남는다(글자 상태는 그래픽 상태의 일부)
  // → s 의 x = 공백 x + 278 × 12/1000 + 3(Tw) + 1.5(Tc), 그리고 'w'→'o' 는 Tw 없이 Tc 만
  const sp = words.findIndex((g) => g.text === " ");
  assert.ok(Math.abs(words[sp + 1].x - (words[sp].x + 3.336 + 3 + 1.5)) < 1e-3, `${words[sp].x} → ${words[sp + 1].x}`);
  assert.ok(Math.abs(words[1].x - (words[0].x + 722 * 12 / 1000 + 1.5)) < 1e-3, `${words[0].x} → ${words[1].x}`);
});

test("독립 읽기: 편집 엔진의 줄 모듈을 import 하지 않는다", () => {
  const src = readFileSync(new URL("./line-pen.mjs", import.meta.url), "utf8");
  assert.equal(/src\/engine\/line-/.test(src), false);
  assert.equal(/from\s+["'][^"']*src\/engine/.test(src), false);
});

test("원점 견주기: 짝이 없는 뒤 색인은 다름", () => {
  const r = compareOrigins([{ k: 0, x: 0, y: 0 }, { k: 1, x: 5, y: 0 }], [{ k: 0, x: 0, y: 0 }], { map: (k) => k, tol: 1e-3 });
  assert.equal(r.same, false);
  assert.equal(r.firstDiff, 1);
});

test("펜 원점: cm(곱 순서)·q/Q·폼 행렬·TL/T*/'/\"·Tz·Ts·Type 3 FontMatrix 를 손으로 센 값으로 따른다", async () => {
  const glyphs = await penOrigins(await buildPenProbeFixture(), 0);
  for (const [what, text, y, ex, ey, end] of PEN_CASES) {
    const g = glyphs.find((h) => h.text === text && Math.abs(h.y - y) < 1e-3);
    assert.ok(g, `${what}: ${text} 를 y ${y} 에서 찾지 못함 — ${JSON.stringify(glyphs.map((h) => [h.text, h.x, h.y]))}`);
    assert.ok(Math.abs(g.x - ex) < 1e-3 && Math.abs(g.y - ey) < 1e-3, `${what}: (${g.x}, ${g.y}) ≠ (${ex}, ${ey})`);
    if (end !== null) assert.ok(Math.abs(g.ex - end) < 1e-3, `${what}: 끝 ${g.ex} ≠ ${end}`);
  }
});

test("원점 견주기: y 만 달라도 다름", () => {
  const r = compareOrigins([{ k: 0, x: 0, y: 0 }], [{ k: 0, x: 0, y: 0.01 }], { map: (k) => k, tol: 1e-3 });
  assert.equal(r.same, false);
  assert.ok(Math.abs(r.worst - 0.01) < 1e-9);
});

test("펜 em: Type 3 은 크기 × FontMatrix 세로 배율 × 1000(10 × 0.01 × 1000 = 100) — 가상 공백 예외 문턱이 쓴다(과제 15 재검토 Minor 3 — 과제 16)", async () => {
  const glyphs = await penOrigins(await buildPenProbeFixture(), 0);
  const t3 = glyphs.filter((h) => Math.abs(h.y - 340) < 1e-3);
  assert.deepEqual(t3.map((h) => [h.text, h.em]), [["A", 100], ["B", 100]]);
});
