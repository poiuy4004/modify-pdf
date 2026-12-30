// 4단계 B 최종 검토 C1: 내장 폰트 프로그램의 복합 글리프·CFF 서브루틴 사슬이 fontkit 에 지수 일을 시키지 못한다. 우리가 먼저 의존 그래프를
// 걸어 일을 세고(line-font-ttf-gate.ts·line-font-cff-gate.ts), 상한·예산을 넘거나 확실하지 않은 글리프는 fontkit 에 묻지 않고 모름(inkKnown false)으로 둔다.
// 시험 폰트는 시험 안에서 바이트로 짓는다(test-support/font-chains.ts). 문이 없으면 이 시험들은 끝나지 않는다 — 시험마다 제한 시간을 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import type { LineInfo } from "../core/line-info.ts";
import { readOutlines, wrapCff } from "./line-font-program.ts";
import { FontWork } from "./line-font-gate.ts";
import { GLYPH_WORK_LIMIT } from "./line-font-limits.ts";
import { cffProgram, csNumber, ttfChain, ttfProgram, type0ProgramDoc, type1cProgramDoc, type TtfGlyph } from "./test-support/font-chains.ts";
import { lineSession } from "./test-support/line-session.ts";

const LIMIT = { timeout: 30_000 };
/** 끝나야 할 시간(ms) — 문이 있으면 수십 ms, 없으면 수 분 이상이다. 시험 묶음이 함께 돌 때의 부하를 넉넉히 둔다 */
const QUICK_MS = 2_000;
const work = () => ({ entries: { used: 0, max: Infinity }, bytes: { used: 0, max: Infinity }, cells: 0, programs: { used: 0, max: Infinity }, outlines: 0 });

