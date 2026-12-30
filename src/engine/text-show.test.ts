import { test } from "node:test";
import assert from "node:assert/strict";
import { readStringBytes } from "./content-strings.ts";
import { applyPatches } from "./line-patch.ts";
import { hexString, parseShow, splicePiece, type PieceEdit, type ShowString } from "./text-show.ts";

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const strings = (src: string) => (parseShow(b(src), 0, src.length) ?? []).filter((p): p is ShowString => p.kind === "string");
const spans = (src: string, p: ShowString) => [...p.data].map((_, k) => src.slice(p.at[2 * k]!, p.at[2 * k + 1]!));

test("리터럴 문자열: 이스케이프·8진·안쪽 괄호·줄 잇기", () => {
  const src = "(A\\(B\\101\\\\ (x) \\\ny\\9)";
  const [p] = strings(src);
  assert.equal(p!.hex, false);
  assert.deepEqual([...p!.data], [...b("A(BA\\ (x) y9")]);
  assert.deepEqual(spans(src, p!).slice(0, 5), ["A", "\\(", "B", "\\101", "\\\\"]);
});

test("리터럴 문자열의 날 줄 끝은 0x0a 하나다", () => {
  const [p] = strings("(a\r\nb\rc)");
  assert.deepEqual([...p!.data], [0x61, 0x0a, 0x62, 0x0a, 0x63]);
});

test("16진 문자열: 공백을 건너뛰고 홀수 끝은 낮은 자리 0", () => {
  const src = "<41 4 2 c>";
  const [p] = strings(src);
  assert.equal(p!.hex, true);
  assert.deepEqual([...p!.data], [0x41, 0x42, 0xc0]);
  assert.deepEqual(spans(src, p!), ["41", "4 2", "c"]);
});

test("배열: 문자열과 숫자 조각을 차례로, 자리와 함께", () => {
  const src = "[(AB) -120.5 <4344> 7]";
  const pieces = parseShow(b(src), 0, src.length)!;
  assert.deepEqual(pieces.map((p) => p.kind), ["string", "number", "string", "number"]);
  assert.deepEqual(pieces.map((p) => src.slice(p.start, p.end)), ["(AB)", "-120.5", "<4344>", "7"]);
  assert.equal((pieces[1] as { value: number }).value, -120.5);
});

test("문자열도 배열도 아니면 null", () => {
  assert.equal(parseShow(b("/Name"), 0, 5), null);
  assert.equal(parseShow(b("<< /A 1 >>"), 0, 10), null);
});

test("배열 안에 문자열·숫자 말고 다른 것이 있거나 닫히지 않으면 null", () => {
  for (const src of ["[(a) /N]", "[(a) [(b)]]", "[(a) << >>]", "[(a) true]", "[(a) 5", "(abc", "<41", "<4G>", "(a) (b)"]) {
    assert.equal(parseShow(b(src), 0, src.length), null, src);
  }
});

test("범위 [start, end) 안만 읽는다(앞뒤 바이트와 상관없이)", () => {
  const src = "xx [(A) 3] TJ";
  const pieces = parseShow(b(src), 3, 10)!;
  assert.deepEqual(pieces.map((p) => src.slice(p.start, p.end)), ["(A)", "3"]);
  // 끝을 문자열 한가운데로 자르면 닫히지 않은 것
  assert.equal(parseShow(b("(abc) Tj"), 0, 3), null);
});

test("풀기 규칙이 readStringBytes 와 같다", () => {
  const cases = [
    "(a\\053\\8\\\r\nb)", "<4a4B 4>", "(\\0\\00\\000\\400)", "(((nest)))",
    "(a\rb)", "(a\nb)", "(a\r\n\r\nb)", "(\\\nx\\\ry\\\r\nz)", "(\\n\\r\\t\\b\\f\\(\\)\\\\\\q)",
    "(\\12a\\1234)", "(a(\\))b)", "<>", "< >", "<a>", "<\n41\t42\r>", "()",
    "[(A) -20 <42> 3.5 (B\\)) .5 <4 3>]", "[]", "[ ]",
  ];
  for (const src of cases) {
    const pieces = parseShow(b(src), 0, src.length);
    assert.ok(pieces !== null, src);
    const data = pieces.flatMap((p) => (p.kind === "string" ? [...p.data] : []));
    assert.deepEqual(data, [...readStringBytes(b(src), 0, src.length)!], src);
  }
});

