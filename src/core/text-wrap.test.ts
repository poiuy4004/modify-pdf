// 줄 나눔(3단계 계획 과제 7, 스펙 5.2). 측정은 글자(grapheme) 수 × 10 — 글꼴과 무관하게 규칙만 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_LINE_START, isCjk, isNoLineStart, wrapText } from "./text-wrap.ts";

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const count = (s: string): number => [...seg.segment(s)].length;
const measure = (s: string): number => count(s) * 10;
const texts = (t: string, w: number): string[] => wrapText(t, w, measure).map((l) => l.text);

test("과제 사례: 한글 글자 사이, 공백 뒤, 줄 머리 금지, 긴 낱말, 라틴–한글 붙음", () => {
  assert.deepEqual(texts("가나다라마바", 35), ["가나다", "라마바"]);
  assert.deepEqual(texts("hello world foo", 60), ["hello", "world", "foo"]);
  assert.deepEqual(texts("가나다。라", 30), ["가나다。", "라"]);
  assert.deepEqual(texts("abcdefghij", 35), ["abc", "def", "ghi", "j"]);
  assert.deepEqual(texts("PDF는좋다", 40), ["PDF는", "좋다"]);
});

test("빈 문단도 빈 줄 하나, 문단 끝 줄만 hard(마지막 문단은 false)", () => {
  assert.deepEqual(wrapText("가\n\n나", 100, measure), [
    { text: "가", width: 10, hard: true },
    { text: "", width: 0, hard: true },
    { text: "나", width: 10, hard: false },
  ]);
  // 나뉜 줄(문단 안)은 hard 가 아니다
  assert.deepEqual(wrapText("가나다라\n마", 20, measure).map((l) => [l.text, l.hard]), [["가나", false], ["다라", true], ["마", false]]);
  assert.deepEqual(wrapText("", 100, measure), [{ text: "", width: 0, hard: false }]);
  assert.deepEqual(texts("\n", 100), ["", ""]);
});

test("\\r\\n·\\r 은 \\n, 탭은 공백 하나", () => {
  assert.deepEqual(texts("가\r\n나\r다", 100), ["가", "나", "다"]);
  assert.deepEqual(wrapText("a\tb", 100, measure), [{ text: "a b", width: 30, hard: false }]);
});

test("결합 문자는 한 글자(grapheme 단위), 대행 쌍·그림 글자 묶음도 한 글자", () => {
  assert.deepEqual(texts("e\u0301e\u0301e\u0301", 20), ["e\u0301e\u0301", "e\u0301"]); // 나눌 자리 없음 + 너비 넘음 → 글자 단위
  assert.deepEqual(texts("abc\u0301d", 25), ["ab", "c\u0301d"]);
  assert.deepEqual(texts("\u{1F468}\u200D\u{1F469}x", 10), ["\u{1F468}\u200D\u{1F469}", "x"]);
});

test("끝 공백: 줄 글에서 빠지고 너비에도 들지 않으며, 너비를 넘어도 그 줄에 매단다. 앞·가운데 공백은 그대로", () => {
  const lines = wrapText("ab    cd", 20, measure);
  assert.deepEqual(lines, [{ text: "ab", width: 20, hard: false }, { text: "cd", width: 20, hard: false }]);
  assert.deepEqual(texts("  ab cd", 100), ["  ab cd"]);
  assert.deepEqual(texts("a  b", 40), ["a  b"]);
  assert.deepEqual(wrapText("   ", 100, measure), [{ text: "", width: 0, hard: false }]);
});

test("줄 머리 금지 문자: 앞 줄에 매달고(너비를 넘어도) 그 뒤에서 나눈다. 글자 단위로 나눌 때도 줄 머리에 두지 않는다", () => {
  assert.deepEqual(texts("가나다」』라", 30), ["가나다」』", "라"]);
  assert.deepEqual(texts("hello, world", 50), ["hello,", "world"]);
  assert.deepEqual(texts("abc.def", 30), ["abc.", "def"]);
  // 가나 장음(ー)은 isCjk 이지만 줄 머리 금지라 그 앞에서 나누지 않는다
  assert.deepEqual(texts("カーカー", 10), ["カー", "カー"]);
  // 닫는 괄호 뒤 한글은 나눌 자리다(괄호 앞 글자가 한글)
  assert.deepEqual(texts("가)나", 20), ["가)", "나"]);
  // 라틴 뒤 마침표 다음 한글은 나누지 않는다(앞 글자가 한글이 아님) → 글자 단위
  assert.deepEqual(texts("ab.가", 20), ["ab.", "가"]);
});

