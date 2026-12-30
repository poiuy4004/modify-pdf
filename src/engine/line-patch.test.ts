import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPatches, composePatches, shiftedOffset, type Patch } from "./line-patch.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const s = (u: Uint8Array) => String.fromCharCode(...u);

test("패치는 자리 차례로 적용되고 나머지 바이트는 그대로다", () => {
  const out = applyPatches(b("0123456789"), [{ start: 7, end: 9, bytes: b("X") }, { start: 2, end: 3, bytes: b("ab") }, { start: 5, end: 5, bytes: b("+") }]);
  assert.equal(s(out), "01ab34+56X9");
});

test("패치가 없으면 같은 내용의 새 배열", () => {
  const src = b("abc");
  const out = applyPatches(src, []);
  assert.deepEqual(out, src);
  assert.notEqual(out, src);
});

test("겹치거나 범위 밖이면 RangeError", () => {
  assert.throws(() => applyPatches(b("abcdef"), [{ start: 1, end: 3, bytes: b("") }, { start: 2, end: 4, bytes: b("") }]), RangeError);
  assert.throws(() => applyPatches(b("abc"), [{ start: 2, end: 9, bytes: b("") }]), RangeError);
  assert.throws(() => applyPatches(b("abc"), [{ start: 2, end: 1, bytes: b("") }]), RangeError);
  assert.throws(() => applyPatches(b("abc"), [{ start: -1, end: 1, bytes: b("") }]), RangeError);
});

test("같은 자리의 끼워 넣기는 준 차례를 지키고, 맞닿은 패치는 겹침이 아니다", () => {
  const out = applyPatches(b("abc"), [{ start: 1, end: 1, bytes: b("X") }, { start: 1, end: 2, bytes: b("Z") }, { start: 1, end: 1, bytes: b("Y") }, { start: 3, end: 3, bytes: b("!") }]);
  assert.equal(s(out), "aXYZc!");
  assert.equal(s(applyPatches(b("abcd"), [{ start: 2, end: 4, bytes: b("") }, { start: 0, end: 2, bytes: b("") }])), "");
});

test("shiftedOffset 은 패치 뒤의 자리를 옮긴다", () => {
  const patches = [{ start: 2, end: 3, bytes: b("ab") }, { start: 7, end: 9, bytes: b("X") }];
  assert.equal(shiftedOffset(patches, 1), 1);
  assert.equal(shiftedOffset(patches, 4), 5);
  assert.equal(shiftedOffset(patches, 9), 9);
  assert.equal(shiftedOffset(patches, 8), 8); // 패치 안은 그 패치의 새 시작(7 + 1)
});

test("shiftedOffset: 패치의 시작 자리는 그 패치 앞이고, 차례를 섞어 줘도 같다", () => {
  const patches = [{ start: 7, end: 9, bytes: b("X") }, { start: 2, end: 3, bytes: b("ab") }];
  assert.equal(shiftedOffset(patches, 2), 2);
  assert.equal(shiftedOffset(patches, 7), 8);
  assert.equal(shiftedOffset(patches, 10), 10);
  // 옮긴 자리의 바이트가 적용 결과에서도 같은 바이트다(패치 밖 자리)
  const src = b("0123456789");
  const out = applyPatches(src, patches);
  for (const at of [0, 1, 3, 4, 5, 6, 9]) assert.equal(out[shiftedOffset(patches, at)], src[at], `${at}`);
});

// ── 합성(composePatches — 4단계 B 과제 3, 검사 F8): 두 단계 패치를 원본 기준 패치 하나로 ──

const P = (start: number, end: number, bytes: string): Patch => ({ start, end, bytes: b(bytes) });
/** 합성 패치가 자리 차례이고 서로 겹치지 않는가(맞닿음도 없다 — 사이에 원본 바이트가 하나 이상 남는다) */
function separated(out: readonly Patch[]): boolean {
  for (let i = 1; i < out.length; i++) if (out[i]!.start <= out[i - 1]!.end) return false;
  return true;
}
/** 두 단계를 차례로 적용한 결과와 합성 결과가 같은지 보고 합성 패치를 돌려준다 */
function composed(src: string, first: readonly Patch[], second: readonly Patch[]): { out: Patch[]; text: string } {
  const out = composePatches(b(src), first, second);
  const want = s(applyPatches(applyPatches(b(src), first), second));
  assert.equal(s(applyPatches(b(src), out)), want);
  assert.ok(separated(out));
  return { out, text: want };
}
const shape = (out: readonly Patch[]) => out.map((p) => [p.start, p.end, s(p.bytes)]);

