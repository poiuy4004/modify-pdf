// 서식 줄의 범위와 줄 안 명령(4단계 B 과제 3 — 계획 D9, 검사 F1·F6): 받는 명령 표를 그대로 시험으로 옮긴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { pageCommands, qShape, scanSpan, sizeBlockers, sizeMoves, spanQShape, type FormatNeed } from "./line-format-span.ts";
import type { PageModel } from "./line-apply.ts";

const W = widthsOf({ A: 600, B: 600, C: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const COLOR: FormatNeed = { color: true, bold: false, size: false };
const BOLD: FormatNeed = { color: false, bold: true, size: false };
const SIZE: FormatNeed = { color: false, bold: false, size: true };

/** 한 줄 "ABC" 인 쪽 모형(줄이 하나인지 먼저 확인한다) */
async function oneLine(content: string): Promise<PageModel> {
  const m = await modelOf(await lineDoc([content], fonts));
  assert.equal(m.lines.length, 1, `한 줄이어야 한다: ${content}`);
  assert.equal(m.lines[0]!.text, "ABC");
  return m;
}
const scan = (m: PageModel, need: FormatNeed) => scanSpan(m.content, m.read, m.lines[0]!.first, m.lines[0]!.last, need);

test("줄 안의 cm 은 크기만 format-ops — 색·굵게는 받는다(과제 12a: CTM 은 채움 색과 무관하고 w 는 글자 윤곽과 함께 변환된다)", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (AB) Tj ET 1 0 0 1 0 0 cm BT /F1 10 Tf 112 700 Td (C) Tj ET");
  assert.deepEqual(scan(m, SIZE), { ok: false, reason: "format-ops" });
  assert.equal(scan(m, COLOR).ok, true);
  assert.equal(scan(m, BOLD).ok, true);
});

test("줄 안의 BDC/EMC 는 받는다 — 범위는 첫 찍기 시작 ~ 끝 찍기 끝", async () => {
  const content = "BT /F1 10 Tf 100 700 Td /Span <</MCID 0>> BDC (AB) Tj EMC (C) Tj ET";
  const m = await oneLine(content);
  const r = scan(m, COLOR);
  assert.ok(r.ok);
  assert.equal(r.span.start, content.indexOf("(AB)"));
  assert.equal(r.span.end, content.indexOf("(C) Tj") + "(C) Tj".length);
  assert.deepEqual(r.span.ops.map((o) => o.op), ["Tj", "EMC", "Tj"]);
  assert.deepEqual([r.span.first, r.span.last], [0, 2]);
  const emc = r.span.ops[1]!;
  assert.equal(content.slice(emc.start, emc.end), "EMC");
});

test("색: 줄 안 Td 는 받는다", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td (C) Tj ET");
  assert.equal(scan(m, COLOR).ok, true);
});

test("크기: 줄 안 Td 는 받는다(과제 5 확장), Td 와 함께 Tm 이 있으면 format-ops", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td (C) Tj ET");
  assert.equal(scan(m, SIZE).ok, true);
  const tm = await oneLine("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td 1 0 0 1 112 700 Tm (C) Tj ET");
  assert.deepEqual(scan(tm, SIZE), { ok: false, reason: "format-ops" });
});

test("다른 줄 글자가 사이에 끼면 format-ops", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (A) Tj (B) Tj (C) Tj ET");
  assert.equal(scan(m, COLOR).ok, true);
  // 가운데 찍기 명령이 줄 밖 글자를 가졌다고 꾸민 읽기(줄 범위는 이어진 글자라 실제 읽기에서는 폼 안 글자 같은 드문 꼴에서만 생긴다)
  const read = { ...m.read, shows: m.read.shows.map((s, i) => (i === 1 ? { ...s, first: 7, count: 1 } : s)) };
  assert.deepEqual(scanSpan(m.content, read, 0, 2, COLOR), { ok: false, reason: "format-ops" });
});

test("폼 안 글자나 찍기 명령이 없는 글자는 format-ops", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (AB) Tj (C) Tj ET");
  const glyphs = m.read.glyphs.map((g, i) => (i === 2 ? { ...g, show: -1, inForm: true } : g));
  assert.deepEqual(scanSpan(m.content, { ...m.read, glyphs }, 0, 2, COLOR), { ok: false, reason: "format-ops" });
});