/** 문서 첫 쪽의 줄 정보(엔진 세션의 line-info)와 걸린 시간 */
async function lineInfoOf(bytes: Uint8Array): Promise<{ line: LineInfo; ms: number }> {
  const s = await lineSession(bytes);
  const t0 = performance.now();
  const r = (await s.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { ok: boolean; result: { lines: LineInfo[] } };
  const ms = performance.now() - t0;
  assert.equal(r.ok, true, JSON.stringify(r));
  return { line: r.result.lines[0]!, ms };
}

test("TrueType 사슬(글리프 i 가 i+1 을 두 번, 깊이 30): Type0 쪽의 line-info 가 빨리 끝나고 그 줄은 inkKnown false", LIMIT, async () => {
  const { line, ms } = await lineInfoOf(await type0ProgramDoc(ttfChain(30)));
  assert.equal(line.inkKnown, false);
  assert.deepEqual(line.ink, line.box);
  assert.ok(ms < QUICK_MS, `${ms}ms`);
});

test("TrueType 사슬(깊이 8 — 깊이 상한 안, 부품 열두 번씩 = 12^7 펼침): 펼친 수·점·일 예산이 막는다", LIMIT, async () => {
  const { line, ms } = await lineInfoOf(await type0ProgramDoc(ttfChain(8, 12)));
  assert.equal(line.inkKnown, false);
  assert.ok(ms < QUICK_MS, `${ms}ms`);
});

test("TrueType 순환(0 → 1 → 0)·제 자신을 부르는 글리프: 모름", LIMIT, async () => {
  for (const glyphs of [[{ parts: [1] }, { parts: [0] }], [{ parts: [0] }]]) {
    const { line } = await lineInfoOf(await type0ProgramDoc(ttfProgram(glyphs)));
    assert.equal(line.inkKnown, false, JSON.stringify(glyphs));
  }
});

test("TrueType 정상 사슬(깊이 4·부품 두 번): 윤곽은 그대로 읽는다(inkKnown true, ink 는 점 (1,1)·상자를 덮음)", LIMIT, async () => {
  const { line } = await lineInfoOf(await type0ProgramDoc(ttfChain(4)));
  assert.equal(line.inkKnown, true);
  assert.deepEqual(line.ink, line.box, "점 하나(1/1000 em)는 전진폭 상자 안이다");
  const o = readOutlines(fontkit, "truetype", ttfChain(4), work())!;
  assert.deepEqual(o.box(0), [1, 1, 1, 1]);
});

test("CFF 서브루틴 사슬(지역·전역, 서브루틴 i 가 i+1 을 두 번 — 깊이 30): Type1C 쪽의 line-info 가 빨리 끝나고 inkKnown false", LIMIT, async () => {
  for (const global of [false, true]) {
    const { line, ms } = await lineInfoOf(await type1cProgramDoc(cffProgram({ depth: 30, fan: 2, global })));
    assert.equal(line.inkKnown, false, `global ${global}`);
    assert.ok(ms < QUICK_MS, `global ${global}: ${ms}ms`);
  }
});

test("CFF 서브루틴 사슬(깊이 9 — 규격 깊이 10 안, 열여섯 번씩 = 16^8 부름): 실행 연산자 예산이 막는다", LIMIT, async () => {
  for (const global of [false, true]) {
    const { line, ms } = await lineInfoOf(await type1cProgramDoc(cffProgram({ depth: 9, fan: 16, global })));
    assert.equal(line.inkKnown, false, `global ${global}`);
    assert.ok(ms < QUICK_MS, `global ${global}: ${ms}ms`);
  }
});

test("CFF 순환(마지막 서브루틴이 첫 것을 부름): 모름", LIMIT, async () => {
  const { line } = await lineInfoOf(await type1cProgramDoc(cffProgram({ depth: 3, fan: 1, cycle: true })));
  assert.equal(line.inkKnown, false);
});

test("CFF 정상 사슬(깊이 3·두 번): 윤곽은 fontkit 이 읽은 그대로", LIMIT, async () => {
  for (const global of [false, true]) {
    const program = cffProgram({ depth: 3, fan: 2, global });
    const o = readOutlines(fontkit, "cff", program, work())!;
    // 0 0 rmoveto 뒤 마지막 서브루틴의 10 10 rlineto 가 네 번 — (0,0)~(40,40), FontMatrix 0.001 × 1000
    assert.deepEqual(o.box(o.gidOfName("a")!), [0, 0, 40, 40], `global ${global}`);
    const { line } = await lineInfoOf(await type1cProgramDoc(program));
    assert.equal(line.inkKnown, true, `global ${global}`);
  }
});

test("폰트 예산: 다 쓰면 그 폰트의 나머지 글리프는 묻지 않고 모름(작은 글리프도)", LIMIT, () => {
  // 글리프 1~40: 점 2,000개 잎(0)을 열 번 부르는 복합 — 하나에 점 2만 개. 글리프 41: 점 하나
  const glyphs = [{ points: 2000 }, ...Array.from({ length: 40 }, () => ({ parts: new Array<number>(10).fill(0) })), { points: 1 }];
  const w = work();
  const o = readOutlines(fontkit, "truetype", ttfProgram(glyphs), w, new FontWork(1_000_000))!;
  const known = Array.from({ length: 40 }, (_, i) => o.box(i + 1) !== null);
  const first = known.indexOf(false);
  assert.ok(first > 0 && first < 40, `처음 모름 ${first}`);
  assert.ok(known.slice(first).every((k) => !k), "한 번 바닥나면 뒤는 모두 모름");
  assert.equal(o.box(41), null, "바닥난 뒤에는 작은 글리프도 모름");
  assert.equal(w.outlines, 41, "글리프마다 한 번만 문을 두드린다");
});

test("문서 예산: 한 폰트가 문서의 예산을 다 쓰면 다른 폰트의 글리프도 모름", LIMIT, () => {
  const reader = { used: 0, max: 300_000 };
  const heavy = ttfProgram([{ points: 2000 }, ...Array.from({ length: 40 }, () => ({ parts: new Array<number>(10).fill(0) }))]);
  const a = readOutlines(fontkit, "truetype", heavy, work(), new FontWork(1e12, reader))!;
  const b = readOutlines(fontkit, "truetype", ttfChain(2), work(), new FontWork(1e12, reader))!;
  assert.notEqual(b.box(1), null, "처음에는 작은 글리프를 읽는다");
  let i = 1;
  while (i <= 40 && a.box(i) !== null) i++;
  assert.ok(i > 1 && i <= 40, `${i}`);
  assert.equal(b.box(0), null, "문서 예산이 바닥난 뒤에는 다른 폰트도 모름");
  assert.ok(reader.used >= reader.max);
});

test("CFF 훑기: 셈한 서브루틴 번호(−110 + 3 add)는 따라가고, random·seac·스택 넘침·모르는 연산자는 모름", LIMIT, () => {
  const box = (glyph: number[]): unknown => {
    const o = readOutlines(fontkit, "cff", cffProgram({ depth: 3, fan: 2, glyph }), work())!;
    return o.box(o.gidOfName("a")!);
  };
  const start = [...csNumber(0), ...csNumber(0), 21];
  assert.deepEqual(box([...start, ...csNumber(-110), ...csNumber(3), 12, 10, 10, 14]), [0, 0, 40, 40], "add 로 셈한 −107 → 서브루틴 0");
  assert.equal(box([...start, ...csNumber(-107), 12, 23, 12, 10, 10, 14]), null, "random");
  assert.equal(box([...start, ...csNumber(1), ...csNumber(2), ...csNumber(3), ...csNumber(4), 14]), null, "seac(endchar 앞 피연산자 넷)");
  assert.equal(box([...start, ...new Array<number[]>(97).fill(csNumber(1)).flat(), 14]), null, "스택 97");
  assert.equal(box([...start, 2, 14]), null, "연산자 2(fontkit 이 던진다)");
  assert.equal(box([...start, ...csNumber(2), ...csNumber(1), 12, 30, 14]), null, "roll");
  // random 의 값을 버리면 fontkit 은 읽지만(그리기에 쓰이지 않는다) 훑기는 random 을 따라 하지 않아 모름 — 셈한 값이 번호로 쓰일 수 있어서
  const line = [...csNumber(40), ...csNumber(40), 5]; // rlineto
  assert.deepEqual(box([...start, ...csNumber(9), 12, 18, ...line, 14]), [0, 0, 40, 40], "수를 drop 하면 읽는다(대조)");
  assert.equal(box([...start, 12, 23, 12, 18, ...line, 14]), null, "random 뒤 drop");
  const raw = fontkit.create(Buffer.from(wrapCff(cffProgram({ depth: 3, fan: 2, glyph: [...start, 12, 23, 12, 18, ...line, 14] })))) as unknown as { getGlyph(g: number): { path: { commands: unknown[] } }; numGlyphs: number };
  assert.doesNotThrow(() => raw.getGlyph(raw.numGlyphs - 1).path, "fontkit 자신은 읽는다");
});

test("글리프 하나의 일 상한: 걷기가 센 일이 상한을 넘으면 폰트 예산이 남아도 닫고 빼지 않는다, 상한까지는 연다", () => {
  const budget = new FontWork(1e12);
  const gate = budget.gate((gid) => (gid === 0 ? GLYPH_WORK_LIMIT + 1 : GLYPH_WORK_LIMIT));
  assert.equal(gate(0), false, "상한 + 1");
  assert.equal(budget.used, 0, "닫은 글리프의 일은 fontkit 에 시키지 않으니 빼지 않는다");
  assert.equal(gate(1), true, "상한 그대로");
  assert.equal(budget.used, GLYPH_WORK_LIMIT);
});

test("CFF 걷기가 실패해도(모름) 걸은 일은 예산에서 뺀다 — 실패를 되풀이해 일을 곱하지 못하게", LIMIT, () => {
  const start = [...csNumber(0), ...csNumber(0), 21];
  const drops = new Array<number[]>(500).fill([...csNumber(1), 12, 18]).flat(); // 수 하나 넣고 drop — 500번
  const budget = new FontWork(1e12);
  const o = readOutlines(fontkit, "cff", cffProgram({ depth: 3, fan: 2, glyph: [...start, ...drops, 12, 23, 14] }), work(), budget)!;
  assert.equal(o.box(o.gidOfName("a")!), null, "random 에서 모름");
  assert.ok(budget.used >= 1000, `걸은 일 ${budget.used}`);
});

test("TrueType 부품 읽기: 2×2 배율 바이트를 건너뛰고 다음 부품을 읽는다 — 뒤 부품이 깊이 상한을 넘으면 모름", LIMIT, () => {
  // 글리프 0 = [1(2×2 배율), 2], 1 = 점 하나, 2~21 = 깊이 20 사슬(부품 하나씩)
  const chain = Array.from({ length: 20 }, (_, i): TtfGlyph => (i === 19 ? { points: 1 } : { parts: [i + 3] }));
  const o = readOutlines(fontkit, "truetype", ttfProgram([{ parts: [1, 2], scale2x2: true }, { points: 1 }, ...chain]), work())!;
  assert.equal(o.box(0), null);
  const ok = readOutlines(fontkit, "truetype", ttfProgram([{ parts: [1, 2], scale2x2: true }, { points: 1 }, { points: 1 }]), work())!;
  assert.deepEqual(ok.box(0), [1, 1, 1, 1], "얕으면 읽는다");
});
