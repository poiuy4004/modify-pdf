import { test } from "node:test";
import assert from "node:assert/strict";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import type { ContentOp } from "./content-tokens.ts";

const enc = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
const ops = (s: string | Uint8Array): ContentOp[] => [...iterateContentOps(typeof s === "string" ? enc(s) : s)];
const names = (s: string | Uint8Array): string[] => ops(s).map((o) => o.op);

test("iterateContentOps: 문자열·16진 문자열·배열 안의 글자에 속지 않는다", () => {
  assert.deepEqual(names("BT /F1 12 Tf (a\\)b) Tj [(x) -20 <0041>] TJ ET"), ["BT", "Tf", "Tj", "TJ", "ET"]);
  // 문자열 안의 연산자 이름·짝 맞는 괄호·역슬래시 이스케이프
  assert.deepEqual(names("(Tj ET) Tj (a(b)c) Tj (\\\\) Tj (\\() Tj Q"), ["Tj", "Tj", "Tj", "Tj", "Q"]);
  assert.deepEqual(names("<5468 4A> Tj <54> Tj"), ["Tj", "Tj"]);
  // 배열 안의 문자열 속 `]`
  assert.deepEqual(names("[(a]b) 5] TJ q"), ["TJ", "q"]);
});

test("iterateContentOps: 피연산자 해석(숫자·이름·그 밖)", () => {
  const [tf, td, tj] = ops("/F1 12 Tf -3.5 .25 +4. Td (x) Tj");
  assert.deepEqual(tf, { op: "Tf", operands: [{ kind: "name", value: "F1" }, { kind: "number", value: 12 }] });
  assert.deepEqual(td?.operands, [
    { kind: "number", value: -3.5 },
    { kind: "number", value: 0.25 },
    { kind: "number", value: 4 },
  ]);
  assert.deepEqual(tj?.operands, [{ kind: "other" }]);
  // 이름의 #xx 이스케이프
  assert.deepEqual(ops("/F#31 Do")[0]?.operands, [{ kind: "name", value: "F1" }]);
});

test("iterateContentOps: 16진 문자열 < > 과 사전 << >> 을 구분한다", () => {
  assert.deepEqual(names("<41> Tj /OC << /Type /OCG /N (a>>b) /K <0041> >> BDC EMC"), ["Tj", "BDC", "EMC"]);
  // 중첩 사전과 사전 안의 주석
  assert.deepEqual(names("<< /A << /B 1 >> % >> 닫는 척\n /C 2 >> BDC Q"), ["BDC", "Q"]);
});

test("iterateContentOps: 주석은 줄 끝까지 건너뛴다", () => {
  assert.deepEqual(names("q % Tj ET (\n Q"), ["q", "Q"]);
  assert.deepEqual(names("q %주석\r Q %끝 주석 EOF 없이"), ["q", "Q"]);
});

const bytesOf = (...parts: (string | number[])[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...enc(p)] : p)));

test("iterateContentOps: 인라인 그림은 EI 뒤가 내용 스트림처럼 보일 때 끝난다", () => {
  const head = "q BI /W 1 /H 1 /BPC 8 /CS /G ID ";
  // 그림 바이트 안에 EI 가 있어도(뒤가 글자로 이어지거나 공백 뒤가 알 수 없는 단어) 건너뛴다
  assert.deepEqual(names(head + "xEI EIx x EIx EI zzz qq EI Q"), ["q", "BI", "Q"]);
  // 데이터가 바이너리(공백 아닌 바이트와 연산자처럼 보이는 글자)
  const bin = bytesOf("BI /W 2 /H 1 ID ", [0xff, 0x00, 0x54, 0x6a, 0x20, 0x45, 0x54, 0x20, 0x45, 0x49, 0x41], " EI\nQ");
  assert.deepEqual(names(bin), ["BI", "Q"]);
  // 데이터가 비어 있음, 끝이 EI 로 끝남
  assert.deepEqual(names("BI /W 0 ID EI Q"), ["BI", "Q"]);
  assert.deepEqual(names("BI /W 1 ID a EI"), ["BI"]);
  // 헤더 사전 안의 배열·이름
  assert.deepEqual(names("BI /F [/A85 /Fl] /DP << /K -1 >> ID abc EI Q"), ["BI", "Q"]);
});

