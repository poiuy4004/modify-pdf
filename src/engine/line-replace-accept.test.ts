// 4단계 B 최종 검토 I1: 찾아 바꾸기의 받아들이기(acceptLines)를 이분으로 — 계산 수(시간이 아니라)·상한·예전(빠른 길 + 하나씩)과 같은 결과·그만두기.
// 가짜 계산(LineCompute)은 쪽 안 편집들의 짝 관계로 판정을 낸다. 예전 구현은 이 시험 안에 그대로 옮겨 두고 견준다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameVerdict, type LineVerdict } from "../core/line-edits.ts";
import type { LineJudgement } from "../core/line-info.ts";
import { EngineError } from "./errors.ts";
import { MAX_ACCEPT_COMPUTES } from "./line-limits.ts";
import { acceptLines, type LineCompute } from "./line-replace.ts";
import type { SourceLines } from "./line-shelf.ts";
import type { LineEditInput, ReplaceOutcome } from "./protocol.ts";
import type { Turn } from "./turn.ts";

const NO_LINES = null as unknown as SourceLines;
const SAME: LineVerdict = { tags: [], erased: 0, overflow: false };
const SHIFTED: LineVerdict = { tags: ["shifted"], erased: 0, overflow: false };
const byLine = (es: readonly LineEditInput[]): LineEditInput[] => [...es].sort((a, b) => a.line - b.line);
const withLine = (s: readonly LineEditInput[], e: LineEditInput): LineEditInput[] => [...s.filter((x) => x.line !== e.line), e];

/**
 * 짝 관계로 판정하는 가짜 쪽. selfRefuse: 혼자서도 거절되는 새 편집 줄(glyph-missing — 엔진처럼 다른 편집과 상관없는 거절), selfOther: 혼자서도 거절되지만
 * 받아들이기가 그렇다고 알 수 없는 까닭(verify). refuses: [a, b] — a 의 새 편집이 있으면 b(새 편집이든 기존 편집이든)가 거절된다.
 * shifts: [a, b] — a 의 새 편집이 있으면 b 의 판정이 "자리 달라짐"이 된다. 새 편집 = text 가 "new" 인 편집
 */
interface Model { readonly selfOther?: ReadonlySet<number>; readonly selfRefuse: ReadonlySet<number>; readonly refuses: readonly (readonly [number, number])[]; readonly shifts: readonly (readonly [number, number])[] }

function fakeCompute(model: Model, counter: { n: number }): LineCompute {
  return async (edits) => {
    counter.n++;
    const fresh = new Set(edits.filter((e) => e.text === "new").map((e) => e.line));
    return new Map(edits.map((e): [number, LineJudgement] => {
      const mine = e.text === "new";
      if (mine && model.selfRefuse.has(e.line)) return [e.line, { ok: false, reason: "glyph-missing", char: "Z" }];
      if (mine && model.selfOther?.has(e.line) === true) return [e.line, { ok: false, reason: "verify" }];
      if (model.refuses.some(([a, b]) => a !== e.line && b === e.line && fresh.has(a))) return [e.line, { ok: false, reason: "verify" }];
      const shifted = model.shifts.some(([a, b]) => a !== e.line && b === e.line && fresh.has(a));
      return [e.line, { ok: true, unchanged: false, verdict: shifted ? SHIFTED : SAME }];
    }));
  };
}

/** 고치기 전의 acceptLines(빠른 길 + 줄 번호 차례로 하나씩) — 결과 대조용 */
async function legacy(base: readonly LineEditInput[], wanted: ReadonlyMap<number, LineEditInput>, compute: LineCompute): Promise<Map<number, ReplaceOutcome>> {
  const keeps = (s: readonly LineEditInput[], before: ReadonlyMap<number, LineJudgement>, after: ReadonlyMap<number, LineJudgement>, skip: ReadonlySet<number>): boolean =>
    s.every((e) => {
      const was = before.get(e.line), now = after.get(e.line);
      return skip.has(e.line) || was?.ok !== true || (now?.ok === true && sameVerdict(was.verdict, now.verdict));
    });
  const out = (j: LineJudgement): ReplaceOutcome => (j.ok ? { ok: true, verdict: j.verdict } : { ok: false, reason: j.reason, ...(j.char !== undefined ? { char: j.char } : {}) });
  const news = byLine([...wanted.values()]);
  let s: readonly LineEditInput[] = base;
  let m = await compute(s);
  const outcomes = new Map<number, ReplaceOutcome>();
  let done = false;
  if (news.length > 1) {
    const all = news.reduce(withLine, [...s]);
    const ma = await compute(all);
    if (news.every((e) => ma.get(e.line)?.ok === true) && keeps(s, m, ma, new Set(wanted.keys()))) {
      [s, m, done] = [all, ma, true];
      for (const e of news) outcomes.set(e.line, out(ma.get(e.line)!));
    }
  }
  for (const e of done ? [] : news) {
    const next = withLine(s, e), mn = await compute(next), own = mn.get(e.line)!;
    if (own.ok && keeps(s, m, mn, new Set([e.line]))) [s, m] = [next, mn];
    outcomes.set(e.line, own.ok && s !== next ? { ok: false, reason: "conflict" } : out(own));
  }
  return outcomes;
}

