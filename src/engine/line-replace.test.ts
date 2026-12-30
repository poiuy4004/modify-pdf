import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, MALFORMED_REQUEST_TEXT } from "./session.ts";
import type { EngineRequest, EngineResponse, LineEditInput, LineReplaceResult } from "./protocol.ts";
import type { LineJudgement } from "../core/line-info.ts";
import { MAX_FIND_MATCHES } from "../core/limits.ts";
import { lineDoc, modelOf, nodeCMaps, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";
import { contentOf } from "./test-support/line-session.ts";
import { createDocState } from "../core/doc-state.ts";
import { putLineEdit, type LineEdit } from "../core/line-edits.ts";
import { glyphsBox, UPRIGHT } from "./line-glyph-box.ts";
import { acceptLines, wantedEdits, type LineCompute } from "./line-replace.ts";
import { findPlaces, placeGlyphs } from "./line-replace-places.ts";
import { linePageInfo } from "./line-apply.ts";
import type { SourceLines } from "./line-shelf.ts";
import { PDFArray, PDFDict, PDFName, type PDFContext, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const simple = (c: PDFContext): Record<string, PDFRef> => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
type Info = { lines: { line: number; print: string; text: string; box: number[]; verdict: unknown; block: string | null }[]; block: string | null };

async function opened(pages: readonly string[] = [PAGE], fonts = simple, mutate?: (doc: PDFDocument) => void) {
  const doc = await lineDoc(pages, fonts);
  mutate?.(doc);
  const s = createSession({ now: () => new Date(0), loadCMap: nodeCMaps });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: (await doc.save({ useObjectStreams: false })).slice().buffer })).ok, true);
  const info = async (edits: readonly LineEditInput[] = []): Promise<Info> => ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits }));
  const replace = async (body: Record<string, unknown>): Promise<LineReplaceResult> =>
    ok<LineReplaceResult>(await ask({ type: "line-replace", sourceId: "a", index: 0, rotation: 0, edits: [], judge: true, ...body }));
  return { ask, info, replace, doc };
}
const ok = <T,>(r: EngineResponse): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as unknown as { result: T }).result; };
const SAME = { tags: [], erased: 0, overflow: false };
const near = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);

test("곳만 찾기(judge false): 줄마다 곳·상자, 판정 없음, changes null", async () => {
  const { replace, info, doc } = await opened();
  const r = await replace({ query: "a", replacement: "C", judge: false });
  assert.deepEqual(r.places.map((p) => [p.line, p.start, p.end, "outcome" in p]), [[0, 0, 1, false], [0, 2, 3, false], [1, 0, 1, false]]);
  assert.equal(r.changes, null);
  assert.equal(r.block, null);
  assert.equal(r.truncated, false);
  // 상자는 그 글자의 상자(A 의 D9 규칙): 줄 0 의 둘째 A 는 글자 2
  const model = await modelOf(doc);
  assert.ok(near(r.places[1]!.box, glyphsBox([model.read.glyphs[2]!], UPRIGHT[0])), JSON.stringify(r.places[1]));
  assert.ok(near(r.places[0]!.box, glyphsBox([model.read.glyphs[0]!], UPRIGHT[0])));
  // 줄 상자보다 좁다(같은 기준선·높이, 글자 하나 폭)
  const line0 = (await info()).lines[0]!.box;
  assert.equal(r.places[0]!.box[1], line0[1]);
  assert.ok(r.places[0]!.box[2] < line0[2]!);
});

test("한 줄 두 곳은 함께 바뀌고 같은 판정, changes 는 바꾸기가 건드린 줄마다 새 편집(판정 포함)", async () => {
  const { replace, info } = await opened();
  const before = await info();
  const r = await replace({ query: "A", replacement: "C" });
  assert.deepEqual(r.places.map((p) => [p.line, p.start, p.outcome]), [[0, 0, { ok: true, verdict: SAME }], [0, 2, { ok: true, verdict: SAME }], [1, 0, { ok: true, verdict: SAME }]]);
  assert.deepEqual(r.changes, [
    { line: 0, edit: { line: 0, print: before.lines[0]!.print, text: "CBC", verdict: SAME } },
    { line: 1, edit: { line: 1, print: before.lines[1]!.print, text: "CB", verdict: SAME } },
  ]);
  // 넓은 글자로 바꾸면 자리 달라짐
  const wide = await replace({ query: "B", replacement: "W" });
  assert.deepEqual(wide.places.map((p) => [p.line, p.outcome]), [[0, { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false } }], [1, { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false } }]]);
});