test("iterateContentOps: 인라인 그림 안의 우연한 ' EI ' 뒤 바이너리는 연산자로 읽지 않는다", () => {
  // 검토 사례 (a): 그림 안에 공백 EI 공백 + 0xff 0xfe 'Tj (A) Tj' 가 있다
  const image = bytesOf([0x01, 0x02, 0x20, 0x45, 0x49, 0x20, 0xff, 0xfe], " Tj (A) Tj ", [0x03]);
  const got = names(bytesOf("BI /W 9 /H 1 ID ", [...image], "\nEI Q"));
  assert.deepEqual(got, ["BI", "Q"]);
});

test("iterateContentOps: EI 앞에 공백이 없어도, 그림이 둘 이상이어도 가운데 글자를 놓치지 않는다", () => {
  // 검토 사례 (b)(c): 바이트 바로 뒤에 EI
  const one = bytesOf("q BI /W 3 /H 1 /BPC 8 /CS /G ID ", [0xff, 0x80, 0x10], "EI\nQ BT (hello) Tj ET q BI /W 3 /H 1 ID ", [0xff, 0x80, 0x10], "\nEI Q");
  assert.deepEqual(names(one), ["q", "BI", "Q", "BT", "Tj", "ET", "q", "BI", "Q"]);
  // 다음 그림의 바이트가 EI 뒤 15바이트 안에 들어오지 않을 만큼 떨어져 있어야 한다(PDF.js 도 같다)
  const gap = " Q\n0 0 m 10 10 l S\n";
  const three = bytesOf("BI /W 1 ID ", [0x80], `EI${gap}BI /W 1 ID `, [0x81], `EI${gap}BI /W 1 ID `, [0x82], "EI Q");
  assert.deepEqual(names(three), ["BI", "Q", "m", "l", "S", "BI", "Q", "m", "l", "S", "BI", "Q"]);
});

test("iterateContentOps: ASCII85 필터는 ~> 뒤의 EI 를 쓴다", () => {
  assert.deepEqual(names("BI /F /A85 /W 1 ID abc EI Q ~>\nEI Q"), ["BI", "Q"]);
  assert.deepEqual(names("BI /F /AHx /W 1 ID 0a EI Q 0b>\nEI Q"), ["BI", "Q"]);
});

test("iterateContentOps: 숫자 뒤에 붙은 연산자(5Tj, 0cm, 3Tr)를 나눠 읽는다", () => {
  const got = ops("BT 3Tr 5Tj 0 0 1 0 0 0cm 1.5.5Td ET");
  assert.deepEqual(got.map((o) => o.op), ["BT", "Tr", "Tj", "cm", "Td", "ET"]);
  assert.deepEqual(got[1]?.operands, [{ kind: "number", value: 3 }]);
  assert.deepEqual(got[4]?.operands, [{ kind: "number", value: 1.5 }, { kind: "number", value: 0.5 }]);
});

test("iterateContentOps: 닫히지 않은 구조는 예외(조용히 넘기지 않는다)", () => {
  for (const bad of [
    "BT (abc Tj ET",
    "BT <00 Tj ET",
    "BT [(a) 5 TJ ET",
    "/OC << /A 1 BDC",
    "BI /W 1 ID abc",
    "BI /W 1 /H 1",
    "[ (a) ET",
  ]) {
    assert.throws(() => ops(bad), ContentSyntaxError, bad);
  }
});

