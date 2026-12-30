import { test } from "node:test";
import assert from "node:assert/strict";
import { foldRemnant, foldRemnantText, remnantTerms } from "./remnant-text.ts";

test("foldRemnant: NFC·라틴만 소문자·모든 공백 지움, 자리 표", () => {
  const r = foldRemnant("Kim  ÓK 홍 길동　ΣΑ");
  assert.equal(r.text, "kimók홍길동ΣΑ");
  assert.equal(r.map[3], 5); // "Ó"(분해형) → NFC "Ó" → "ó", 원래 자리 5
});

test("foldRemnant: 줄바꿈 없는 공백·전각 공백·폭 없는 공백도 지운다", () => {
  const r = foldRemnant("a b​c　d");
  assert.equal(r.text, "abcd");
  assert.deepEqual([...r.map], [0, 2, 4, 6]);
});

const keys = (lines: string[][]) => new Set(remnantTerms(lines).terms.map((t) => `${t.kind}:${t.folded}`));

test("remnantTerms: 조각마다 줄 말, 낱말은 두 글자 묶음 이상·글자 포함", () => {
  const s = keys([["홍길동 (주)", "x 010"]]);
  assert.ok(s.has("line:홍길동(주)"));
  assert.ok(s.has("line:x010"));
  assert.ok(!s.has("line:홍길동(주)x010")); // 조각끼리 잇지 않는다(D3 ①)
  assert.ok(s.has("word:홍길동") && s.has("word:(주)") && s.has("word:010"));
  assert.ok(!s.has("word:x"));
});

test("remnantTerms: 기호만의 말은 넣지 않는다", () => {
  const s = keys([["-- (·) ab"]]);
  assert.ok(!s.has("word:--") && !s.has("word:(·)"));
  assert.ok(s.has("word:ab"));
  const only = keys([["--"], ["(·)"], ["••"]]); // 기호만의 조각은 줄 말도 만들지 않는다(검토 I1)
  assert.equal(only.size, 0);
});

test("remnantTerms: 하이픈 낱말과 줄 끝 하이픈 이음은 두 꼴", () => {
  const s = keys([["KIM-7731"], ["call LEE-"], ["5522 now"]]);
  assert.ok(s.has("word:kim-7731") && s.has("joined:kim7731"));
  assert.ok(s.has("joined:lee-5522") && s.has("joined:lee5522")); // 줄 끝 "LEE-" + 다음 줄 "5522"
});

test("remnantTerms: 같은 말은 하나로, 줄 말과 낱말이 같으면 낱말로 남긴다", () => {
  const r = remnantTerms([["홍길동"], ["홍길동"]]);
  assert.deepEqual(r.terms.map((t) => `${t.kind}:${t.folded}`), ["word:홍길동"]);
  assert.equal(r.dropped, 0);
});

test("remnantTerms: 상한을 넘으면 줄 말부터, 다음은 짧은 낱말부터 버린다", () => {
  const words = Array.from({ length: 2100 }, (_, i) => `w${String(i).padStart(4, "0")}`);
  const runs: string[] = [];
  for (let i = 0; i < words.length; i += 3) runs.push(words.slice(i, i + 3).join(" ")); // 줄 말 700 + 낱말 2100
  const r = remnantTerms([runs]);
  assert.equal(r.terms.length, 2000);
  assert.ok(r.terms.every((t) => t.kind !== "line"));
  assert.equal(r.dropped, 2800 - 2000);
  const small = remnantTerms([runs.slice(0, 650)]); // 줄 말 650 + 낱말 1950 = 2600 → 줄 말 600 만 버린다
  assert.equal(small.terms.filter((t) => t.kind === "line").length, 50);
});

test("remnantTerms: 낱말끼리 넘치면 짧은 것부터 버린다", () => {
  const long = Array.from({ length: 1990 }, (_, i) => `long${String(i).padStart(4, "0")}`);
  const short = Array.from({ length: 20 }, (_, i) => `s${String(i).padStart(2, "0")}`);
  const r = remnantTerms([...long, ...short].map((w) => [w])); // 조각 = 낱말 하나 → 낱말 2010
  assert.equal(r.terms.length, 2000);
  assert.equal(r.dropped, 10);
  assert.equal(r.terms.filter((t) => t.folded.startsWith("s")).length, 10);
  assert.ok(r.terms.every((t) => t.kind === "word"));
});