test("찍힌 적 없는 글자로 바꾸면 glyph-missing(char), 바뀐 줄은 없다(건드리지 않은 기존 편집은 응답에 없다)", async () => {
  const { replace, info } = await opened();
  const before = await info();
  const held = { line: 2, print: before.lines[2]!.print, text: "CWC" };
  const r = await replace({ query: "B", replacement: "Z", edits: [held] });
  // 4단계 C 과제 9: glyph-missing 곳은 needs(그 조각에 없는 글자 — D20)를 싣는다
  const needs = (r.places[0]!.outcome as { needs?: readonly { chars: readonly string[] }[] }).needs;
  assert.deepEqual(needs?.map((n) => n.chars), [["Z"]]);
  assert.deepEqual(r.places.map((p) => p.outcome), [{ ok: false, reason: "glyph-missing", char: "Z", needs }, { ok: false, reason: "glyph-missing", char: "Z", needs }]);
  assert.deepEqual(r.changes, []);
  // 기존 편집이 있는 줄의 바꾸기가 거절되면 그 줄도 changes 에 없다(기존 편집이 그대로 남는다)
  const red = { line: 0, print: before.lines[0]!.print, text: "ABA", format: { color: "#ff0000" } };
  const r2 = await replace({ query: "B", replacement: "Z", edits: [red] });
  assert.deepEqual(r2.places.map((p) => p.outcome?.ok), [false, false]);
  assert.deepEqual(r2.changes, []);
});

test("고칠 수 없는 줄의 곳은 blocked + block", async () => {
  const { replace } = await opened(["BT /F1 10 Tf 3 Tr 100 700 Td (AB) Tj ET BT /F1 10 Tf 0 Tr 100 600 Td (AB) Tj ET"]);
  const r = await replace({ query: "b", replacement: "A" });
  assert.deepEqual(r.places.map((p) => [p.line, p.outcome]), [[0, { ok: false, reason: "blocked", block: "invisible" }], [1, { ok: true, verdict: SAME }]]);
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text]), [[1, "AA"]]);
});

test("한 TJ 를 나눠 쓰는 두 줄: 앞 줄을 먼저 받고 뒤 줄은 conflict(A 의 D25)", async () => {
  const { replace } = await opened(["BT /F1 10 Tf 100 700 Td [(AB) -30000 (AB)] TJ ET BT /F1 10 Tf 100 300 Td (W) Tj ET"]); // W 는 바꿀 말이 찍힌 글자이게
  const r = await replace({ query: "B", replacement: "W" });
  assert.deepEqual(r.places.map((p) => [p.line, p.outcome]), [[0, { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false } }], [1, { ok: false, reason: "conflict" }]]);
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text]), [[0, "AW"]]);
});

test("이미 받은 편집이 이긴다: 기존 편집과 한 TJ 를 나눠 쓰는 줄의 바꾸기는 conflict, 기존 편집은 그대로", async () => {
  const { replace, info } = await opened(["BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET BT /F1 10 Tf 100 300 Td (W) Tj ET"]);
  const before = await info();
  const held = { line: 1, print: before.lines[1]!.print, text: "C D" }; // 이미 받은 편집(줄 1 다시 놓기)
  const r = await replace({ query: "B", replacement: "W", edits: [held] });
  assert.deepEqual(r.places.map((p) => [p.line, p.outcome]), [[0, { ok: false, reason: "conflict" }]]);
  assert.deepEqual(r.changes, [], "기존 편집은 응답에 없다 — 앱 상태에 그대로 남는다");
});