test("iterateContentOps: 짝 없는 닫는 문자는 건너뛴다", () => {
  assert.deepEqual(names("q ) ] > Q"), ["q", "Q"]);
});

test("iterateContentOps: 연산자 ' 와 \" 및 빈 입력", () => {
  assert.deepEqual(names("(a) ' 1 2 (b) \" T*"), ["'", '"', "T*"]);
  assert.deepEqual(ops(""), []);
  assert.deepEqual(ops("  \n % 주석만\n"), []);
});

test("iterateContentOps: ASCII 그림 안의 가짜 EI 뒤 연산자는 피연산자 수가 안 맞으면 거부한다", () => {
  // 가짜 ' EI Tj more printable text here' 뒤의 Tj 는 피연산자가 0개라 거부(PDF.js 규칙), 진짜 EI 에서 끝난다
  const got = names("BI /W 9 /H 1 ID abc EI Tj more printable text here\nEI Q BT (real) Tj ET");
  assert.deepEqual(got, ["BI", "Q", "BT", "Tj", "ET"]);
  // 피연산자가 맞으면(`(a) Tj`) 받아들인다
  assert.deepEqual(names("BI /W 1 ID x EI (a) Tj ET"), ["BI", "Tj", "ET"]);
  // 피연산자 0개로 맞는 연산자(q)
  assert.deepEqual(names("BI /W 1 ID x EI q Q ET"), ["BI", "q", "Q", "ET"]);
});

test("iterateContentOps: 숫자 접두가 이어진 긴 단어(1.1.1…, 1+1+…)도 단어 길이에 선형으로 읽는다", () => {
  // 전에는 숫자 접두를 뗄 때마다 남은 단어 전체를 다시 읽어 길이의 제곱으로 느려졌다(64KB 에 7초)
  for (const unit of [".1", "+1", "-0"]) {
    const bytes = enc(`1${unit.repeat(32 * 1024)} Tj`);
    const t0 = performance.now();
    const got = names(bytes);
    const ms = performance.now() - t0;
    assert.deepEqual(got, ["Tj"], unit);
    assert.ok(ms < 300, `${unit}: ${ms}ms`);
  }
  // 나눠 읽는 규칙(과제 8 수정 1부터 pdf.js Lexer.getNumber 와 같다): 둘째 . 에서 끊고, 숫자 뒤 + 는 새 숫자, 가운데 - 는 버린다
  assert.deepEqual(ops("1.1.1 Tj")[0]?.operands, [{ kind: "number", value: 1.1 }, { kind: "number", value: 0.1 }]);
  // 전에는 1·2·−3 셋이었다. pdf.js 는 "+2-3" 을 한 숫자 23 으로 읽는다
  assert.deepEqual(ops("+1+2-3 Tj")[0]?.operands, [{ kind: "number", value: 1 }, { kind: "number", value: 23 }]);
});

test("iterateContentOps: 숫자 읽기는 pdf.js 와 같다 — --5·-.5·5-·홀로 선 -, 읽기를 멈추는 +-1(과제 8 수정 1)", () => {
  const nums = (src: string) => ops(src)[0]?.operands.map((o) => (o.kind === "number" ? o.value : o.kind));
  assert.deepEqual(nums("--5 -.5 5- -50-30 Tz"), [-5, -0.5, 5, -5030]);
  assert.deepEqual(nums("- 1 Td"), [0, 1]); // 부호 뒤가 공백이면 0(전에는 모르는 연산자 "-")
  assert.throws(() => ops("+-1 Tz"), ContentSyntaxError); // pdf.js 는 FormatError — 쪽을 알 수 없음으로
});