test("바이트마다의 원문 자리: 줄 끝·줄 잇기·8진·이스케이프", () => {
  const src = "(a\r\nb\\\r\nc\\7d\\061e\rf\\)g)";
  const [p] = strings(src);
  assert.deepEqual(spans(src, p!), ["a", "\r\n", "b", "c", "\\7", "d", "\\061", "e", "\r", "f", "\\)", "g"]);
  assert.equal(src.slice(p!.start, p!.end), src);
  // 자리는 겹치지 않고 차례로 늘어난다
  for (let k = 1; k < p!.data.length; k++) assert.ok(p!.at[2 * k]! >= p!.at[2 * k - 1]!);
});

type Edit = readonly [from: number, to: number, values: readonly number[]];

/** 편집들을 차례로 적용한 데이터(splicePiece 와 따로 센 정답: 자리 차례로 안정 정렬해 뒤에서부터 Array.splice) */
function applied(data: Uint8Array, edits: readonly Edit[]): number[] {
  const out = [...data];
  const sorted = [...edits].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  for (const [from, to, values] of sorted.reverse()) out.splice(from, to - from, ...values);
  return out;
}

/** 원문 src 의 pick 번째 문자열 조각에 편집들을 한 번에 적용한 결과 */
function spliceMany(src: string, edits: readonly Edit[], pick = 0) {
  const piece = (parseShow(b(src), 0, src.length) ?? []).filter((p): p is ShowString => p.kind === "string")[pick]!;
  const patch = splicePiece(piece, edits.map(([from, to, values]): PieceEdit => ({ from, to, values: Uint8Array.from(values) })));
  const out = String.fromCharCode(...applyPatches(b(src), [patch]));
  const again = (parseShow(b(out), 0, out.length) ?? []).filter((p): p is ShowString => p.kind === "string")[pick];
  const want = applied(piece.data, edits);
  return { piece, patch, out, again, want, covered: src.slice(patch.start, patch.end), written: String.fromCharCode(...patch.bytes) };
}

/** 편집 하나 */
const splice = (src: string, from: number, to: number, values: readonly number[], pick = 0) => spliceMany(src, [[from, to, values]], pick);

test("splicePiece: 표기를 지킨다(리터럴 이스케이프, 16진 대소문자)", () => {
  const lit = splice("(abc)", 1, 2, [0x28, 0x5c, 0x29, 0x0d, 0x0a, 0x41, 0xe9]);
  assert.equal(lit.covered, "b");
  assert.equal(lit.written, "\\(\\\\\\)\\r\\nAé");
  assert.deepEqual([...lit.again!.data], lit.want);
  assert.equal(splice("<4A>", 0, 1, [0xab, 0x01]).written, "AB01");
  assert.equal(splice("<4a>", 0, 1, [0xab]).written, "ab");
  assert.equal(splice("<41>", 0, 1, [0xab]).written, "AB");
  assert.equal(splice("<4a4B>", 0, 1, [0xab]).written, "AB");
  assert.equal(String.fromCharCode(...hexString(Uint8Array.of(0, 255))), "<00FF>");
  assert.equal(String.fromCharCode(...hexString(new Uint8Array(0))), "<>");
});