test("상자 너비가 글자 하나보다 좁아도 한 줄에 적어도 한 글자(무한 고리 없음)", () => {
  assert.deepEqual(texts("가나다", 5), ["가", "나", "다"]);
  assert.deepEqual(texts("abc", 0), ["a", "b", "c"]);
  assert.deepEqual(texts("a b", -1), ["a", "b"]);
  // 줄 머리 금지 문자만 이어지면 끌어내릴 앞 글자가 없어 모두 매단다(규칙 3 — 재검토 I1)
  assert.deepEqual(texts("。。。", 5), ["。。。"]);
  const long = "가".repeat(500);
  assert.equal(wrapText(long, 1, measure).length, 500);
});

test("줄 너비는 끝 공백을 뺀 글의 measure 그대로(측정 함수를 그 줄 글로 부른다)", () => {
  const calls: string[] = [];
  const m = (s: string): number => {
    calls.push(s);
    return s.length * 7 + 0.25;
  };
  const lines = wrapText("one two three", 60, m);
  for (const l of lines) assert.equal(l.width, l.text.length * 7 + 0.25);
  assert.ok(lines.every((l) => calls.includes(l.text)));
});

test("NO_LINE_START 는 과제에 적힌 글자 그대로, isCjk 는 적힌 범위 그대로", () => {
  const listed = ") ] } 〉 》 」 』 】 〕 〗 〙 〛 ） ］ ｝ 、 。 ， ． ・ ： ； ？ ！ ー … ‥ , . ; : ! ? % ’ ” · ｣".split(" ");
  assert.deepEqual([...NO_LINE_START].sort(), [...listed].sort());
  for (const c of ["가", "힣", "\u1100", "\u11FF", "\u3131", "\u318F", "\u3400", "\u4DBF", "一", "\u9FFF", "\uF900", "\uFAFF", "ぁ", "ア", "\u30FF", "\u1112\u1161\u11AB"]) {
    assert.ok(isCjk(c), c);
  }
  for (const c of ["a", "1", " ", "。", "\u3000", "\u{20000}", "\uFF21", "é"]) assert.ok(!isCjk(c), JSON.stringify(c));
});

test("measure 를 부르는 횟수는 줄마다 낱말 수가 아니라 대략 로그 수준(2,000자 한글 → 줄 너비 400)", () => {
  let calls = 0;
  const text = Array.from({ length: 2000 }, (_, i) => (i % 9 === 8 ? " " : String.fromCharCode(0xac00 + i))).join("");
  const lines = wrapText(text, 400, (s) => (calls++, measure(s)));
  assert.ok(lines.every((l) => l.width <= 400));
  assert.ok(calls < lines.length * 20, `measure ${calls}번, 줄 ${lines.length}개`);
  // 같은 결과를 한 글자씩 늘려 보는 순진한 줄 나눔과 견준다
  assert.deepEqual(lines.map((l) => l.text), naive(text, 400));
});

/** 시험용 기준: 나눌 자리마다 한 덩어리씩 붙여 보는 줄 나눔(규칙은 같다 — CJK 사이·공백 뒤에서 나눔) */
function naive(text: string, w: number): string[] {
  const g = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((x) => x.segment);
  const out: string[] = [];
  let cur = "";
  for (const x of g) {
    const next = cur + x;
    if (measure(next.replace(/ +$/, "")) <= w) cur = next;
    else {
      out.push(cur.replace(/ +$/, ""));
      cur = x;
    }
  }
  out.push(cur.replace(/ +$/, ""));
  return out;
}

// ── 수정 1회차(과제 7 검토 I2·M2·M3) ──

const m6 = (s: string): number => count(s) * 6;