/** D9 의 표: (AB) Tj 와 (C) Tj 사이에 둔 명령 → [색, 굵게, 크기] 를 받는가 */
const TABLE: readonly (readonly [string, boolean, boolean, boolean])[] = [
  // 글자 간격·행간·올림
  ["0 Tc", true, true, true],
  ["0 Tw", true, true, true],
  ["12 TL", true, true, true],
  ["0 Ts", true, true, true],
  // 자리 명령(크기는 거절)
  ["12 0 Td", true, true, true],
  ["12 0 TD", true, true, true],
  ["1 0 0 1 112 700 Tm", true, true, false],
  ["ET BT 1 0 0 1 112 700 Tm", true, true, false],
  ["100 Tz", true, true, false],
  // 채움 색(되적기)·폰트·표시 내용
  ["0 g", true, true, true],
  ["0 0 0 rg", true, true, true],
  ["0 0 0 1 k", true, true, true],
  ["/DeviceGray cs 0 sc", true, true, true],
  ["/DeviceGray cs 0 scn", true, true, true],
  ["/F1 10 Tf", true, true, true],
  ["/X BMC EMC", true, true, true],
  ["/X MP", true, true, true],
  ["/X <<>> DP", true, true, true],
  // 획 명령(굵게는 거절)
  ["0 G", true, false, true],
  ["0 0 0 RG", true, false, true],
  ["0 0 0 1 K", true, false, true],
  ["/DeviceGray CS 0 SC", true, false, true],
  ["/DeviceGray CS 0 SCN", true, false, true],
  ["2 w", true, false, true],
  ["0 J", true, false, true],
  ["1 j", true, false, true],
  ["10 M", true, false, true],
  ["[] 0 d", true, false, true],
  // 그 밖
  // q/Q(균형·형제 블록)·cm 은 색·굵게가 받는다(과제 12a — 조정자 판정 (가)), 크기는 막는다
  ["q Q", true, true, false],
  ["1 0 0 1 0 0 cm", true, true, false],
  ["/G0 gs", false, false, false],
  ["0 Tr", false, false, false],
  ["0 0 m 1 1 l S", false, false, false],
  ["0 0 1 1 re n", false, false, false],
  ["/Im0 Do", false, false, false],
  ["/Sh0 sh", false, false, false],
  ["/Perceptual ri", false, false, false],
  ["1 i", false, false, false],
  ["BX EX", false, false, false],
  ["W n", false, false, false],
];

for (const [ops, color, bold, size] of TABLE) {
  test(`D9 표: 줄 안 "${ops}" → 색 ${color}, 굵게 ${bold}, 크기 ${size}`, async () => {
    const m = await oneLine(`BT /F1 10 Tf 100 700 Td (AB) Tj ${ops} (C) Tj ET`);
    const got = [COLOR, BOLD, SIZE].map((need) => scan(m, need).ok);
    assert.deepEqual(got, [color, bold, size]);
  });
}

test("붙어 적힌 연산자도 PDF.js 처럼 갈라 본다(`(AB)Tj q(C)Tj` 의 q)", async () => {
  const m = await oneLine("BT /F1 10 Tf 100 700 Td (AB)Tj 0 g(C)Tj ET");
  assert.equal(scan(m, COLOR).ok, true);
  const q = await oneLine("BT /F1 10 Tf 100 700 Td (AB)Tjq Q(C)Tj ET");
  assert.deepEqual(scan(q, SIZE), { ok: false, reason: "format-ops" }); // 크기는 q/Q 를 받지 않는다(과제 12a)
  const r = scan(q, COLOR);
  assert.ok(r.ok);
  assert.deepEqual(r.span.ops.map((o) => o.op), ["Tj", "q", "Q", "Tj"]);
});

// ── 크기(4단계 B 과제 5 — 검사 F6): 줄 안 Tm·T*·BT·ET·Tz 와 '·" 로 찍힌 글자는 크기를 막는다(Td·TD 는 받는다 — 과제 5 확장) ──

test("sizeBlockers: 범위 안 명령 가운데 크기를 막는 것(Tm·T*·BT·ET·Tz, '·\" 찍기), sizeMoves: Td·TD — 나온 차례, 겹치면 한 번", () => {
  const op = (name: string) => ({ op: name, start: 0, end: 0, at: [] });
  const ops = ["Tj", "Td", "Tf", "'", "TJ", "\"", "Td", "T*", "TD", "Tm", "BT", "ET", "Tz", "Tc", "rg", "BDC"].map(op);
  assert.deepEqual(sizeBlockers(ops), ["'", "\"", "T*", "Tm", "BT", "ET", "Tz"]);
  assert.deepEqual(sizeMoves(ops), ["Td", "TD"]);
  assert.deepEqual(sizeBlockers(["Tj", "TJ", "Tf", "Tc", "Tw", "TL", "Ts", "g", "EMC", "Td", "TD"].map(op)), []);
  assert.deepEqual(sizeMoves(["Tj", "Tm", "T*"].map(op)), []);
});