test("splicePiece: 위험한 이웃이 없으면 패치는 [from, to) 의 원문 자리만(끼워 넣기는 그 자리)", () => {
  assert.deepEqual([splice("(a\\101c)", 1, 2, []).covered, splice("(a\\101c)", 1, 2, []).patch.start], ["\\101", 2]);
  const ins = splice("(ab)", 1, 1, [0x58]);
  assert.deepEqual([ins.patch.start, ins.patch.end, ins.out], [2, 2, "(aXb)"]);
  const tail = splice("(ab)", 2, 2, [0x58]);
  assert.deepEqual([tail.patch.start, tail.out], [3, "(abX)"]);
  assert.equal(splice("(\\6A7)", 2, 3, []).covered, "7"); // 8진 뒤가 아닌 자리를 지우면 넓히지 않는다
  assert.equal(splice("(\\6A7)", 1, 2, [0x42]).covered, "A"); // 바꾸기는 결과가 비지 않으니 넓히지 않는다
  assert.equal(splice("<41 4 2 c>", 1, 1, [0xff]).out, "<41 ff4 2 c>");
});

test("splicePiece: 검토 I1 의 네 경우 — 이웃의 풀린 값이 바뀌지 않는다", () => {
  // a. 짧은 8진 뒤 글자를 지우면 뒤의 날 숫자가 8진에 붙는다 → 뒤 숫자까지 다시 적는다
  const a = splice("(\\6A7)", 1, 2, []);
  assert.deepEqual([...a.again!.data], [6, 0x37]);
  assert.deepEqual([a.covered, a.written], ["A7", "\\067"]);
  // b. 홀로 선 날 CR·X·날 LF 에서 X 를 지우면 CRLF 로 묶인다 → LF 까지 다시 적는다(줄 이음 \CR 도 같다)
  for (const src of ["(a\rX\nb)", "(a\\\rX\nb)"]) {
    const r = splice(src, src.startsWith("(a\\") ? 1 : 2, src.startsWith("(a\\") ? 2 : 3, []);
    assert.deepEqual([...r.again!.data], r.want, JSON.stringify(src));
    assert.deepEqual([r.covered, r.written], ["X\n", "\\n"], JSON.stringify(src));
  }
  // c. 홀수 자리로 끝난 16진 끝에 넣으면 짝이 바뀐다 → 끝 바이트까지 다시 적는다
  const c = splice("<41c>", 2, 2, [0xab]);
  assert.deepEqual([...c.again!.data], [0x41, 0xc0, 0xab]);
  assert.deepEqual([c.covered, c.written], ["c", "c0ab"]);
  // d. 이스케이프 없는 짝 괄호 한쪽을 지우거나 바꾸면 짝까지(사이는 같은 값으로) 다시 적는다
  const d = splice("(p(q)r)", 1, 2, []);
  assert.deepEqual([d.covered, d.written, d.out], ["(q)", "q\\)", "(pq\\)r)"]);
  assert.deepEqual([...d.again!.data], d.want);
  const d2 = splice("(x(a(b)c)y)", 7, 8, [0x5a]); // 바깥 짝의 닫는 괄호를 Z 로 — 사이(안쪽 짝 포함)는 같은 값의 이스케이프 표기
  assert.deepEqual([d2.covered, d2.written], ["(a(b)c)", "\\(a\\(b\\)cZ"]);
  assert.deepEqual([...d2.again!.data], d2.want);
});

test("splicePiece: 빈 문자열이 되는 지우기, 빈 문자열에 넣기, 맨 앞·맨 끝, 배열 안의 조각", () => {
  for (const [src, from, to, values, out] of [
    ["(abc)", 0, 3, [], "()"], ["()", 0, 0, [0x28], "(\\()"], ["<>", 0, 0, [1, 2], "<0102>"], ["<4>", 0, 1, [], "<>"],
    ["(abc)", 0, 0, [0x5c], "(\\\\abc)"], ["(abc)", 3, 3, [0x29], "(abc\\))"], ["(abc)", 0, 1, [], "(bc)"], ["(abc)", 2, 3, [], "(ab)"],
    ["<41 42>", 0, 2, [], "<>"], ["<4142>", 2, 2, [0x0a], "<41420A>"],
  ] as const) {
    const r = splice(src, from, to, values);
    assert.equal(r.out, out, src);
    assert.deepEqual([...r.again!.data], r.want, src);
  }
  const arr = splice("[(AB) -3 <4344>]", 1, 2, [0x58], 1);
  assert.equal(arr.out, "[(AB) -3 <4358>]");
});