const edit = (line: number, text = "new"): LineEditInput => ({ line, print: `p${line}`, text });
const wantedOf = (lines: readonly number[]): Map<number, LineEditInput> => new Map(lines.map((l) => [l, edit(l)]));

/** 씨앗 있는 난수(xorshift32) */
function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 0x100000000;
  };
}

test("계산 수: 120·240·480 줄(12줄마다 스스로 거절 — 까닭이 다른 편집과 상관없는지 모르는 verify) — 상한 MAX_ACCEPT_COMPUTES 를 지키고, 상한 안에서 정한 곳은 예전과 같다", async () => {
  const rows: string[] = [];
  for (const n of [120, 240, 480]) {
    const lines = Array.from({ length: n }, (_, i) => i);
    const model: Model = { selfOther: new Set(lines.filter((l) => l % 12 === 5)), selfRefuse: new Set(), refuses: [], shifts: [] };
    const now = { n: 0 }, old = { n: 0 };
    const base = [edit(n + 1, "old")];
    const r = await acceptLines(NO_LINES, 0, base, wantedOf(lines), fakeCompute(model, now));
    const before = await legacy(base, wantedOf(lines), fakeCompute(model, old));
    assert.ok(now.n <= MAX_ACCEPT_COMPUTES, `${n}줄: 계산 ${now.n}`);
    assert.equal(old.n, n + 2, "예전에는 S₀ + 빠른 길 + 줄마다");
    const limited = [...r.outcomes].filter(([, o]) => !o.ok && o.reason === "replace-limit").map(([l]) => l);
    for (const [line, o] of r.outcomes) if (!limited.includes(line)) assert.deepEqual(o, before.get(line), `${n}줄: 줄 ${line}`);
    // 상한에 닿아 정하지 못한 곳은 줄 번호 차례의 뒤쪽(앞에서부터 정한다)
    if (limited.length > 0) assert.ok(limited.every((l) => l > Math.max(...[...r.outcomes.keys()].filter((k) => !limited.includes(k)))));
    rows.push(`${n}줄: 계산 ${now.n}(예전 ${old.n}), 상한 까닭 ${limited.length}곳`);
  }
  // 거절이 줄 수에 비례하면(10·20·40) 120·240줄은 상한 안(계산 수가 줄 수에 거의 비례), 480줄은 상한에 닿는다
  assert.match(rows[0]!, /상한 까닭 0곳/);
  assert.match(rows[1]!, /상한 까닭 0곳/);
  assert.doesNotMatch(rows[2]!, /상한 까닭 0곳/);
  console.log(rows.join(" / "));
});

test("계산 수: 480줄에 거절 셋이면 상한 안에서 모두 정하고 결과가 예전과 같다(계산 수는 거절 수 × log 줄 수 쯤)", async () => {
  for (const n of [120, 240, 480]) {
    const lines = Array.from({ length: n }, (_, i) => i);
    const model: Model = { selfRefuse: new Set([7, Math.floor(n / 2), n - 3]), refuses: [], shifts: [] };
    const now = { n: 0 };
    const r = await acceptLines(NO_LINES, 0, [], wantedOf(lines), fakeCompute(model, now));
    assert.deepEqual(r.outcomes, await legacy([], wantedOf(lines), fakeCompute(model, { n: 0 })));
    assert.ok(now.n <= 2 + 3 * 2 * (Math.ceil(Math.log2(n)) + 2), `${n}줄: 계산 ${now.n}`);
  }
});