test("문단 머리 공백 뒤 덩어리가 넘쳐도 빈 줄을 만들지 않고 들여쓰기를 첫 줄에 남긴다(검토 I2)", () => {
  assert.deepEqual(wrapText("    Lorem ipsum", 30, m6).map((l) => l.text), ["    L", "orem", "ipsum"]);
  const url = wrapText("  https://example.com/very/long/path/to/resource", 120, m6).map((l) => l.text);
  assert.ok(url.every((l) => l !== ""), JSON.stringify(url));
  assert.ok(url[0]!.startsWith("  h"), JSON.stringify(url));
  assert.equal(url.join(""), "  https://example.com/very/long/path/to/resource");
  // 공백만인 문단은 그대로 빈 줄 하나
  assert.deepEqual(wrapText("   \n가", 30, m6).map((l) => l.text), ["", "가"]);
});

test("줄 머리 금지 문자는 어떤 경우에도 줄 머리에 오지 않는다: 둘까지 매달고, 넘치면 앞 글자와 함께 끌어내리고, 그럴 수 없으면 모두 매단다(재검토 I1)", () => {
  assert.deepEqual(texts("그래서... 그리고", 30), ["그래", "서...", "그리고"]);
  assert.deepEqual(texts("Hello!!! world", 50), ["Hell", "o!!!", "world"]);
  assert.deepEqual(texts("정말??? 응", 20), ["정", "말???", "응"]);
  assert.deepEqual(texts("와!!!", 10), ["와!!!"]);
  assert.deepEqual(texts("가나다" + "。".repeat(50), 30), ["가나", "다" + "。".repeat(50)]);
  assert.deepEqual(texts("word" + ".".repeat(40), 40), ["wor", "d" + ".".repeat(40)]);
  assert.deepEqual(texts("말했다……… 끝", 30), ["말했", "다………", "끝"]);
  // 둘까지는 매달아 그 줄에 든다(너비를 넘어도)
  assert.deepEqual(texts("말? …… 끝", 20), ["말? ……", "끝"]);
  assert.deepEqual(texts("말? ……… 끝", 20), ["말? ………", "끝"]);
  assert.deepEqual(texts("가나다。라", 30), ["가나다。", "라"]);
  assert.deepEqual(texts("가나다」』라", 30), ["가나다」』", "라"]);
  // 공백 뒤 금지 문자 묶음도 줄 머리에 두지 않는다
  assert.deepEqual(texts("abcd !!!", 40), ["abc", "d !!!"]);
});

/** 줄 끝의 공백·폭 0 글자와 금지 문자 둘까지 뺀 글(all 이면 금지 문자를 모두) — 첫 보이는 글자는 남긴다 */
function hangCore(line: string, all = false): string {
  const g = [...seg.segment(line)].map((x) => x.segment);
  let hung = 0;
  for (;;) {
    const last = g.at(-1);
    if (last === undefined || (g.length === 1 && !/^[ \p{Default_Ignorable_Code_Point}]+$/u.test(last))) break;
    if (/^[ \p{Default_Ignorable_Code_Point}]+$/u.test(last)) g.pop();
    else if (isNoLineStart(last) && (all || hung < 2)) (g.pop(), hung++);
    else break;
  }
  return g.join("");
}

test("끝 공백 뒤 폭 0 글자(SHY·ZWSP·ZWJ)는 끝 공백과 함께 빠진다 — 공백이 줄 너비에 들지 않는다(검토 M3)", () => {
  assert.deepEqual(wrapText("a \u00AD", 100, measure), [{ text: "a", width: 10, hard: false }]);
  assert.deepEqual(wrapText("끝. \u200B", 100, measure).map((l) => l.text), ["끝."]);
  // 공백 + ZWJ 한 덩어리 뒤에서 나누고 다음 줄 머리에 두지 않는다
  assert.deepEqual(texts("ab \u200Dcd", 20), ["ab", "cd"]);
});