test("F10: 기존 편집의 판정을 바꾸는 새 편집은 conflict(가짜 계산) — 빠른 길이 실패하면 줄 번호 차례로 하나씩", async () => {
  const base: LineEditInput[] = [{ line: 5, print: "p5", text: "기존" }];
  const wanted = new Map<number, LineEditInput>([[1, { line: 1, print: "p1", text: "새1" }], [3, { line: 3, print: "p3", text: "새3" }]]);
  const calls: number[][] = [];
  // 줄 3 이 들어오면 기존 줄 5 의 갈래가 바뀐다(받아지기는 한다)
  const compute: LineCompute = async (edits) => {
    calls.push(edits.map((e) => e.line).sort((a, b) => a - b));
    const has3 = edits.some((e) => e.line === 3);
    return new Map<number, LineJudgement>(edits.map((e) => [e.line, { ok: true, unchanged: false, verdict: e.line === 5 && has3 ? { tags: ["shifted"], erased: 0, overflow: false } : SAME }]));
  };
  const r = await acceptLines(null as unknown as SourceLines, 0, base, wanted, compute);
  assert.deepEqual([...r.outcomes], [[1, { ok: true, verdict: SAME }], [3, { ok: false, reason: "conflict" }]]);
  assert.deepEqual(r.changes, [{ line: 1, edit: { line: 1, print: "p1", text: "새1", verdict: SAME } }]);
  assert.deepEqual(calls, [[5], [1, 3, 5], [1, 5], [1, 3, 5]], "S₀ → 빠른 길(모두) → 줄 1 → 줄 3");
});

test("acceptLines: 빠른 길이 서면 한 번에 받는다, 새 편집이 스스로 거절되면 그 까닭, 그대로가 된 줄은 지우라는 표시(edit null), 기존 편집은 응답에 없다", async () => {
  const base: LineEditInput[] = [{ line: 0, print: "p0", text: "깨짐" }, { line: 2, print: "p2", text: "x" }];
  const wanted = new Map<number, LineEditInput>([[1, { line: 1, print: "p1", text: "원본" }], [3, { line: 3, print: "p3", text: "y", format: { bold: true } }]]);
  let n = 0;
  const compute: LineCompute = async (edits) => {
    n++;
    return new Map<number, LineJudgement>(edits.map((e): [number, LineJudgement] => [e.line,
      e.line === 0 ? { ok: false, reason: "print-mismatch" } : { ok: true, unchanged: e.line === 1, verdict: e.line === 3 ? { tags: ["bold"], erased: 0, overflow: false } : SAME, ...(e.line === 2 ? { text: "x!" } : {}) }]));
  };
  const r = await acceptLines(null as unknown as SourceLines, 0, base, wanted, compute);
  assert.equal(n, 2, "S₀ 과 빠른 길 한 번");
  assert.deepEqual([...r.outcomes], [[1, { ok: true, verdict: SAME }], [3, { ok: true, verdict: { tags: ["bold"], erased: 0, overflow: false } }]]);
  assert.deepEqual(r.changes, [{ line: 1, edit: null }, { line: 3, edit: { line: 3, print: "p3", text: "y", format: { bold: true }, verdict: { tags: ["bold"], erased: 0, overflow: false } } }]);
  // 새 편집 하나가 스스로 거절되면 그 까닭(char 까지)
  const refuse: LineCompute = async (edits) => new Map(edits.map((e): [number, LineJudgement] => [e.line, e.line === 4 ? { ok: false, reason: "glyph-missing", char: "Z" } : { ok: true, unchanged: false, verdict: SAME }]));
  const r2 = await acceptLines(null as unknown as SourceLines, 0, [], new Map([[4, { line: 4, print: "p", text: "Z" }]]), refuse);
  assert.deepEqual([...r2.outcomes], [[4, { ok: false, reason: "glyph-missing", char: "Z" }]]);
  assert.deepEqual(r2.changes, []);
});