test("무작위 쪽(스스로 거절·새 편집이 기존·새 편집을 거절·새 편집이 기존 편집을 밀어냄·새 편집이 뒤 새 편집을 밀어냄): 상한 안이면 예전과 같다", async () => {
  const next = rng(20261223);
  let compared = 0;
  for (let trial = 0; trial < 400; trial++) {
    const n = 2 + Math.floor(next() * 40);
    const baseLines = Array.from({ length: Math.floor(next() * 5) }, () => n + Math.floor(next() * 5));
    const base = [...new Set(baseLines)].map((l) => edit(l, "old"));
    const lines = Array.from({ length: n }, (_, i) => i);
    const pick = (): number => Math.floor(next() * n);
    const anyLine = (): number => (next() < 0.5 ? pick() : (baseLines[0] ?? pick()));
    const model: Model = {
      selfRefuse: new Set(Array.from({ length: Math.floor(next() * 4) }, pick)),
      refuses: Array.from({ length: Math.floor(next() * 4) }, () => [pick(), anyLine()] as const),
      // 새 편집 a 가 b 의 판정을 바꾸는 짝: b 가 기존 편집이거나, b 가 a 보다 뒤의 새 편집(앞 새 편집의 판정을 바꾸는 짝은 아래 시험)
      shifts: Array.from({ length: Math.floor(next() * 3) }, () => {
        const a = pick();
        return [a, next() < 0.5 && base.length > 0 ? base[0]!.line : Math.min(n - 1, a + 1 + Math.floor(next() * 3))] as const;
      }),
    };
    const counter = { n: 0 };
    const r = await acceptLines(NO_LINES, 0, base, wantedOf(lines), fakeCompute(model, counter));
    assert.ok(counter.n <= MAX_ACCEPT_COMPUTES);
    if ([...r.outcomes.values()].some((o) => !o.ok && o.reason === "replace-limit")) continue;
    assert.deepEqual(r.outcomes, await legacy(base, wantedOf(lines), fakeCompute(model, { n: 0 })), `trial ${trial} ${JSON.stringify(model, (_, v) => (v instanceof Set ? [...v] : v))}`);
    compared++;
  }
  assert.ok(compared > 350, `${compared}`);
});

test("알려진 차이 — 뒤 새 편집이 앞 새 편집의 판정만 바꾸는 짝: 같은 덩어리에서 함께 받아지면 예전의 빠른 길처럼 둘 다 받는다(하나씩이면 뒤가 conflict)", async () => {
  // 줄 2 가 있으면 줄 1 이 자리 달라짐, 줄 0 은 스스로 거절(빠른 길 실패) → 덩어리 [0, 1] 실패 → [0] 거절 → 덩어리 [1, 2] 가 함께 받아진다.
  // 예전의 하나씩은 줄 1 을 받은 뒤 줄 2 가 줄 1 의 갈래를 바꾸므로 conflict
  const model: Model = { selfRefuse: new Set([0]), refuses: [], shifts: [[2, 1]] };
  const wanted = wantedOf([0, 1, 2]);
  const r = await acceptLines(NO_LINES, 0, [], wanted, fakeCompute(model, { n: 0 }));
  const old = await legacy([], wanted, fakeCompute(model, { n: 0 }));
  assert.deepEqual(old.get(2), { ok: false, reason: "conflict" });
  assert.deepEqual(r.outcomes.get(2), { ok: true, verdict: SAME });
  assert.deepEqual(r.outcomes.get(1), { ok: true, verdict: SHIFTED }, "빠른 길이 서는 쪽과 같은 받음(판정은 함께 넣은 뒤의 것)");
});

test("상한에 닿으면 정하지 못한 새 편집은 replace-limit 이고 받지 않는다(changes 에 없다)", async () => {
  const lines = Array.from({ length: 400 }, (_, i) => i);
  const model: Model = { selfOther: new Set(lines.filter((l) => l % 3 === 0)), selfRefuse: new Set(), refuses: [], shifts: [] };
  const counter = { n: 0 };
  const r = await acceptLines(NO_LINES, 0, [], wantedOf(lines), fakeCompute(model, counter));
  assert.equal(counter.n, MAX_ACCEPT_COMPUTES);
  const limited = [...r.outcomes].filter(([, o]) => !o.ok && o.reason === "replace-limit").map(([l]) => l);
  assert.ok(limited.length > 0);
  assert.ok(r.changes.every((c) => !limited.includes(c.line)));
  assert.equal(r.outcomes.size, 400, "모든 새 편집에 판정이 있다");
});