test("무작위 불변식: 원문 빈 문단 말고 빈 줄 없음, 줄을 이으면(빠진 끝 공백 말고) 원문, 줄 머리에 금지 문자 없음, 넘친 줄은 억지로 둔 한 글자뿐(검토 I2·재검토 I1)", () => {
  let s = 7;
  const rnd = (n: number): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n | 0;
  const pool = ["가", "나", "한", "a", "b", "W", "ﬁ", " ", " ", "  ", "。", "」", ".", ",", "…", "!", "?", "..", "\u200B", "e\u0301", "PDF", "!\u200D", ")\uFE0F", "。\u0301"];
  for (let k = 0; k < 3000; k++) {
    let t = " ".repeat(rnd(4));
    const n = rnd(40);
    for (let i = 0; i < n; i++) t += rnd(25) === 0 ? "\n" + " ".repeat(rnd(3)) : pool[rnd(pool.length)];
    const w = rnd(120);
    const lines = wrapText(t, w, measure);
    const paras = t.split("\n");
    let i = 0;
    for (const p of paras) {
      const mine: string[] = [];
      for (;;) {
        const l = lines[i++]!;
        mine.push(l.text);
        if (l.hard || i === lines.length) break;
      }
      const ctx = JSON.stringify({ t, w, p, mine });
      if (/^[ \p{Default_Ignorable_Code_Point}]*$/u.test(p)) assert.deepEqual(mine, [""], ctx);
      else assert.ok(mine.every((l) => l !== ""), ctx);
      assert.equal(mine.join("").replace(/[ \u200B]/g, ""), p.replace(/[ \u200B]/g, ""), ctx);
      const solidCount = (x: string): number => [...seg.segment(x)].filter((y) => !/^[ \p{Default_Ignorable_Code_Point}]+$/u.test(y.segment)).length;
      mine.forEach((l, j) => {
        // 넘친 줄은 억지로 둔 한 글자(와 매단 것)뿐. 금지 문자를 셋 넘게 매다는 것도 끌어내릴 앞 글자가 없을 때뿐
        assert.ok(measure(hangCore(l, true)) <= Math.max(w, 0) || solidCount(hangCore(l, true)) <= 1, `${ctx} ${JSON.stringify(l)}`);
        assert.ok(measure(hangCore(l)) <= Math.max(w, 0) || solidCount(hangCore(l, true)) <= 1, `${ctx} 매달기 ${JSON.stringify(l)}`);
        // 어떤 줄도 줄 머리 금지 문자로 시작하지 않는다(문단 첫 줄은 원문이 그렇게 시작할 때만). 줄 끝 금지 규칙은 계획에 없다
        const head = [...seg.segment(l)].map((x) => x.segment).find((x) => !/^[ \p{Default_Ignorable_Code_Point}]+$/u.test(x));
        if (j > 0) assert.ok(head === undefined || !isNoLineStart(head), `${ctx} 줄 머리 ${JSON.stringify(l)}`);
      });
    }
    assert.equal(i, lines.length);
  }
});

test("금지 문자 묶음이 긴 글도 고리가 끝나고 measure 부름이 글 길이에 거의 비례한다(재검토 I1)", () => {
  for (const [t, w] of [["!".repeat(10000), 10], [("가" + "!".repeat(5)).repeat(2000), 30], [("ab" + ".".repeat(3) + " ").repeat(2000), 40]] as const) {
    let calls = 0;
    const lines = wrapText(t, w, (s) => (calls++, measure(s)));
    assert.equal(lines.map((l) => l.text).join("").replace(/ /g, ""), t.replace(/ /g, ""));
    assert.ok(calls < count(t) * 6, `${t.slice(0, 12)} measure ${calls}번`);
  }
});

test("금지 문자 판정은 글자(grapheme)의 첫 코드 포인트로: 뒤에 ZWJ·변이 선택자·결합 부호가 붙어도 줄 머리에 오지 않는다 — 재검토 m2", () => {
  assert.deepEqual(texts("abc !\u200D", 30), ["abc !\u200D"]);
  assert.deepEqual(texts("가나다!\uFE0F라", 30), ["가나다!\uFE0F", "라"]);
  assert.deepEqual(texts("가나다.\u0301라", 30), ["가나다.\u0301", "라"]);
  assert.deepEqual(texts("가나다)\u200D→", 30), ["가나", "다)\u200D→"]);
  assert.ok(isNoLineStart("!\u200D") && isNoLineStart("。\u0301") && !isNoLineStart("가!"));
});