test("remnantTerms: 줄 말 길이 상한(200)을 넘는 조각은 줄 말로 넣지 않는다", () => {
  const s = keys([["ab".repeat(101)]]); // 202 글자 한 낱말 — 줄 말은 빠지고, 낱말도 길이 상한(최종 고침 I2·M6)으로 빠진다
  assert.ok(!s.has(`line:${"ab".repeat(101)}`));
  assert.ok(!s.has(`word:${"ab".repeat(101)}`));
  assert.ok(keys([["ab".repeat(100)]]).has(`word:${"ab".repeat(100)}`), "200 글자 낱말은 남는다");
  const two = keys([[`${"a".repeat(150)} ${"b".repeat(60)}`]]);
  assert.equal([...two].filter((k) => k.startsWith("line:")).length, 0);
});

test("foldRemnant: 조합형 자모는 음절과, NFD 는 NFC 와 같은 글로 접힌다", () => {
  assert.equal(foldRemnant("\u1100\u1175\u11AF\u1103\u1169\u11BC").text, foldRemnant("\uAE38\uB3D9").text);
  assert.equal(foldRemnant("Jose\u0301").text, foldRemnant("JOS\u00C9").text);
});

test("foldRemnant: 한 묶음이 여러 단위로 늘어나도 자리 표가 맞는다", () => {
  const r = foldRemnant("\u0130x"); // İ → "i̇"(두 단위)
  assert.equal(r.text, "i\u0307x");
  assert.deepEqual([...r.map], [0, 0, 1]);
});

test("foldRemnant: 하이픈 변형을 하나로 — U+2010 은 U+002D 로, 부드러운 하이픈은 지운다(검토 M2)", () => {
  const r = foldRemnant("KIM\u20107731 KIM\u00AD7731 KIM-7731");
  assert.equal(r.text, "kim-7731kim7731kim-7731");
  assert.equal(r.text.length, r.map.length);
  assert.equal(r.map[3], 3); // U+2010 자리
  assert.equal(r.map[11], 13); // 부드러운 하이픈 뒤 "7" 은 원래 자리 13
  const s = keys([["KIM\u00AD7731"]]);
  assert.ok(s.has("word:kim7731"));
});

test("remnantTerms: 줄 끝 하이픈 이음도 글자·숫자를 품어야 한다", () => {
  const s = keys([["ab --"], ["-- cd"]]);
  assert.equal([...s].filter((k) => k.startsWith("joined:")).length, 0);
});

test("remnantTerms: 줄 말 길이 경계 — 200 은 넣고 201 은 뺀다", () => {
  const at = (n: number) => keys([[`${"a".repeat(100)} ${"b".repeat(n - 100)}`]]);
  assert.equal([...at(200)].filter((k) => k.startsWith("line:")).length, 1);
  assert.equal([...at(201)].filter((k) => k.startsWith("line:")).length, 0);
});

test("remnantTerms: 낱말·이음 말 길이 상한 200(최종 고침 I2·M6) — 201 은 찾지 않고 dropped 로 센다", () => {
  const ok = remnantTerms([["a".repeat(200)]]);
  assert.deepEqual([ok.terms.filter((t) => t.kind === "word").length, ok.dropped], [1, 0]);
  const long = remnantTerms([[`${"a".repeat(201)} kim`]]);
  assert.deepEqual([long.terms.map((t) => t.folded), long.dropped], [["kim"], 1]);
  const joined = remnantTerms([[`${"a".repeat(150)}-`], ["b".repeat(60)]]);
  assert.ok(joined.terms.every((t) => t.folded.length <= 200));
  assert.equal(joined.dropped, 2, "이음 두 꼴(하이픈 있음·뺌) 모두 201 단위 넘음");
});

test("foldRemnantText: foldRemnant 의 글과 같다 — 자리표 없이(최종 고침 M2)", () => {
  for (const s of ["", "Kim 7731", "가́ 나­다", "A‐b​c　D", "𠀀x", "ﬁ  ǅ"]) assert.equal(foldRemnantText(s), foldRemnant(s).text);
});