test("합성: 원본 구간 안의 둘째 패치는 원본 자리로 옮겨진다", () => {
  const { out } = composed("AAAA BBBB", [P(0, 1, "ZZ")], [P(7, 8, "q")]); // 중간 "ZZAAA BBBB" 의 7 = 원본 6
  assert.deepEqual(shape(out), [[0, 1, "ZZ"], [6, 7, "q"]]);
});

test("합성: 넣은 구간 안의 둘째 패치는 첫 패치에 합쳐진다", () => {
  const src = b("AAAA BBBB");
  const first = [{ start: 5, end: 9, bytes: b("CCCCCC") }];
  const mid = applyPatches(src, first); // "AAAA CCCCCC"
  const second = [{ start: 7, end: 7, bytes: b("x") }];
  const out = composePatches(src, first, second);
  assert.equal(s(applyPatches(src, out)), s(applyPatches(mid, second))); // "AAAA CCxCCCC"
  assert.equal(out.length, 1);
});

test("합성: 넣은 구간과 원본 구간에 걸친 둘째 패치는 그 첫 패치와 합쳐지고 원본 바이트는 걸친 만큼만 바뀐다", () => {
  // 중간 "AACCA BBBB": 둘째 [3, 6) = "CA " → "y"
  const { out, text } = composed("AAAA BBBB", [P(2, 3, "CC")], [P(3, 6, "y")]);
  assert.equal(text, "AACyBBBB");
  assert.deepEqual(shape(out), [[2, 5, "Cy"]]);
});

test("합성: 넣은 구간을 감싸는 둘째 패치", () => {
  const { out, text } = composed("ABCDEFG", [P(3, 4, "QQQ")], [P(2, 7, "z")]); // 중간 "ABCQQQEFG"
  assert.equal(text, "ABzFG");
  assert.deepEqual(shape(out), [[2, 5, "z"]]);
});

test("합성: 넣은 구간의 앞 경계에 끼워 넣기 — 차례가 지켜지고 원본 바이트는 다시 적지 않는다", () => {
  const { out, text } = composed("ABCDEFG", [P(3, 4, "QQQ")], [P(3, 3, "x")]);
  assert.equal(text, "ABCxQQQEFG");
  assert.deepEqual(shape(out), [[3, 4, "xQQQ"]]);
});

test("합성: 넣은 구간의 뒤 경계에 끼워 넣기 — 차례가 지켜지고 원본 바이트는 다시 적지 않는다", () => {
  const { out, text } = composed("ABCDEFG", [P(3, 4, "QQQ")], [P(6, 6, "x")]);
  assert.equal(text, "ABCQQQxEFG");
  assert.deepEqual(shape(out), [[3, 4, "QQQx"]]);
});

test("합성: 같은 원본 자리의 첫 끼워 넣기와 둘째 끼워 넣기는 합쳐져 차례가 바뀌지 않는다", () => {
  assert.deepEqual(shape(composed("ABC", [P(1, 1, "QQ")], [P(1, 1, "x")]).out), [[1, 1, "xQQ"]]);
  assert.deepEqual(shape(composed("ABC", [P(1, 1, "QQ")], [P(3, 3, "x")]).out), [[1, 1, "QQx"]]);
  assert.deepEqual(shape(composed("ABC", [P(1, 1, "Q"), P(1, 1, "R")], [P(2, 2, "x")]).out), [[1, 1, "QxR"]]);
  // 지우기(빈 바이트)의 자리에 끼워 넣기, 끝 자리, 빈 원본
  assert.deepEqual(shape(composed("ABCD", [P(1, 3, "")], [P(1, 1, "x")]).out), [[1, 3, "x"]]);
  assert.deepEqual(shape(composed("AB", [], [P(2, 2, "x")]).out), [[2, 2, "x"]]);
  assert.deepEqual(shape(composed("", [P(0, 0, "Q")], [P(0, 0, "x"), P(1, 1, "y")]).out), [[0, 0, "xQy"]]);
  assert.deepEqual(composePatches(b("AB"), [], []), []);
});

/** 씨앗 고정 난수(mulberry32 꼴) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 패치가 바꾸지 않은 바이트의 출처: 결과의 바이트마다 앞 바이트열의 색인(패치가 넣은 바이트는 -1) */
function origins(length: number, patches: readonly Patch[], from: readonly number[]): number[] {
  const sorted = [...patches].sort((x, y) => x.start - y.start || x.end - y.end);
  const out: number[] = [];
  let at = 0;
  for (const p of sorted) {
    for (; at < p.start; at++) out.push(from[at]!);
    for (let i = 0; i < p.bytes.length; i++) out.push(-1);
    at = p.end;
  }
  for (; at < length; at++) out.push(from[at]!);
  return out;
}