test("크기: ' 로 찍힌 줄은 format-ops(색·굵게는 받는다)", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td 12 TL (A) Tj (ABC) ' ET"], fonts));
  const line = m.lines.find((l) => l.text === "ABC")!;
  const at = (need: FormatNeed) => scanSpan(m.content, m.read, line.first, line.last, need).ok;
  assert.deepEqual([at(COLOR), at(BOLD), at(SIZE)], [true, true, false]);
});

test("크기: \" 로 찍힌 줄도 format-ops", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td 12 TL (A) Tj 0 0 (ABC) \" ET"], fonts));
  const line = m.lines.find((l) => l.text === "ABC")!;
  assert.deepEqual(scanSpan(m.content, m.read, line.first, line.last, SIZE), { ok: false, reason: "format-ops" });
  assert.equal(scanSpan(m.content, m.read, line.first, line.last, COLOR).ok, true);
});

test("trace: 거절 원인(받지 않은 연산자·크기 막음·찍기)을 적고, 받으면 적지 않는다(과제 5 확장 — 탐침이 원인별로 센다)", async () => {
  const cause = async (content: string, need: FormatNeed) => {
    const m = await oneLine(content);
    const trace: { cause?: string } = {};
    scanSpan(m.content, m.read, m.lines[0]!.first, m.lines[0]!.last, need, -1, trace);
    return trace.cause;
  };
  assert.equal(await cause("BT /F1 10 Tf 100 700 Td (AB) Tj ET /G0 gs BT /F1 10 Tf 112 700 Td (C) Tj ET", COLOR), "gs");
  assert.equal(await cause("BT /F1 10 Tf 100 700 Td (AB) Tj ET 1 0 0 1 0 0 cm BT /F1 10 Tf 112 700 Td (C) Tj ET", SIZE), "cm");
  assert.equal(await cause("BT /F1 10 Tf 100 700 Td (AB) Tj 1 0 0 1 112 700 Tm (C) Tj ET", SIZE), "크기 막음");
  assert.equal(await cause("BT /F1 10 Tf 100 700 Td (AB) Tj 12 0 Td (C) Tj ET", SIZE), undefined);
});

test("pageCommands: 쪽 내용을 한 번 훑은 명령 목록을 줄마다 나눠 써도 scanSpan 결과가 같다(과제 6 — 과제 3 검토 Minor 3)", async () => {
  const pages = [
    "BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td 1 0 0 rg (C) Tj 0 -20 Td [(A) -30000 (BC)] TJ ET q 1 0 0 1 0 0 cm BT /F1 10 Tf 100 600 Td (CA)Tj ET Q",
    "BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td (C) Tj 2 Tz 0 -20 Td /P BMC (BA) Tj EMC ET",
  ];
  for (const content of pages) {
    const m = await modelOf(await lineDoc([content], fonts));
    const cmds = pageCommands(m.content);
    assert.equal(cmds.broken, false);
    const n = m.read.glyphs.length;
    for (let first = 0; first < n; first++) {
      for (let last = first; last < n; last++) {
        for (const need of [COLOR, BOLD, SIZE]) {
          const a = scanSpan(m.content, m.read, first, last, need, 7), b = scanSpan(m.content, m.read, first, last, need, 7, undefined, cmds);
          assert.deepEqual(b, a, `${content} [${first}, ${last}] ${JSON.stringify(need)}`);
        }
      }
    }
  }
});