test("only: 그 곳 하나만 바꾼다(같은 줄의 다른 곳은 그대로), 맞는 곳이 없으면 곳 없음", async () => {
  const { replace } = await opened();
  const r = await replace({ query: "A", replacement: "C", only: { line: 0, start: 2, end: 3 } });
  assert.deepEqual(r.places.map((p) => [p.line, p.start, p.end, p.outcome?.ok]), [[0, 2, 3, true]]);
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text]), [[0, "ABC"]]);
  const none = await replace({ query: "A", replacement: "C", only: { line: 0, start: 1, end: 2 } });
  assert.deepEqual(none, { places: [], changes: null, block: null, truncated: false });
  const endOff = await replace({ query: "A", replacement: "C", only: { line: 0, start: 2, end: 4 } }); // 시작은 맞고 끝이 다르다
  assert.deepEqual(endOff, { places: [], changes: null, block: null, truncated: false });
});

test("서식이 있는 줄을 바꾸면 서식을 가져간다, 줄 전부를 지우면 서식을 뺀다(D1)", async () => {
  const { replace, info } = await opened();
  const before = await info();
  const red = { line: 0, print: before.lines[0]!.print, text: "ABA", format: { color: "#ff0000" } };
  const r = await replace({ query: "B", replacement: "C", edits: [red] });
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text, c.edit?.format]), [[0, "ACA", { color: "#ff0000" }], [1, "AC", undefined]]);
  const gone = await replace({ query: "aba", replacement: "", edits: [red] });
  assert.deepEqual(gone.changes?.map((c) => [c.line, c.edit?.text, "format" in c.edit!, c.edit?.verdict.tags]), [[0, "", false, ["erased"]]]);
});

test("편집이 있는 줄은 지금 글(편집 글)에서 찾고 상자는 편집 뒤 글자로, 바꾼 글이 지금 글과 같으면 지금 판정 그대로", async () => {
  const { replace, info } = await opened();
  const before = await info();
  const held = { line: 2, print: before.lines[2]!.print, text: "CWWC" };
  const now = await info([held]);
  const r = await replace({ query: "wc", replacement: "WC", edits: [held] }); // 접어 맞으므로 곳은 있지만 바꾼 글이 같다
  assert.deepEqual(r.places.map((p) => [p.line, p.start, p.end, p.outcome]), [[2, 2, 4, { ok: true, verdict: now.lines[2]!.verdict }]]);
  assert.deepEqual(r.changes, [], "바꾼 글이 같으면 그 줄은 바뀌지 않는다");
  // 상자는 지금 줄 상자의 오른쪽 끝에 닿는다(편집 뒤 글자 — 원본 줄 "CW" 보다 길다)
  assert.equal(r.places[0]!.box[2], now.lines[2]!.box[2]);
  assert.ok(r.places[0]!.box[0] > now.lines[2]!.box[0]!);
  // 원본으로 되돌리는 바꾸기: 그 줄 편집을 지우라는 표시
  const back = await replace({ query: "cwwc", replacement: "CW", edits: [held] });
  assert.deepEqual(back.places.map((p) => p.outcome), [{ ok: true, verdict: SAME }]);
  assert.deepEqual(back.changes, [{ line: 2, edit: null }]);
});

test("자리 기준: 합자·서로게이트 쌍·결합 부호를 내는 글자 — 곳의 상자는 그 범위 글자만 덮는다", async () => {
  const fonts = (c: PDFContext): Record<string, PDFRef> => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "fi", 2: "x", 3: "😀", 4: "é", 5: "y" }, 2) }) });
  const { replace, info, doc } = await opened(["BT /F1 10 Tf 100 700 Td <0001000200030004000500030002> Tj ET"], fonts);
  const text = (await info()).lines[0]!.text;
  assert.equal(text, "fix😀éy😀x");
  const r = await replace({ query: "x😀", replacement: "", judge: false });
  assert.deepEqual(r.places.map((p) => [p.start, p.end]), [[2, 5]]);
  const g = (await modelOf(doc)).read.glyphs;
  assert.ok(near(r.places[0]!.box, glyphsBox([g[1]!, g[2]!], UPRIGHT[0])), "글자 1(x)·2(😀)");
  const accent = await replace({ query: "é", replacement: "", judge: false }); // NFC 로 찾아도 글자 4(e + 결합 부호) 하나
  assert.deepEqual(accent.places.map((p) => [p.start, p.end]), [[5, 7]]);
  assert.ok(near(accent.places[0]!.box, glyphsBox([g[3]!], UPRIGHT[0])));
  assert.deepEqual((await replace({ query: "e", replacement: "", judge: false })).places, [], "결합 부호 앞 글자만은 찾지 않는다");
  const lig = await replace({ query: "i", replacement: "", judge: false }); // 합자 글자 "fi" 의 뒤 절반 — 상자는 그 글자 전체
  assert.deepEqual(lig.places.map((p) => [p.start, p.end]), [[1, 2]]);
  assert.ok(near(lig.places[0]!.box, glyphsBox([g[0]!], UPRIGHT[0])));
});

