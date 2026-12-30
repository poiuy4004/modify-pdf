import { test } from "node:test";
import assert from "node:assert/strict";
import { diffUnits } from "./line-diff.ts";

const d = (a: string, b: string) => diffUnits([...a], [...b]).map((s) => [s.at, s.del, s.ins.join("")]);

test("같으면 구간이 없다", () => assert.deepEqual(d("가나다", "가나다"), []));
test("한 글자 치환", () => assert.deepEqual(d("2024년", "2025년"), [[3, 1, "5"]]));
test("떨어진 두 곳은 두 구간", () => assert.deepEqual(d("abcdef", "aXcdYf"), [[1, 1, "X"], [4, 1, "Y"]]));
test("넣기와 지우기", () => {
  assert.deepEqual(d("abc", "abXc"), [[2, 0, "X"]]);
  assert.deepEqual(d("abc", "ac"), [[1, 1, ""]]);
  assert.deepEqual(d("abc", ""), [[0, 3, ""]]);
  assert.deepEqual(d("", "ab"), [[0, 0, "ab"]]);
});
test("같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다", () => {
  assert.deepEqual(d("aaa", "aa"), [[2, 1, ""]]);     // 앞의 둘을 맞추고 끝을 지운다
  assert.deepEqual(d("ab", "aab"), [[1, 0, "a"]]);    // 첫 a 를 맞추고 그 뒤에 넣는다
  assert.deepEqual(d("abab", "ab"), [[2, 2, ""]]);
});
test("이웃한 지움·넣음은 한 구간이다", () => assert.deepEqual(d("abcd", "aXYZd"), [[1, 2, "XYZ"]]));
test("대리 쌍은 한 글자다", () => assert.deepEqual(d("a😀b", "a😁b"), [[1, 1, "😁"]]));
test("1000자 줄도 끝난다(앞이 같으면 표 없이, 첫 글자부터 다르면 약 100만 칸 표로)", () => {
  const a = "가".repeat(999) + "나", b = "가".repeat(999) + "다";
  assert.deepEqual(diffUnits([...a], [...b]).map((s) => [s.at, s.del]), [[999, 1]]);
  const c = "나" + "가".repeat(999), e = "다" + "가".repeat(998) + "라";
  assert.deepEqual(diffUnits([...c], [...e]).map((s) => [s.at, s.del, s.ins.join("")]), [[0, 1, "다"], [999, 1, "라"]]);
});

// 성질: 구간을 적용하면 새 글이 되고, 편집량(지움 + 넣음)이 가장 작다(= n + m − 2 × 가장 긴 공통 부분열)
function lcsLength(a: readonly string[], b: readonly string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
    prev = cur;
  }
  return prev[b.length]!;
}
test("무작위: 적용하면 새 글이 되고 편집량이 가장 작으며 구간이 겹치지 않고 차례대로다", () => {
  let seed = 20261222;
  const rnd = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let t = 0; t < 2000; t++) {
    const a = Array.from({ length: rnd(9) }, () => "abc"[rnd(3)]!);
    const b = Array.from({ length: rnd(9) }, () => "abc"[rnd(3)]!);
    const segs = diffUnits(a, b);
    const out: string[] = [];
    let i = 0, cost = 0, last = -1;
    for (const s of segs) {
      assert.ok(s.at > last, "구간은 차례대로, 맞닿지 않는다(사이에 맞춘 글자가 있다)");
      assert.ok(s.del > 0 || s.ins.length > 0);
      out.push(...a.slice(i, s.at), ...s.ins);
      i = s.at + s.del;
      last = i;
      cost += s.del + s.ins.length;
    }
    out.push(...a.slice(i));
    assert.deepEqual(out, b);
    assert.equal(cost, a.length + b.length - 2 * lcsLength(a, b));
    assert.deepEqual(diffUnits(a, b), segs, "같은 입력에 같은 답");
  }
});

test("무작위: 치환 구간(지움 수 = 넣음 수)의 같은 자리 글자는 늘 다르다", () => {
  // line-plan 의 "같은 글자 자리는 건너뛴다"는 방어다 — 이 걷기로는 그 자리가 생기지 않음을 고정한다
  let seed = 7;
  const rnd = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let t = 0; t < 5000; t++) {
    const a = Array.from({ length: rnd(10) }, () => "abcd"[rnd(4)]!);
    const b = Array.from({ length: rnd(10) }, () => "abcd"[rnd(4)]!);
    for (const s of diffUnits(a, b)) if (s.del === s.ins.length) s.ins.forEach((c, i) => assert.notEqual(c, a[s.at + i], `${a.join("")}→${b.join("")}`));
  }
});