test("iterateContentOps: 인라인 그림 하나에서 뒤를 읽어 보는 후보 수에 상한이 있다(검토 N10)", () => {
  // 후보 EI 가 수천 개이고 어느 것도 받아들여지지 않으면 끝을 정하지 못한 것으로 본다(마지막 후보로 넘어가지 않는다)
  const many = enc(`BI /W 1 ID ${" EI ".repeat(5000)}`);
  assert.throws(() => ops(many), ContentSyntaxError);
  // 상한 안이면 그대로 PDF.js 규칙(받아들여지는 후보가 없으면 마지막 후보)
  assert.deepEqual(names(`BI /W 1 ID ${" EI ".repeat(100)}`), ["BI"]);
});

test("iterateContentOps: 인라인 그림 끝 찾기 중에도 checkpoint 를 부른다", () => {
  let calls = 0;
  const bytes = enc(`BI /W 1 ID ${" EI ".repeat(1000)}\nEI Q`);
  const got = [...iterateContentOps(bytes, { checkpoint: () => calls++ })].map((o) => o.op);
  // 마지막 EI 앞 75바이트 안의 후보부터는 뒤에 Q 가 보여 받아들여진다(PDF.js 규칙) — 처음과 끝만 본다
  assert.equal(got[0], "BI");
  assert.equal(got.at(-1), "Q");
  assert.ok(calls > 0, "연산자 하나 안의 긴 작업에서도 시계를 볼 기회가 있어야 한다");
  // checkpoint 가 던지면 그대로 올라간다(마감)
  class Stop extends Error {}
  assert.throws(() => [...iterateContentOps(bytes, { checkpoint: () => { throw new Stop(); } })], Stop);
});

test("iterateContentOps: ASCII85 인라인 그림이 많아도 종료 표지를 그림마다 다시 찾지 않는다", () => {
  // 표지(~>)가 맨 끝에 하나만 있고 그 뒤가 길면, 전에는 그림마다 표지 뒤 전체를 다시 훑었다.
  // PDF.js 는 표지 뒤의 첫 EI 를 쓰고 없으면 스트림 끝까지를 그림으로 삼킨다 — 같게 읽을 수 없으니 읽지 못함(5단계 B2 과제 3 고침 1)
  const bytes = enc(`${"BI /F /A85 /W 1 ID x EI Q ".repeat(2000)}~>${"z".repeat(1024 * 1024)}`);
  const t0 = performance.now();
  assert.throws(() => names(bytes), ContentSyntaxError);
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `${ms}ms`);
  // 표지가 그림마다 있으면 그림마다 끝난다(표지 찾기 기억이 다음 그림을 막지 않는다)
  const each = enc(`${"BI /F /A85 /W 1 ID x~> EI Q ".repeat(2000)}${"z".repeat(1024 * 1024)}`);
  const t1 = performance.now();
  assert.equal(names(each).filter((n) => n === "BI").length, 2000);
  assert.ok(performance.now() - t1 < 500);
});

test("DCT 인라인이 많고 EOI 가 없어도 선형 시간(넘치면 읽지 못함)", () => {
  // 그림마다 EOI 를 찾아 남은 스트림 끝까지 훑으면 제곱 시간이다(검토 C1 — 옛 3.4초)
  for (const s of [
    "BI /F /DCT /W 1 ID x EI Q ".repeat(2000) + "z".repeat(1024 * 1024),
    "BI /F /DCT ID x EI ".repeat(Math.floor((1024 * 1024) / 19)),
  ]) {
    const t0 = performance.now();
    assert.throws(() => names(enc(s)), ContentSyntaxError);
    assert.ok(performance.now() - t0 < 500, `${performance.now() - t0}ms`);
  }
  // EOI 가 있는 작은 DCT 인라인이 많은 정상 쪽은 걸리지 않는다
  const ok = bytesOf(...Array.from({ length: 20_000 }, () => ["BI /W 1 /H 1 /F /DCT ID ", [0xff, 0xd8, 0x01, 0xff, 0xd9], " EI Q "]).flat());
  assert.equal(names(ok).filter((n) => n === "BI").length, 20_000);
});