test("줄을 걸친 일치는 없다, 가상의 공백은 찾는 글에 든다", async () => {
  const { replace, info } = await opened(["BT /F1 10 Tf 100 700 Td (AB) Tj ET BT /F1 10 Tf 100 680 Td (CA) Tj ET BT /F1 10 Tf 300 680 Td (B) Tj ET"]);
  assert.deepEqual((await info()).lines.map((l) => l.text), ["AB", "CA", "B"]);
  assert.deepEqual((await replace({ query: "bc", replacement: "", judge: false })).places, []);
  const far = await replace({ query: "ab", replacement: "", judge: false });
  assert.deepEqual(far.places.map((p) => p.line), [0], "줄 1 끝 A 와 줄 2 의 B 는 다른 줄");
});

test("placeGlyphs: 곳과 겹치는 글자 단위, 가상의 공백뿐이면 양옆 글자, 경계의 빈 대응 글자는 넣지 않는다", () => {
  const units = [
    { kind: "glyph", k: 10, text: "fi" }, { kind: "gap", before: 11, width: 3 }, { kind: "glyph", k: 11, text: "" },
    { kind: "glyph", k: 12, text: "😀" }, { kind: "glyph", k: 13, text: "x" },
  ] as const; // 글: "fi" " " "" "😀" "x" → 자리 0-2, 2-3, 3(빈), 3-5, 5-6
  assert.deepEqual(placeGlyphs(units, 1, 2), [10]);
  assert.deepEqual(placeGlyphs(units, 2, 3), [10, 11], "공백뿐: 공백 앞 글자(before − 1)와 뒤 글자");
  assert.deepEqual(placeGlyphs(units, 3, 5), [12], "경계(자리 3)의 빈 대응 글자는 넣지 않는다");
  assert.deepEqual(placeGlyphs(units, 2, 5), [11, 12], "안쪽의 빈 대응 글자는 넣는다");
  assert.deepEqual(placeGlyphs(units, 4, 6), [12, 13], "서로게이트 쌍 가운데서 시작해도 그 글자");
});

test("곳 수 상한: 쪽의 곳이 MAX_FIND_MATCHES 를 넘으면 줄 단위로 자르고 truncated", async () => {
  const per = 100, rows = MAX_FIND_MATCHES / per + 1;
  const page = Array.from({ length: rows }, (_, i) => `BT /F1 1 Tf 10 ${780 - i * 7} Td (${"A".repeat(per)}) Tj ET`).join(" ");
  const { replace } = await opened([page]);
  const r = await replace({ query: "a", replacement: "B", judge: false });
  assert.equal(r.truncated, true);
  assert.equal(r.places.length, MAX_FIND_MATCHES);
  assert.equal(new Set(r.places.map((p) => p.line)).size, rows - 1);
});