test("splicePiece: 편집이 없거나, 구간이 틀리거나, 겹치거나, parseShow 가 만든 조각이 아니면 RangeError", () => {
  const [p] = strings("(abc)");
  const e = (from: number, to: number): PieceEdit => ({ from, to, values: new Uint8Array(0) });
  for (const [from, to] of [[-1, 0], [2, 1], [0, 4], [0.5, 1]] as const) assert.throws(() => splicePiece(p!, [e(from, to)]), RangeError);
  assert.throws(() => splicePiece(p!, []), RangeError);
  assert.throws(() => splicePiece(p!, [e(0, 2), e(1, 3)]), RangeError); // 겹침
  assert.throws(() => splicePiece(p!, [e(1, 3), e(2, 2)]), RangeError); // 안에 끼워 넣기도 겹침
  assert.throws(() => splicePiece({ ...p! }, [e(0, 1)]), RangeError);
});

test("splicePiece: 한 조각의 편집 여럿은 한 번에 — 따로 부르면 틀리던 재검토 I2 의 두 경우", () => {
  // 따로 부른 두 패치는 맞닿아 applyPatches 가 받지만 데이터가 틀린다(이 함수를 편집마다 부르지 말라는 근거)
  const src1 = "(\\6XY7)";
  const [p1] = strings(src1);
  const one = (from: number, to: number, values: number[]) => splicePiece(p1!, [{ from, to, values: Uint8Array.from(values) }]);
  const apart = String.fromCharCode(...applyPatches(b(src1), [one(1, 2, []), one(2, 3, [])]));
  assert.notDeepEqual([...strings(apart)[0]!.data], [6, 0x37]);
  // 한 번에 넘기면 맞다
  const r1 = spliceMany(src1, [[1, 2, []], [2, 3, []]]);
  assert.deepEqual([...r1.again!.data], [6, 0x37]);
  assert.deepEqual(r1.want, [6, 0x37]);
  const r2 = spliceMany("(\\1ab)", [[2, 2, [0x30]], [1, 2, []]]); // 받은 차례는 상관없다
  assert.deepEqual([...r2.again!.data], [1, 0x30, 0x62]);
});

test("splicePiece: 편집 여럿 — 한 구간으로 덮고, 같은 자리의 끼워 넣기는 받은 차례대로", () => {
  const r = spliceMany("(abcdef)", [[4, 5, [0x58]], [1, 2, []]]);
  assert.deepEqual([r.out, r.covered], ["(acdXf)", "bcde"]);
  const order = spliceMany("(ab)", [[1, 1, [0x31]], [1, 1, [0x32]], [1, 2, [0x33]], [0, 0, [0x30]]]);
  assert.equal(order.out, "(0a123)");
  assert.deepEqual([...order.again!.data], order.want);
  const hex = spliceMany("<41c>", [[0, 0, [0xff]], [2, 2, [0xab]]]);
  assert.deepEqual([...hex.again!.data], [0xff, 0x41, 0xc0, 0xab]);
  const parens = spliceMany("(p(q)r(s)t)", [[1, 2, []], [6, 7, [0x58]]]);
  assert.deepEqual([...parens.again!.data], parens.want);
});

test("splicePiece: 지우기 뒤 원문이 줄 이음으로 떨어져 있으면 넓히지 않는다(패치는 지운 바이트 자리만)", () => {
  const octal = splice("(\\6X\\\n7)", 1, 2, []);
  assert.deepEqual([octal.covered, octal.written, octal.out], ["X", "", "(\\6\\\n7)"]);
  assert.deepEqual([...octal.again!.data], [6, 0x37]);
  const cr = splice("(a\rX\\\n\nb)", 2, 3, []);
  assert.deepEqual([cr.covered, cr.written], ["X", ""]);
  assert.deepEqual([...cr.again!.data], cr.want);
});