test("iterateContentOps: 스트림 하나 전체의 비싼 후보 수에도 상한이 있다", () => {
  // 그림마다 상한 아래(1000개)의 후보를 둔 그림을 많이 이어 붙인다
  const one = `BI /W 1 ID ${" EI ".repeat(1000)}\nEI Q `;
  assert.equal(names(one.repeat(3)).filter((n) => n === "BI").length, 3);
  assert.throws(() => ops(one.repeat(40)), ContentSyntaxError);
});

test("iterateContentOps: 작은 인라인 그림이 수만 개인 정상 쪽은 후보 상한에 걸리지 않는다", () => {
  const bytes = enc("q BI /W 1 /H 1 ID x EI Q ".repeat(40_000));
  assert.equal(names(bytes).filter((n) => n === "BI").length, 40_000);
});

test("spans: 연산자의 시작과 피연산자마다의 자리를 싣는다", () => {
  const src = "BT /F1 12 Tf 1 0 0 1 72.5 700 Tm [(A) -20 <42>] TJ ET";
  const bytes = Uint8Array.from(src, (c) => c.charCodeAt(0));
  const ops = [...iterateContentOps(bytes, { spans: true })];
  const cut = (a: readonly [number, number]) => src.slice(a[0], a[1]);
  const tf = ops.find((o) => o.op === "Tf")!;
  assert.deepEqual(tf.at!.map(cut), ["/F1", "12"]);
  assert.equal(src.slice(tf.start!, tf.end!), "/F1 12 Tf");
  const tm = ops.find((o) => o.op === "Tm")!;
  assert.deepEqual(tm.at!.map(cut), ["1", "0", "0", "1", "72.5", "700"]);
  const tj = ops.find((o) => o.op === "TJ")!;
  assert.deepEqual(tj.at!.map(cut), ["[(A) -20 <42>]"]);
  const bt = ops.find((o) => o.op === "BT")!;
  assert.equal(src.slice(bt.start!, bt.end!), "BT");
});

test("spans 가 아니면 자리 필드가 없다", () => {
  const [op] = [...iterateContentOps(Uint8Array.from("1 0 0 rg", (c) => c.charCodeAt(0)))];
  assert.deepEqual(Object.keys(op!).sort(), ["op", "operands"]);
});

test("spans: 주석·인라인 그림 안의 괄호는 명령으로 읽지 않고, 그 뒤 자리도 맞다", () => {
  const src = "% (fake) Tj\nq BI /W 1 /H 1 /BPC 8 /CS /G ID ()EI Q\n(A) Tj [(B\\)) 5] TJ";
  const got = [...iterateContentOps(enc(src), { spans: true })];
  assert.deepEqual(got.map((o) => o.op), ["q", "BI", "Q", "Tj", "TJ"]);
  const cut = (o: ContentOp) => o.at!.map((a) => src.slice(a[0], a[1]));
  assert.deepEqual(cut(got[3]!), ["(A)"]);
  assert.deepEqual(cut(got[4]!), ["[(B\\)) 5]"]);
  assert.equal(src.slice(got[4]!.start!, got[4]!.end!), "[(B\\)) 5] TJ");
  // BI 는 BI~EI 자리와 헤더·데이터 범위를 싣는다(5단계 B2 과제 3 — 피연산자 자리는 빈 목록)
  assert.deepEqual(Object.keys(got[1]!).sort(), ["at", "end", "inline", "op", "operands", "start"]);
  assert.equal(src.slice(got[1]!.start!, got[1]!.end!), "BI /W 1 /H 1 /BPC 8 /CS /G ID ()EI");
});

