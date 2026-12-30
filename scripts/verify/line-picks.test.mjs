import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS, mulberry32, pickEdits, seedOf } from "./line-picks.mjs";

// 폰트 F: A·B·C 폭 500, D 600, X 는 찍힌 적 없음(폭 500). 폰트 G: 찍힌 글자는 Q 하나
const printed = new Map([["F", new Map([["A", 500], ["B", 500], ["C", 500], ["D", 600]])], ["G", new Map([["Q", 700]])]]);
const unprinted = new Map([["F", new Map([["X", 500]])]]);
const glyphs = (s, font = "F") => [...s].map((ch, i) => (ch === " " ? { kind: "gap" } : { kind: "glyph", k: i, text: ch, font, width: printed.get(font)?.get(ch) ?? 500 }));

/** 쪽 n 개 × 쪽마다 줄 m 개(모두 "ABCD AB") */
function doc(n, m, opts = {}) {
  const pages = [];
  const units = new Map();
  for (let p = 0; p < n; p++) {
    const lines = [];
    for (let l = 0; l < m; l++) {
      const text = opts.text?.(p, l) ?? "ABCD AB";
      lines.push({ line: l, print: `p${p}l${l}`, text, block: opts.block?.(p, l) ?? null });
      units.set(`${p}:${l}`, glyphs(text, opts.font?.(p, l)));
    }
    pages.push({ index: p, lines });
  }
  return { pages, facts: { units, printed, unprinted } };
}

test("난수: 같은 씨앗이면 같은 수열, 문서 이름에서 씨앗을 뽑는다", () => {
  const a = mulberry32(seedOf("x.pdf")), b = mulberry32(seedOf("x.pdf")), c = mulberry32(seedOf("y.pdf"));
  const xs = [a(), a(), a()];
  assert.deepEqual([b(), b(), b()], xs);
  assert.notDeepEqual([c(), c(), c()], xs);
  assert.ok(xs.every((v) => v >= 0 && v < 1));
});

test("같은 씨앗이면 같은 편집", () => {
  const { pages, facts } = doc(4, 6);
  assert.deepEqual(pickEdits(pages, facts, seedOf("a.pdf")), pickEdits(pages, facts, seedOf("a.pdf")));
});

test("원점 유지 편집은 찍힌·폭이 같은·다른 글자만 고르고, 후보가 없는 줄은 건너뛴다", () => {
  // 줄 1 은 폰트 G(찍힌 글자 Q 하나 — 바꿀 다른 글자가 없다)
  const { pages, facts } = doc(1, 2, { text: (p, l) => (l === 0 ? "ABD" : "QQQ"), font: (p, l) => (l === 0 ? "F" : "G") });
  const r = pickEdits(pages, facts, seedOf("k.pdf"));
  assert.ok(r.keep.length >= 1);
  for (const e of r.keep) {
    assert.equal(e.line, 0);
    const [i] = e.at;
    const from = [...e.from][i], to = [...e.text][i];
    assert.notEqual(from, to);
    assert.equal(printed.get("F").get(to), printed.get("F").get(from)); // 폭이 같다(D 는 600 이라 후보가 아니다)
    assert.notEqual(to, "X"); // 찍힌 적 없는 글자는 원점 유지 편집에 쓰지 않는다
  }
});

test("고칠 수 없는 줄(block !== null)은 어느 갈래에도 고르지 않는다", () => {
  const { pages, facts } = doc(2, 4, { block: (p, l) => (l % 2 === 0 ? "form" : null), text: () => "AB 12/31 CD" });
  const r = pickEdits(pages, facts, seedOf("b.pdf"));
  for (const list of Object.values(r)) for (const e of list) assert.equal(e.line % 2, 1, JSON.stringify(e));
});

test("상한: 쪽당 3줄·문서당 30줄, 지우기는 문서당 10건", () => {
  const { pages, facts } = doc(20, 8);
  const r = pickEdits(pages, facts, seedOf("c.pdf"));
  for (const kind of ["keep", "twoSpans", "retype", "relayout"]) {
    const lines = new Set(r[kind].map((e) => `${e.page}:${e.line}`));
    assert.ok(lines.size <= LIMITS.linesPerDoc, `${kind} ${lines.size}`);
    for (const p of pages) assert.ok(r[kind].filter((e) => e.page === p.index).length <= LIMITS.linesPerPage, kind);
  }
  assert.equal(r.keep.length, LIMITS.linesPerDoc);
  assert.ok(r.erase.length <= LIMITS.erasePerDoc && r.erase.length > 0);
  assert.deepEqual(new Set(r.erase.map((e) => e.kind)), new Set(["end", "middle", "whole"]));
});

test("두 구간 편집의 두 자리는 떨어져 있다(사이에 바뀌지 않는 글자 하나 이상)", () => {
  const { pages, facts } = doc(3, 3);
  const r = pickEdits(pages, facts, seedOf("t.pdf"));
  assert.ok(r.twoSpans.length > 0);
  for (const e of r.twoSpans) {
    const [i, j] = e.at;
    assert.ok(j - i >= 2, JSON.stringify(e));
    const from = [...e.from], to = [...e.text];
    assert.equal(from.filter((c, x) => c !== to[x]).length, 2);
  }
});

test("지우기·폭 다른 글자·날짜 금액·찍힌 적 없는 글자의 모양", () => {
  const { pages, facts } = doc(1, 3, { text: (p, l) => ["ABCD AB", "AB 2024-12 CD", "ABCA"][l] });
  const r = pickEdits(pages, facts, seedOf("m.pdf"));
  for (const e of r.erase) {
    if (e.kind === "whole") assert.equal(e.text, "");
    else assert.equal([...e.text].length, [...e.from].length - 1);
    assert.ok(e.erased.length >= 1 && e.erased.every((k) => Number.isInteger(k)));
  }
  for (const e of r.retype) assert.notEqual(printed.get("F").get([...e.text][e.at[0]]), printed.get("F").get([...e.from][e.at[0]]));
  const date = r.dateAmount.find((e) => e.line === 1 && e.kind === "digits");
  assert.equal(date?.text, "AB 3135-23 CD");
  for (const e of r.unprinted) assert.equal([...e.text][e.at[0]], "X");
  for (const e of r.relayout) assert.equal(e.text, e.from);
});