test("바꾼 글이 줄 상한을 넘으면 too-long(거르기 전 길이가 LINE_TEXT_MAX 를 넘어도 짓지 않고 too-long)", async () => {
  const { replace } = await opened();
  const long = await replace({ query: "B", replacement: "A".repeat(999) }); // "ABA" → 1,001자(넘음), "AB" → 1,000자(상한 그대로)
  assert.deepEqual(long.places.map((p) => [p.line, p.outcome?.ok, p.outcome?.ok === false && p.outcome.reason]), [[0, false, "too-long"], [1, true, false]]);
  const huge = await replace({ query: "A", replacement: "B".repeat(60_000) }); // 줄 0 은 곳 둘 → 거르기 전 120,001 단위
  assert.deepEqual(huge.places.map((p) => p.outcome), [{ ok: false, reason: "too-long" }, { ok: false, reason: "too-long" }, { ok: false, reason: "too-long" }]);
  assert.deepEqual(huge.changes, []);
});

test("쪽 까닭: 글자 없는 쪽은 no-text, 같은 쪽 객체가 두 자리면 duplicate-page(곳 없음)", async () => {
  const { replace } = await opened(["q Q"]);
  assert.deepEqual(await replace({ query: "a", replacement: "b" }), { places: [], changes: null, block: "no-text", truncated: false });
  const twice = await opened([PAGE, PAGE], simple, (doc) => {
    const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
    kids.set(1, kids.get(0));
  });
  assert.deepEqual(await twice.replace({ query: "a", replacement: "b" }), { places: [], changes: null, block: "duplicate-page", truncated: false });
});

test("모양 검사: 찾을 말·바꿀 말의 꼴·길이, 접어서 빈 찾을 말, judge·only·rotation·edits 의 꼴은 MALFORMED", async () => {
  const { ask } = await opened();
  const base = { type: "line-replace", sourceId: "a", index: 0, rotation: 0, edits: [], judge: true, query: "A", replacement: "B" };
  assert.equal((await ask(base)).ok, true);
  const bad = [
    { query: 1 }, { query: "  \t " }, { query: "A".repeat(100_001) }, { replacement: null }, { replacement: "B".repeat(100_001) },
    { judge: "yes" }, { only: { line: 0, start: 2, end: 2 } }, { only: { line: -1, start: 0, end: 1 } }, { only: [0, 1, 2] }, { only: null },
    { rotation: 45 }, { edits: [{ line: 0, print: "p", text: "x" }, { line: 0, print: "p", text: "y" }] }, { index: 9 },
  ];
  for (const b of bad) {
    const r = await ask({ ...base, ...b });
    assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(b));
  }
  const missing = await ask({ ...base, sourceId: "zz" });
  assert.equal(missing.ok === false && missing.error.code, "source-missing");
  // 응답은 평범한 값이라 워커 경계를 넘는다
  const r = await ask(base);
  assert.deepEqual(structuredClone(r), r);
});

test("곳 자리를 확신할 수 없는 줄(units 를 이은 글 ≠ 줄 정보의 글): 상자는 줄 상자, 판정에서는 바꾸지 않고 bad-layout", async () => {
  const doc = await lineDoc([PAGE], simple);
  const model = await modelOf(doc);
  const info = linePageInfo(model, [], null, { rotation: 0, annots: [] });
  // 일어나지 않아야 하는 어긋남을 손으로 만든다: 줄 0 의 글만 바꾼 줄 정보
  const bent = { ...info, lines: info.lines.map((l) => (l.line === 0 ? { ...l, text: "xABA" } : l)) };
  const found = findPlaces(model, [], null, bent, "a");
  assert.deepEqual(found.lines.map((l) => [l.info.line, l.sure, l.places.map((p) => [p.start, p.end])]), [[0, false, [[1, 2], [3, 4]]], [1, true, [[0, 1]]]]);
  assert.deepEqual(found.lines[0]!.places[0]!.box, info.lines[0]!.box, "짚지 못한 줄의 곳 상자는 줄 상자");
  const { wanted, fixed } = wantedEdits(found.lines, [], "C");
  assert.deepEqual([...fixed], [[0, { ok: false, reason: "bad-layout" }]]);
  assert.deepEqual([...wanted.keys()], [1]);
});