test("pageCommands: 문법 오류 뒤에는 명령이 없다(broken) — 범위가 오류 앞에서 끝나도 뒤 명령으로 끝을 확인하지 못하면 훑기와 같게 format-ops", async () => {
  const m = await modelOf(await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj 0 -20 Td (C) Tj ET"], fonts));
  // ET 자리에 배열 안 연산자(문법 오류)를 둔다: 줄 "C" 뒤에는 명령이 하나도 없다
  const text = Array.from(m.content, (c) => String.fromCharCode(c)).join("");
  const bad = Uint8Array.from(text.replace(/ET\s*$/, "[ (C) Tj ]"), (c) => c.charCodeAt(0));
  const cmds = pageCommands(bad);
  assert.equal(cmds.broken, true);
  assert.equal(cmds.list.at(-1)!.op, "Tj");
  // AB 는 뒤 명령(Td)으로 끝을 안다, C 는 끝을 확인하기 전에 오류
  for (const [first, last, expected] of [[0, 1, true], [2, 2, false]] as const) {
    const a = scanSpan(bad, m.read, first, last, COLOR, 0), b = scanSpan(bad, m.read, first, last, COLOR, 0, undefined, cmds);
    assert.deepEqual(b, a, `[${first}, ${last}]`);
    assert.equal(b.ok, expected);
  }
});

test("qShape: 범위 안 q/Q 의 꼴 — 없음·균형(시작 깊이로 돌아오고 그 아래로 내려가지 않음)·아래로 걸침·위로 걸침·둘 다(과제 12a)", () => {
  const shape = (s: string) => qShape(s.split(" ").filter((x) => x !== "").map((op) => ({ op })));
  assert.equal(shape("Tj rg Tj"), "none");
  assert.equal(shape("q Tj Q"), "balanced");
  assert.equal(shape("q q Q Q q Q"), "balanced");
  assert.equal(shape("Q"), "down");
  assert.equal(shape("Q q Q"), "down"); // 범위 앞의 q 를 닫고, 범위 안 q 는 범위 안에서 닫힌다
  assert.equal(shape("q"), "up");
  assert.equal(shape("q Q q"), "up");
  assert.equal(shape("Q q"), "both");
  assert.equal(shape("q Q Q q q Q"), "both");
});

test("spanQShape: 줄 범위(첫 찍기 시작 ~ 끝 찍기 끝)의 명령으로 q/Q 꼴을 낸다 — 범위 밖 q/Q 는 세지 않는다(과제 12a)", async () => {
  const at = async (content: string) => {
    const m = await oneLine(content);
    return spanQShape(m.content, m.read, m.lines[0]!.first, m.lines[0]!.last, pageCommands(m.content));
  };
  assert.equal(await at("q BT /F1 10 Tf 100 700 Td (ABC) Tj ET Q"), "none");
  assert.equal(await at("BT /F1 10 Tf 100 700 Td (A) Tj ET q BT /F1 10 Tf 106 700 Td (B) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET"), "balanced");
  assert.equal(await at("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET"), "down");
  assert.equal(await at("BT /F1 10 Tf 100 700 Td (AB) Tj ET q BT /F1 10 Tf 112 700 Td (C) Tj ET Q"), "up");
  assert.equal(await at("q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q q BT /F1 10 Tf 112 700 Td (C) Tj ET Q"), "both");
});

// ── 과제 12a(조정자 판정 (가)): 줄 범위 안 q/Q — 색·굵게는 균형·형제 블록을 받고, 크기와 다른 걸침 꼴은 거절 ──

const SIBLING = "q BT /F1 10 Tf 100 700 Td (A) Tj ET Q q 1 0 0 1 6 0 cm BT /F1 10 Tf 100 700 Td (B) Tj ET Q q BT /F1 10 Tf 112 700 Td (C) Tj ET Q";
const BALANCED = "BT /F1 10 Tf 100 700 Td (A) Tj ET q 0 0 1 rg BT /F1 10 Tf 106 700 Td (B) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET";

test("q/Q: 형제 블록·균형은 색·굵게가 받고 범위 명령에 q/Q 가 든다, 크기는 format-ops(원인 q/Q 연산자)", async () => {
  for (const content of [SIBLING, BALANCED]) {
    const m = await oneLine(content);
    for (const need of [COLOR, BOLD]) {
      const r = scan(m, need);
      assert.ok(r.ok, content);
      assert.ok(r.span.ops.some((o) => o.op === "q") && r.span.ops.some((o) => o.op === "Q"));
    }
    const trace: { cause?: string } = {};
    assert.deepEqual(scanSpan(m.content, m.read, 0, 2, SIZE, -1, trace), { ok: false, reason: "format-ops" });
    assert.ok(trace.cause === "q" || trace.cause === "Q", trace.cause);
  }
});

test("q/Q: 다른 걸침 꼴은 색도 format-ops — 원인은 q/Q 걸침(꼴)", async () => {
  const cases: [string, string][] = [
    ["q BT /F1 10 Tf 100 700 Td (AB) Tj ET Q BT /F1 10 Tf 112 700 Td (C) Tj ET", "down"],
    ["BT /F1 10 Tf 100 700 Td (AB) Tj ET q BT /F1 10 Tf 112 700 Td (C) Tj ET Q", "up"],
    ["q q BT /F1 10 Tf 100 700 Td (A) Tj ET Q Q q q BT /F1 10 Tf 106 700 Td (BC) Tj ET Q Q", "both"], // min −2
  ];
  for (const [content, shape] of cases) {
    const m = await oneLine(content);
    const trace: { cause?: string } = {};
    assert.deepEqual(scanSpan(m.content, m.read, 0, 2, COLOR, -1, trace), { ok: false, reason: "format-ops" }, content);
    assert.equal(trace.cause, `q/Q 걸침(${shape})`);
  }
});