/** 길이 L 위의 겹치지 않는 패치 0~5개(끼워 넣기 40%). anchors 가 있으면 반은 그 자리에서 시작, 30% 는 이미 고른 자리에 끼워 넣기를 하나 더 */
function genPatches(rand: () => number, L: number, anchors: readonly number[]): { patches: Patch[]; atEdge: number } {
  const int = (n: number) => Math.floor(rand() * n);
  const word = () => "xyz".slice(0, int(4));
  const cands: Patch[] = [];
  const n = int(6);
  for (let i = 0; i < n; i++) {
    const start = anchors.length > 0 && rand() < 0.5 ? anchors[int(anchors.length)]! : int(L + 1);
    const insert = rand() < 0.4;
    cands.push(P(start, insert ? start : Math.min(L, start + 1 + int(3)), word()));
  }
  if (cands.length > 0 && rand() < 0.3) {
    const at = cands[int(cands.length)]!.start;
    cands.push(P(at, at, word()));
  }
  cands.sort((x, y) => x.start - y.start || x.end - y.end);
  const patches: Patch[] = [];
  let last = 0;
  for (const p of cands) {
    if (p.start < last) continue;
    patches.push(p);
    last = Math.max(last, p.end);
  }
  return { patches, atEdge: patches.filter((p) => anchors.includes(p.start) || anchors.includes(p.end)).length };
}

/** 첫 패치가 넣은 구간의 경계(중간 바이트 자리 — 시작·끝) */
function insertedEdges(first: readonly Patch[]): number[] {
  const edges: number[] = [];
  let delta = 0;
  for (const p of [...first].sort((x, y) => x.start - y.start || x.end - y.end)) {
    edges.push(p.start + delta, p.start + delta + p.bytes.length);
    delta += p.bytes.length - (p.end - p.start);
  }
  return edges;
}

const twoAtOnce = (ps: readonly Patch[]) => ps.some((p, i) => ps.some((q, j) => j !== i && q.start === p.start));

test("합성: 무작위 대조 500회 — 합성 패치를 원본에 적용 = 두 단계를 차례로 적용, 겹치지 않음, 살아남는 원본 바이트는 다시 적지 않음", () => {
  const rand = mulberry32(0x5eed_b4);
  const int = (n: number) => Math.floor(rand() * n);
  let insertions = 0, total = 0, secondAtEdge = 0, secondTotal = 0, sameSpot = 0;
  for (let round = 0; round < 500; round++) {
    const src = b(Array.from({ length: int(41) }, () => "ABCDEFGH"[int(8)]).join(""));
    const first = genPatches(rand, src.length, []).patches;
    const mid = applyPatches(src, first);
    const sec = genPatches(rand, mid.length, insertedEdges(first));
    const second = sec.patches;
    for (const p of [...first, ...second]) {
      total++;
      if (p.start === p.end) insertions++;
    }
    secondTotal += second.length;
    secondAtEdge += sec.atEdge;
    if (twoAtOnce(first) || twoAtOnce(second)) sameSpot++;

    const out = composePatches(src, first, second);
    const label = `round ${round}: ${s(src)} ${JSON.stringify(shape(first))} ${JSON.stringify(shape(second))}`;
    assert.equal(s(applyPatches(src, out)), s(applyPatches(mid, second)), label);
    assert.ok(separated(out), label);
    // 두 단계 모두에서 살아남은 원본 바이트는 합성 패치 안에 들지 않는다
    const survive = new Set(origins(mid.length, second, origins(src.length, first, [...src.keys()])).filter((k) => k >= 0));
    for (const p of out) for (let k = p.start; k < p.end; k++) assert.ok(!survive.has(k), `${label}: 원본 ${k} 를 다시 적음`);
  }
  // 생성기의 분포(사전 검토 I3): 끼워 넣기 40% 꼴(겹침을 버리고 같은 자리 끼워 넣기를 더해 실제는 그보다 조금 많다), 둘째 패치의 30% 이상이
  // 첫 패치 경계, 같은 자리 패치 둘 이상인 회차 100 이상
  assert.ok(insertions / total >= 0.3 && insertions / total <= 0.7, `끼워 넣기 비율 ${insertions}/${total}`);
  assert.ok(secondAtEdge / secondTotal >= 0.3, `경계 비율 ${secondAtEdge}/${secondTotal}`);
  assert.ok(sameSpot >= 100, `같은 자리 회차 ${sameSpot}`);
});