test("spans 일 때 BI 는 BI~EI 자리와 헤더·데이터 범위를 싣는다", () => {
  const src = "q BI /W 2 /H 1 /BPC 8 /CS /G ID \x01\x02 EI Q";
  const bytes = new TextEncoder().encode(src);
  const ops = [...iterateContentOps(bytes, { spans: true })];
  const bi = ops.find((o) => o.op === "BI")!;
  assert.equal(src.slice(bi.start!, bi.end!), "BI /W 2 /H 1 /BPC 8 /CS /G ID \x01\x02 EI");
  assert.equal(src.slice(bi.inline!.headerStart, bi.inline!.headerEnd).trim(), "/W 2 /H 1 /BPC 8 /CS /G");
  assert.equal(src.slice(bi.inline!.dataStart, bi.inline!.dataEnd), "\x01\x02 ");
  assert.deepEqual(bi.at, []);
  assert.equal(ops.at(-1)!.op, "Q");
});

test("spans 가 꺼지면 BI 는 지금처럼 자리 없이", () => {
  const ops = [...iterateContentOps(new TextEncoder().encode("BI /W 1 /H 1 /BPC 8 /CS /G ID \x00 EI"))];
  assert.deepEqual(ops[0], { op: "BI", operands: [] });
});

/** SOI · APP0(JFIF, 길이 16) · 연산자처럼 보이는 가짜 `EI ` · EOI 로 된 DCT 데이터 */
const DCT_WITH_FAKE_EI = bytesOf(
  [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], "JFIF", [0, 1, 1, 0, 0, 1, 0, 1, 0, 0], "EI Q q Q q Q q Q q Q ", [0xff, 0xd9],
);

test("DCT 인라인은 EOI 뒤의 EI 에서 끝난다(데이터 안의 가짜 EI 에 속지 않는다 — PDF.js 와 같게)", () => {
  for (const filter of ["/F /DCT", "/F [/DCT]", "/Filter /DCTDecode", "/Filter [/DCTDecode /AHx]"]) {
    const head = `BI /W 1 /H 1 /BPC 8 /CS /G ${filter} ID `;
    const bytes = bytesOf(head, [...DCT_WITH_FAKE_EI], "\nEI Q");
    const got = [...iterateContentOps(bytes, { spans: true })];
    assert.deepEqual(got.map((o) => o.op), ["BI", "Q"], filter);
    const bi = got[0]!;
    assert.equal(bi.end, head.length + DCT_WITH_FAKE_EI.length + 3, filter);
    assert.equal(bi.inline!.dataStart, head.length, filter);
    assert.equal(bi.inline!.dataEnd, head.length + DCT_WITH_FAKE_EI.length + 1, filter);
  }
  // 필터가 DCT 가 아니면 지금처럼 가짜 EI 에서 끝난다(대조)
  const plain = names(bytesOf("BI /W 1 /H 1 /BPC 8 /CS /G ID ", [...DCT_WITH_FAKE_EI], "\nEI Q"));
  assert.notDeepEqual(plain, ["BI", "Q"]);
});

test("DCT 인라인: EOI 가 없으면 기본 끝 찾기, EI 뒤가 공백이 아니면 읽지 못함", () => {
  // EOI 없음 → PDF.js 처럼 기본 규칙으로 처음부터 찾는다
  assert.deepEqual(names("BI /W 1 /F /DCT ID abc EI Q"), ["BI", "Q"]);
  // PDF.js 는 EI 뒤 한 바이트를 무엇이든 삼킨다 — 같게 읽을 수 없는 꼴은 읽지 못함으로
  assert.throws(() => names(bytesOf("BI /W 1 /F /DCT ID ", [0xff, 0xd8, 0xff, 0xd9], "EIQ")), ContentSyntaxError);
  // 표지 머리(FF C0)가 스트림 끝에 걸려 PDF.js 가 끝없이 도는 꼴
  assert.throws(() => names(bytesOf("BI /W 1 /F /DCT ID ", [0xff, 0xd8, 0xff, 0xc0])), ContentSyntaxError);
});

