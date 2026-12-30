import { test } from "node:test";
import assert from "node:assert/strict";
import { FONT_SIZE_RANGE } from "../../src/core/objects.ts";
import { LIMITS_B, pickFormat, pickQuery } from "./line-picks-b.mjs";

const line = (n, text, over = {}) => ({ line: n, print: `p${n}`, text, block: null, size: 12, fill: "#000000", ...over });
/** 쪽 6, 쪽마다 줄 5(그 가운데 막힌 줄 하나·빈 줄 하나) */
const pages = Array.from({ length: 6 }, (_, p) => ({
  index: p,
  lines: [line(0, `Alpha ${p} beta`), line(1, "gamma delta", { fill: "#1f6feb" }), line(2, "blocked", { block: "form" }), line(3, ""), line(4, "tiny", { size: 3.5 })],
}));

test("pickFormat: 같은 씨앗이면 같은 고르기, 다른 씨앗이면 다를 수 있다", () => {
  assert.deepEqual(pickFormat(pages, 7), pickFormat(pages, 7));
  const kinds = pickFormat(pages, 7);
  assert.deepEqual(Object.keys(kinds).sort(), ["bold", "color", "size"]);
});

test("pickFormat: 상한(쪽당 3줄·문서당 10줄)을 지키고 막힌 줄·빈 줄은 고르지 않는다", () => {
  const picked = pickFormat(pages, 11);
  for (const [kind, edits] of Object.entries(picked)) {
    assert.ok(edits.length <= LIMITS_B.perDoc, `${kind} ${edits.length}`);
    const perPage = Map.groupBy(edits, (e) => e.page);
    for (const list of perPage.values()) assert.ok(list.length <= LIMITS_B.perPage, kind);
    for (const e of edits) {
      assert.notEqual(e.line, 2);
      assert.notEqual(e.line, 3);
      assert.equal(e.text, e.from, "서식 편집은 글을 바꾸지 않는다");
      assert.equal(e.kind, kind);
    }
  }
  assert.equal(picked.color.length, 2 * LIMITS_B.perPage, "색은 쪽 0·3(세 갈래가 쪽을 나눈다) × 쪽당 3줄");
});

test("pickFormat: 색은 원래 채움과 다르고, 크기는 배율을 건 pt 가 받는 범위 안, 굵게는 bold 만", () => {
  const picked = pickFormat(pages, 3);
  const at = (e) => pages[e.page].lines.find((l) => l.line === e.line);
  for (const e of picked.color) {
    assert.match(e.format.color, /^#[0-9a-f]{6}$/);
    assert.notEqual(e.format.color, at(e).fill);
    assert.deepEqual(Object.keys(e.format), ["color"]);
  }
  for (const e of picked.size) {
    const pt = at(e).size * e.format.scale;
    assert.ok(pt >= FONT_SIZE_RANGE[0] && pt <= FONT_SIZE_RANGE[1], String(pt));
    assert.notEqual(e.format.scale, 1);
  }
  for (const e of picked.bold) assert.deepEqual(e.format, { bold: true });
});

test("pickQuery: 두 번 이상 나오는 2~4자 낱말, 바꿀 말은 찍힌 글자만·찍히지 않은 글자를 섞은 말 둘", () => {
  const info = [{ index: 0, lines: [line(0, "fee and the dog"), line(1, "the cat fee")] }, { index: 1, lines: [line(0, "the end")] }];
  const printed = new Set([..."feandthogcuy "]);
  const q = pickQuery(info, printed);
  assert.equal(q.query, "the");
  assert.notEqual(q.replacement.toLowerCase(), q.query);
  assert.ok([...q.replacement].every((c) => printed.has(c)), q.replacement);
  assert.ok([...q.missing].some((c) => !printed.has(c)), q.missing);
  assert.equal([...q.missing].length, [...q.query].length);
  assert.deepEqual(pickQuery(info, printed), q);
});

test("pickQuery: 되풀이되는 낱말이 없으면 null", () => {
  assert.equal(pickQuery([{ index: 0, lines: [line(0, "one two three")] }], new Set([..."onetwhr"])), null);
});

/** 쪽 n, 쪽마다 고를 수 있는 줄 m */
const many = (n, m) => Array.from({ length: n }, (_, p) => ({ index: p * 3, lines: Array.from({ length: m }, (_, i) => line(i, `w${p} ${i}`)) }));

test("pickFormat(과제 12 수정 1): 확인한 쪽 전체에 고르게 흩고, 세 갈래는 서로 다른 쪽을 쓴다", () => {
  const info = many(30, 5);
  const picked = pickFormat(info, 5);
  const pagesOf = (k) => new Set(picked[k].map((e) => e.page));
  for (const k of ["color", "bold", "size"]) {
    assert.equal(picked[k].length, LIMITS_B.perDoc, k);
    const ps = [...pagesOf(k)].sort((a, b) => a - b);
    assert.ok(ps[0] <= 9 && ps.at(-1) >= 75, `${k}: ${ps}`); // 0~87 쪽 가운데 앞·뒤 모두에 닿는다
  }
  for (const [a, b] of [["color", "bold"], ["color", "size"], ["bold", "size"]]) assert.equal([...pagesOf(a)].filter((p) => pagesOf(b).has(p)).length, 0, `${a}·${b}`);
  assert.deepEqual(pickFormat(info, 5), picked, "씨앗 재현");
});

test("pickFormat(과제 12 수정 1 — 시험 틈): 쪽이 적고 쪽마다 줄이 많아도 쪽당 3줄을 넘지 않는다(쪽이 셋 아래면 갈래가 쪽을 함께 쓴다)", () => {
  const picked = pickFormat(many(2, 6), 9);
  for (const [k, edits] of Object.entries(picked)) {
    assert.equal(edits.length, 2 * LIMITS_B.perPage, k);
    for (const list of Map.groupBy(edits, (e) => e.page).values()) assert.equal(list.length, LIMITS_B.perPage, k);
  }
});

test("pickQuery(과제 12 수정 1 — 시험 틈): 가장 많이 나와도 찍히지 않은 글자가 든 낱말은 고르지 않는다", () => {
  const info = [{ index: 0, lines: [line(0, "zq zq zq the"), line(1, "the zq")] }];
  assert.equal(pickQuery(info, new Set([..."theabcdЖ"])).query, "the");
});