/** 씨앗을 고정한 난수(mulberry32) */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 임의 리터럴 문자열의 안쪽: 날 글자·이스케이프·8진 1~3자리·줄 이음·날 CR/LF/CRLF·중첩 괄호 */
function literalBody(rnd: () => number, depth: number): string {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  let out = "";
  for (let n = Math.floor(rnd() * 9); n > 0; n--) {
    const kind = Math.floor(rnd() * 8);
    if (kind === 0) out += pick(["a", "Z", "0", "7", "8", " ", "\t", "é", "\u0000"]);
    else if (kind === 1) out += "\\" + pick(["n", "r", "t", "b", "f", "(", ")", "\\", "q"]);
    else if (kind === 2) out += "\\" + Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => String(Math.floor(rnd() * 8))).join("");
    else if (kind === 3) out += "\\" + pick(["\r", "\n", "\r\n"]);
    else if (kind === 4) out += pick(["\r", "\n", "\r\n"]);
    else if (kind === 5 && depth < 2) out += "(" + literalBody(rnd, depth + 1) + ")";
    else out += pick(["1", "6", "\n", "x", "\rx\n", "\\\rx\n", "\\6x7"]); // 지우면 이웃이 붙는 꼴을 일부러 섞는다
  }
  return out;
}

/** 임의 16진 문자열: 공백·홀수 자리·대소문자 */
function hexSource(rnd: () => number): string {
  const digits = rnd() < 0.5 ? "0123456789abcdef" : "0123456789ABCDEFabcdef";
  let out = "<";
  for (let n = Math.floor(rnd() * 9); n > 0; n--) out += (rnd() < 0.2 ? " " : "") + digits[Math.floor(rnd() * digits.length)];
  return out + ">";
}

/** 왕복 성질: 다시 풀면 정답과 같고, 패치는 조각 안이며, 패치 밖에 있던 바이트는 같은 표기로 남는다(앞은 같은 자리, 뒤는 길이 차만큼 옮긴 자리) */
function checkRoundTrip(src: string, edits: readonly Edit[], label: string): ReturnType<typeof spliceMany> {
  const r = spliceMany(src, edits);
  const { piece, patch, again, out } = r;
  assert.ok(again !== undefined, label);
  assert.deepEqual([...again.data], r.want, label);
  assert.ok(patch.start >= piece.start + 1 && patch.end <= piece.end - 1 && patch.start <= patch.end, label);
  const shift = patch.bytes.length - (patch.end - patch.start);
  const grow = r.want.length - piece.data.length;
  const before = spans(src, piece);
  const after = spans(out, again);
  for (let j = 0; j < piece.data.length; j++) {
    const [x, y] = [piece.at[2 * j]!, piece.at[2 * j + 1]!];
    if (y <= patch.start) assert.equal(after[j], before[j], `${label} j=${j}`);
    else if (x >= patch.end) {
      assert.equal(after[j + grow], before[j], `${label} j=${j}`);
      assert.equal(again.at[2 * (j + grow)], x + shift, `${label} j=${j}`);
    }
  }
  return r;
}

const SPECIAL = [0x28, 0x29, 0x5c, 0x0d, 0x0a, 0x30, 0x37, 0x38, 0x41, 0x20, 0x00];
const randomValues = (rnd: () => number): number[] =>
  Array.from({ length: Math.floor(rnd() * 4) }, () => (rnd() < 0.7 ? SPECIAL[Math.floor(rnd() * SPECIAL.length)]! : Math.floor(rnd() * 256)));
const randomSource = (rnd: () => number): string => (rnd() < 0.7 ? "(" + literalBody(rnd, 0) + ")" : hexSource(rnd));