test("spans: 남기는 피연산자 수를 넘으면 자리 목록도 함께 줄어 나란하다", () => {
  const src = "1 2 3 4 5 6 7 8 9 10 Tm";
  const [op] = [...iterateContentOps(enc(src), { spans: true })];
  assert.equal(op!.operands.length, op!.at!.length);
  assert.deepEqual(op!.at!.map((a) => src.slice(a[0], a[1])), ["3", "4", "5", "6", "7", "8", "9", "10"]);
  assert.equal(src.slice(op!.start!, op!.end!), "3 4 5 6 7 8 9 10 Tm");
});

test("인라인 헤더에 간접 참조(R)가 있으면 읽지 못함 — PDF.js 는 참조를 풀어 필터를 고른다", () => {
  for (const bad of ["BI /F 5 0 R /W 1 ID x EI Q", "BI /W 1 0 R /H 1 ID x EI Q"]) assert.throws(() => names(bad), ContentSyntaxError, bad);
});

test("A85·AHx 는 종료 표지 뒤의 첫 EI 에서 끝난다(뒤를 검사하지 않음 — PDF.js inlineStreamSkipEI 와 같게)", () => {
  // 표지 뒤의 첫 `EI` 뒤가 모르는 낱말이어도 거기서 끝난다
  assert.deepEqual(names("BI /F /A85 /W 1 ID abc~>EI zzz qq EI Q"), ["BI", "zzz", "qq", "EI", "Q"]);
  assert.deepEqual(names("BI /F /AHx /W 1 ID 0a>EI zzz qq EI Q"), ["BI", "zzz", "qq", "EI", "Q"]);
  // EI 뒤가 공백이 아니면(PDF.js 는 한 바이트를 삼킨다) 읽지 못함, 표지 뒤에 EI 가 없어도 읽지 못함
  assert.throws(() => names(bytesOf("BI /F /A85 /W 1 ID abc~>EI", [0x80], "BT (S) Tj ET EI Q")), ContentSyntaxError);
  assert.throws(() => names("BI /F /AHx /W 1 ID 0a> zzz"), ContentSyntaxError);
  // 표지가 없으면 지금처럼 기본 규칙
  assert.deepEqual(names("BI /F /A85 /W 1 ID abc EI Q"), ["BI", "Q"]);
});

test("인라인 필터: /F 가 /Filter 보다 우선(차례와 무관 — PDF.js Dict.get(\"F\", \"Filter\"))", () => {
  // /F /Fl 이면 기본 규칙(표지 뒤 첫 EI 가 아님)
  assert.deepEqual(names("BI /Filter /A85 /F /Fl ID abc~>EI zzz qq EI Q"), ["BI", "Q"]);
  assert.deepEqual(names("BI /F /Fl /Filter /A85 ID abc~>EI zzz qq EI Q"), ["BI", "Q"]);
  assert.deepEqual(names("BI /Filter /Fl /F /A85 ID abc~>EI zzz qq EI Q"), ["BI", "zzz", "qq", "EI", "Q"]);
});

test("인라인 헤더는 열쇠·값을 번갈아 읽는다(값 자리의 /F 는 열쇠가 아니다)", () => {
  // /CS 의 값이 /F, 다음 /A85 는 열쇠 — 필터 없음이라 기본 규칙
  assert.deepEqual(names("BI /CS /F /A85 ID ab EI Q (~>) Tj EI Q"), ["BI", "Q", "Tj", "EI", "Q"]);
  assert.deepEqual(names("BI /CS /G /F /A85 ID ab EI Q (~>) Tj EI Q"), ["BI", "Q"]);
});

test("필터 배열의 첫 원소가 A85 면 표지 규칙", () => {
  assert.deepEqual(names("BI /F [/A85 /Fl] ID ab EI Q (~>) Tj EI Q"), ["BI", "Q"]);
  assert.deepEqual(names("BI /F [/Fl /A85] ID ab EI Q (~>) Tj EI Q"), ["BI", "Q", "Tj", "EI", "Q"]);
});