test("glyph-missing(다른 편집과 상관없는 거절)은 계산 없이 정한다 — 곳마다 거절인 480줄도 계산 몇 번, 결과는 예전과 같다", async () => {
  for (const n of [120, 480]) {
    const lines = Array.from({ length: n }, (_, i) => i);
    const all: Model = { selfRefuse: new Set(lines), refuses: [], shifts: [] };
    const counter = { n: 0 };
    const r = await acceptLines(NO_LINES, 0, [], wantedOf(lines), fakeCompute(all, counter));
    assert.deepEqual(r.outcomes, await legacy([], wantedOf(lines), fakeCompute(all, { n: 0 })));
    assert.equal(counter.n, 2, "S₀ 과 처음 덩어리 — 모두 glyph-missing 으로 정해진다");
    const mixed: Model = { selfRefuse: new Set(lines.filter((l) => l % 2 === 0)), selfOther: new Set([n - 1]), refuses: [], shifts: [] };
    const c2 = { n: 0 };
    const r2 = await acceptLines(NO_LINES, 0, [], wantedOf(lines), fakeCompute(mixed, c2));
    assert.deepEqual(r2.outcomes, await legacy([], wantedOf(lines), fakeCompute(mixed, { n: 0 })));
    assert.ok(c2.n <= 12, `${n}줄 섞임: 계산 ${c2.n}`);
  }
});

test("곳 하나(only)는 계산 둘 — 상한에 닿지 않는다", async () => {
  const counter = { n: 0 };
  const r = await acceptLines(NO_LINES, 0, [edit(9, "old")], wantedOf([4]), fakeCompute({ selfRefuse: new Set(), refuses: [], shifts: [] }, counter));
  assert.equal(counter.n, 2);
  assert.deepEqual(r.outcomes.get(4), { ok: true, verdict: SAME });
});

test("그만두기: 계산 사이마다 turn.check 를 부르고, 그만두면 그 자리에서 멈춘다(뒤 계산 없음)", async () => {
  const lines = Array.from({ length: 100 }, (_, i) => i);
  const model: Model = { selfOther: new Set(lines.filter((l) => l % 10 === 0)), selfRefuse: new Set(), refuses: [], shifts: [] };
  const counter = { n: 0 };
  let checks = 0;
  const turn: Turn = {
    check: async () => {
      checks++;
      if (counter.n >= 5) throw new EngineError("cancelled", "취소했습니다");
    },
  };
  await assert.rejects(acceptLines(NO_LINES, 0, [], wantedOf(lines), fakeCompute(model, counter), turn), (e: unknown) => e instanceof EngineError && e.code === "cancelled");
  assert.equal(counter.n, 5, "다섯 번째 계산 뒤 멈춘다");
  assert.equal(checks, 5, "첫 계산(S₀) 앞에는 묻지 않는다");
});

test("4단계 C 과제 9: font-lacks·glyph-type3 도 다른 편집과 상관없는 거절 — 계산 없이 정하고, glyph-missing 의 needs 는 곳 판정에 실린다", async () => {
  const slot = { key: "a:5 0", baseName: "F", embedded: true, kind: "type0", serif: null, bold: null, judgeable: true } as const;
  const needs = [{ slot, chars: ["Z"] }];
  for (const refusal of [{ ok: false, reason: "font-lacks", char: "Z" }, { ok: false, reason: "glyph-type3" }, { ok: false, reason: "glyph-missing", char: "Z", needs }] as const) {
    const lines = Array.from({ length: 60 }, (_, i) => i);
    const counter = { n: 0 };
    const compute: LineCompute = async (edits) => (counter.n++, new Map(edits.map((e): [number, LineJudgement] => [e.line, e.text === "new" ? refusal : { ok: true, unchanged: false, verdict: SAME }])));
    const r = await acceptLines(NO_LINES, 0, [], wantedOf(lines), compute);
    assert.equal(counter.n, 2, `${refusal.reason}: S₀ 과 처음 덩어리`);
    assert.deepEqual(r.outcomes.get(7), refusal);
    assert.deepEqual(r.changes, []);
  }
});

test("4단계 C 과제 9: 받아진 새 편집의 바뀜은 글꼴 선택을 싣는다 — 판정에 새 글자(added)가 없으면 뗀다(정규형)", async () => {
  const font = { key: "owned:sans-400", tag: "imported", name: "본고딕 보통" } as const;
  const withAdded: LineVerdict = { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: font.name };
  const wanted = new Map([[1, { ...edit(1), font }], [2, { ...edit(2), font }]]);
  const compute: LineCompute = async (edits) => new Map(edits.map((e): [number, LineJudgement] => [e.line, { ok: true, unchanged: false, verdict: e.line === 1 ? withAdded : SAME }]));
  const r = await acceptLines(NO_LINES, 0, [], wanted, compute);
  assert.deepEqual(r.changes, [
    { line: 1, edit: { ...edit(1), font, verdict: withAdded } },
    { line: 2, edit: { ...edit(2), verdict: SAME } },
  ]);
});