test("splicePiece: 무작위 왕복(편집 하나) — 다시 풀면 정확히 splice 결과, 패치 밖 표기 그대로, 위험 없으면 가장 좁게", () => {
  const rnd = random(20261221);
  let cases = 0;
  for (let s = 0; s < 3000; s++) {
    const src = randomSource(rnd);
    const n = strings(src)[0]!.data.length;
    for (let r = 0; r < 4; r++, cases++) {
      const from = Math.floor(rnd() * (n + 1));
      const to = from + Math.floor(rnd() * (n - from + 1));
      const values = randomValues(rnd);
      const label = `${JSON.stringify(src)} [${from},${to}) ${JSON.stringify(values)}`;
      const { piece, patch } = checkRoundTrip(src, [[from, to, values]], label);
      // 넣을 값이 있고 위험한 이웃(이스케이프 없는 괄호, 홀수 16진 끝)이 없으면 패치는 [from, to) 의 원문 자리만
      const before = spans(src, piece);
      const rawParen = before.slice(from, to).some((t) => t === "(" || t === ")");
      const oddEnd = piece.hex && n > 0 && before[n - 1]!.trim().length === 1 && from === n;
      if (values.length > 0 && !rawParen && !oddEnd) {
        const start = from < n ? piece.at[2 * from]! : piece.end - 1;
        assert.deepEqual([patch.start, patch.end], [start, from < to ? piece.at[2 * to - 1]! : start], label);
      }
    }
  }
  assert.ok(cases >= 12000);
});

test("splicePiece: 무작위 왕복(편집 2~4개, 맞닿음·같은 자리 끼워 넣기 포함, 차례 섞음)", () => {
  const rnd = random(1221);
  let cases = 0;
  for (let s = 0; s < 3000; s++) {
    const src = randomSource(rnd);
    const n = strings(src)[0]!.data.length;
    for (let r = 0; r < 2; r++, cases++) {
      const count = 2 + Math.floor(rnd() * 3);
      // 자리 2·count 개를 골라 정렬해 짝지으면 겹치지 않는다(같은 자리가 나오면 맞닿음·끼워 넣기)
      const cuts = Array.from({ length: 2 * count }, () => Math.floor(rnd() * (n + 1))).sort((x, y) => x - y);
      const edits: Edit[] = Array.from({ length: count }, (_, k) => [cuts[2 * k]!, cuts[2 * k + 1]!, randomValues(rnd)]);
      for (let k = edits.length - 1; k > 0; k--) {
        const j = Math.floor(rnd() * (k + 1));
        [edits[k], edits[j]] = [edits[j]!, edits[k]!];
      }
      checkRoundTrip(src, edits, `${JSON.stringify(src)} ${JSON.stringify(edits)}`);
    }
  }
  assert.ok(cases >= 6000);
});

test("splicePiece: 같은 자리에서는 끼워 넣기가 그 자리에서 시작하는 바꾸기·지우기보다 앞에 온다(받은 차례와 무관)", () => {
  for (const edits of [[[1, 2, [0x5a]], [1, 1, [0x49]]], [[1, 1, [0x49]], [1, 2, [0x5a]]]] as const) {
    assert.equal(spliceMany("(abc)", edits).out, "(aIZc)");
  }
  assert.equal(spliceMany("(abc)", [[1, 3, []], [1, 1, [0x49]]]).out, "(aI)");
});

test("splicePiece: 30만 바이트 조각의 맨 앞·맨 끝 두 편집(스택 넘침 없이)", () => {
  const n = 300_000;
  for (const hex of [false, true]) {
    const body = hex ? "41".repeat(n) : "a".repeat(n);
    const src = new Uint8Array(body.length + 2);
    src[0] = hex ? 0x3c : 0x28;
    src.set(b(body), 1);
    src[src.length - 1] = hex ? 0x3e : 0x29;
    const [piece] = parseShow(src, 0, src.length) as ShowString[];
    assert.equal(piece!.data.length, n);
    const patch = splicePiece(piece!, [{ from: n - 1, to: n, values: Uint8Array.of(0x59) }, { from: 0, to: 1, values: Uint8Array.of(0x58) }]);
    const out = applyPatches(src, [patch]);
    const [again] = parseShow(out, 0, out.length) as ShowString[];
    const fill = hex ? 0x41 : 0x61;
    assert.equal(again!.data.length, n);
    assert.deepEqual([again!.data[0], again!.data[1], again!.data[n - 2], again!.data[n - 1]], [0x58, fill, fill, 0x59]);
    assert.ok(again!.data.subarray(1, n - 1).every((v) => v === fill));
  }
});