test("깨진 기존 편집(S₀ 에서도 거절)이 있는 쪽에서 바꾸기: 응답에 그 편집 줄이 없다 — 앱 상태에 그대로 남는다(수정 1 I2)", async () => {
  const { replace } = await opened();
  const stale = { line: 2, print: "f".repeat(16), text: "CC" }; // 지문이 맞지 않아 혼자서도 print-mismatch
  const r = await replace({ query: "B", replacement: "C", edits: [stale] });
  assert.deepEqual(r.places.map((p) => [p.line, p.outcome?.ok]), [[0, true], [1, true]]);
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text]), [[0, "ACA"], [1, "AC"]]);
});

test("탭·줄바꿈 글자가 든 줄은 바꾸지 않는다(거르면 바꾸지 않은 글자까지 공백이 된다 — 수정 1 I1), 같은 쪽의 다른 줄은 받는다", async () => {
  const fonts = (c: PDFContext): Record<string, PDFRef> => ({
    F1: simpleFont(c, { first: 0, widths: widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 0, 126), embedded: true, toUnicode: toUnicodeCMap({ 9: "\t", 10: "\n", 13: "\r", 32: " ", 65: "A", 66: "B", 67: "C" }, 1) }),
  });
  const { replace, info, ask } = await opened(["BT /F1 10 Tf 100 700 Td (A\\tB) Tj 0 -20 Td (A\\nB) Tj 0 -20 Td (A\\rB) Tj 0 -20 Td (ABC ) Tj ET"] /* PDF 글자열 탈출 \t·\n·\r → 코드 9·10·13 */, fonts);
  assert.deepEqual((await info()).lines.map((l) => [l.text, l.block]), [["A\tB", null], ["A\nB", null], ["A\rB", null], ["ABC ", null]]);
  const r = await replace({ query: "a", replacement: "C" });
  assert.deepEqual(r.places.map((p) => [p.line, p.outcome]), [
    [0, { ok: false, reason: "tab-break" }], [1, { ok: false, reason: "tab-break" }], [2, { ok: false, reason: "tab-break" }], [3, { ok: true, verdict: SAME }],
  ]);
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text]), [[3, "CBC "]]);
  // 저장 바이트: 받은 바뀜(줄 3)만 넣어 저장하면 탭 줄의 바이트는 그대로
  const state = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 });
  const withEdit = putLineEdit(state, "a:0", r.changes![0]!.edit! as LineEdit);
  const out = ok<{ bytes: ArrayBuffer }>(await ask({ type: "build", sourceId: "a", state: withEdit, assets: { images: {}, fonts: {} } }));
  const content = await contentOf(out.bytes, 0);
  assert.ok(content.includes("(A\\tB) Tj") && content.includes("(A\\nB) Tj") && content.includes("(A\\rB) Tj"), content);
  assert.ok(content.includes("(CBC ) Tj"), content);
});

test("공백 묶음에 걸친 일치를 접어 같은 글로만 바꾸면(대소문자 등) 원래 공백 글자를 그대로 둔다(수정 1 Minor 2)", async () => {
  const fonts = (c: PDFContext): Record<string, PDFRef> => ({
    F1: simpleFont(c, { widths: widthsOf({ A: 600, B: 600, a: 600, b: 600 }, 32, 126), embedded: true, toUnicode: toUnicodeCMap({ 32: " ", 65: "A", 66: "B", 97: "a", 98: "b" }, 1) }), // 대소문자 폭이 같아 자리 그대로
  });
  const { replace } = await opened(["BT /F1 10 Tf 100 700 Td (a  b) Tj 0 -20 Td (ab a  b) Tj ET BT /F1 10 Tf 100 600 Td (AB) Tj ET"], fonts);
  const r = await replace({ query: "a b", replacement: "A B" });
  assert.deepEqual(r.changes?.map((c) => [c.line, c.edit?.text, c.edit?.verdict]), [[0, "A  B", SAME], [1, "ab A  B", SAME]]);
  // 접어 다른 글이면 친 그대로(공백 하나)
  const other = await replace({ query: "a b", replacement: "B A" });
  assert.deepEqual(other.changes?.map((c) => [c.line, c.edit?.text]), [[0, "B A"], [1, "ab B A"]]);
});
