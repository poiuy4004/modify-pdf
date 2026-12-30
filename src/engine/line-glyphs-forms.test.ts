// 글자 목록(과제 4): 폼 따라가기와 처리량 상한. 상한 시험은 벽시계가 아니라 작업량(글자 수·펼친 바이트·깊이)으로 판정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { SyntheticXObject } from "./test-support/synthetic-pdf.ts";
import { formDoc, formXObject as form, readPage } from "./test-support/line-docs.ts";
import { GlyphLimitError, GlyphReader } from "./line-glyphs.ts";
import type { ResourceView } from "./line-resources.ts";
import type { LineFont } from "./line-font.ts";
import { COMMAND_LIMIT, CONTENT_WORK_LIMIT, FORM_CALL_WORK, MAX_CODE_BYTES, PIECE_LIMIT, FORM_DEPTH_LIMIT, GLYPH_LIMIT, MARKED_DEPTH_LIMIT, Q_DEPTH_LIMIT } from "./line-limits.ts";

const EMPTY_VIEW: ResourceView = { font: () => null, gsSetsFont: () => false, form: () => null, propsMarked: () => false, gsPaint: () => ({}), colorSpaceKind: () => "other" };

test("폼 안의 글자: 폼 행렬·CTM 이 들고 inForm·show -1·fontName null", async () => {
  const doc = await formDoc("BT /F1 10 Tf 100 700 Td (A) Tj ET q 1 0 0 1 50 50 cm /X1 Do Q BT /F1 10 Tf 10 10 Td (B) Tj ET", {
    X1: form("BT /F1 10 Tf 5 5 Td (AA) Tj ET"),
  }, { X1: [2, 0, 0, 2, 0, 0] });
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => [g.k, g.x, g.y, g.inForm, g.show, g.fontName]), [
    [0, 100, 700, false, 0, "F1"],
    [1, 60, 60, true, -1, null],
    [2, 72, 60, true, -1, null],
    [3, 10, 10, false, 1, "F1"],
  ]);
  assert.equal(r.glyphs[1]!.unitPt, 0.02);
  assert.equal(r.shows.length, 2);
  // 폼은 쪽의 자리 명령 목록에 들지 않는다
  assert.deepEqual(r.moves.map((m) => [m.op, m.next]), [["BT", 0], ["Td", 0], ["ET", 1], ["BT", 3], ["Td", 3], ["ET", 4]]);
});

test("되돌아오는 폼 고리에서 멈춘다", async () => {
  const doc = await formDoc("/X1 Do", {
    X1: form("BT /F1 10 Tf (A) Tj ET /X2 Do", ["X2"]),
    X2: form("BT /F1 10 Tf (B) Tj ET /X1 Do", ["X1"]),
  });
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => g.text), ["A", "B"]);
});

test("폼이 상태를 바꿔도 쪽으로 새지 않는다", async () => {
  const doc = await formDoc("BT /F1 10 Tf 100 700 Td ET /X1 Do BT 100 700 Td (A) Tj ET", { X1: form("2 0 0 2 0 0 cm 1 0 0 rg /F1 20 Tf 5 Tc") });
  const r = (await readPage(doc))!;
  assert.deepEqual([r.glyphs[0]!.x, r.glyphs[0]!.unitPt, r.glyphs[0]!.state.tc], [100, 0.01, 0]);
});

test("폼 안의 짝 없는 Q 뒤로는 그 쪽의 글자를 믿지 않는다(PDF.js 는 바깥 상태를 꺼낸다)", async () => {
  const doc = await formDoc("BT /F1 10 Tf (A) Tj ET /X1 Do BT /F1 10 Tf 100 700 Td (A) Tj ET", { X1: form("Q") });
  assert.deepEqual((await readPage(doc))!.glyphs.map((g) => g.bad), [null, "after-unknown"]);
  const ok = await formDoc("BT /F1 10 Tf (A) Tj ET /X1 Do BT /F1 10 Tf 100 700 Td (A) Tj ET", { X1: form("q Q") });
  assert.deepEqual((await readPage(ok))!.glyphs.map((g) => g.bad), [null, null]);
});

test("폼 안에서 닫지 않은 표시 내용은 폼 밖 글자에 닿지 않는다(검토 m4 — M16)", async () => {
  const doc = await formDoc("/X1 Do BT /F1 10 Tf (A) Tj ET", { X1: form("/P << /ActualText (x) >> BDC BT /F1 10 Tf (B) Tj ET") });
  assert.deepEqual((await readPage(doc))!.glyphs.map((g) => [g.text, g.marked]), [["B", true], ["A", false]]);
});

test("폼의 /Matrix 가 틀리면 단위 행렬, /Resources 가 사전이 아니면 부르는 쪽 자원(설치본 PDF.js 와 같다 — 검토 m3)", async () => {
  const doc = await formDoc("q 1 0 0 1 50 50 cm /X1 Do Q", { X1: form("BT /F1 10 Tf (A) Tj ET") });
  const ctx = doc.context;
  const xo = ctx.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("XObject"))) as PDFDict;
  const s = ctx.lookup(xo.get(PDFName.of("X1"))) as PDFStream;
  s.dict.set(PDFName.of("Matrix"), ctx.obj([1, 2, 3]));
  s.dict.set(PDFName.of("Resources"), ctx.obj(7));
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => [g.x, g.y, g.inForm]), [[50, 50, true]]);
});

test("찍기·자리 명령 수 상한: 빈 찍기·0 0 Td 를 수백만 개 적은 쪽은 null(검토 I2)", async () => {
  const many = (n: number, unit: string) => {
    const parts: string[] = [];
    for (let i = 0; i < n; i++) parts.push(unit);
    return parts.join("");
  };
  // 상한에서 바로 끊긴다: 상한 + 1 개면 null, 상한 개면 읽는다
  // (BT 밖 Td 는 싣지 않아도 센다 — 조각이 없어 조각 상한과 섞이지 않는다)
  assert.equal(await readPage(await formDoc(many(COMMAND_LIMIT + 1, "0 0 Td "), {})), null);
  assert.equal((await readPage(await formDoc(many(COMMAND_LIMIT, "0 0 Td "), {})))!.moves.length, 0);
  assert.equal(await readPage(await formDoc(`BT ${many(COMMAND_LIMIT, "0 0 Td ")}ET`, {})), null);
  // 검토 재현(빈 찍기 300만 개 15MB, 0 0 Td 100만 개) — 상한 + 1 번째에서 끊긴다(센 수로 단언, 벽시계 없음).
  // 빈 찍기는 명령마다 조각 하나라 조각 상한(PIECE_LIMIT < COMMAND_LIMIT)에서 먼저 끊긴다
  const runs: [number, string, number][] = [
    [3_000_000, "()Tj ", PIECE_LIMIT + 1],
    [1_000_000, "0 0 Td ", COMMAND_LIMIT + 1],
  ];
  for (const [n, unit, want] of runs) {
    const r = new GlyphReader();
    assert.throws(() => r.run(new TextEncoder().encode(`BT ${many(n, unit)}ET`), EMPTY_VIEW, null), GlyphLimitError);
    assert.equal(unit === "()Tj " ? r.pieceCount : r.commandCount, want, unit);
    assert.equal(r.shows.length, 0);
  }
  // 조각 수 상한
  assert.equal(await readPage(await formDoc(`BT /F1 1 Tf [${many(PIECE_LIMIT + 1, "0 ")}] TJ ET`, {})), null);
});

test("조각 수 상한은 푸는 도중에 걸리고 폼 안도 쪽과 같은 누계다(재검토 R1)", async () => {
  const many = (n: number, unit: string) => {
    const parts: string[] = [];
    for (let i = 0; i < n; i++) parts.push(unit);
    return parts.join("");
  };
  const enc = (s: string) => new TextEncoder().encode(s);
  const viewWith = (bytes: Uint8Array): ResourceView => ({ ...EMPTY_VIEW, form: (n) => (n === "X1" ? { bytes, matrix: [1, 0, 0, 1, 0, 0], res: EMPTY_VIEW } : null) });
  // 재현: 쪽의 [()()…]TJ 100만 조각, 폼 안의 같은 TJ, 400만 조각 — 모두 상한 + 1 번째 조각을 풀기 전에 끊긴다(푼 조각 수로 단언)
  const cases: [string, Uint8Array, Uint8Array][] = [
    ["쪽 100만", enc(`BT [${many(1_000_000, "()")}] TJ ET`), new Uint8Array()],
    ["폼 안 100만", enc("/X1 Do"), enc(`BT [${many(1_000_000, "()")}] TJ ET`)],
    ["쪽 400만", enc(`BT [${many(4_000_000, "()")}] TJ ET`), new Uint8Array()],
  ];
  for (const [name, page, inner] of cases) {
    const r = new GlyphReader();
    assert.throws(() => r.run(page, viewWith(inner), null), GlyphLimitError, name);
    assert.equal(r.pieceCount, PIECE_LIMIT + 1, name);
  }
  // 쪽과 폼이 한 누계: 둘 다 상한의 절반 + 1 이면 null, 절반이면 읽는다
  const half = (n: number) => enc(`BT [${many(n, "0 ")}] TJ ET`);
  const page = (n: number) => enc(`${new TextDecoder().decode(half(n))} /X1 Do`);
  const ok = new GlyphReader();
  ok.run(page(PIECE_LIMIT / 2), viewWith(half(PIECE_LIMIT / 2)), null);
  assert.equal(ok.pieceCount, PIECE_LIMIT);
  assert.throws(() => new GlyphReader().run(page(PIECE_LIMIT / 2 + 1), viewWith(half(PIECE_LIMIT / 2)), null), GlyphLimitError);
  // 명령 수도 폼 안을 함께 센다
  const cmd = new GlyphReader();
  assert.throws(() => cmd.run(enc(`${many(COMMAND_LIMIT / 2, "0 0 Td ")} /X1 Do`), viewWith(enc(many(COMMAND_LIMIT / 2 + 1, "()Tj "))), null), GlyphLimitError);
  assert.equal(cmd.commandCount, COMMAND_LIMIT + 1);
});

test("긴 문자열 하나: 풀린 바이트가 MAX_CODE_BYTES × 남은 글자 몫을 넘으면 그 자리에서 끊는다(재검토 2 R3)", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const cap = MAX_CODE_BYTES * GLYPH_LIMIT;
  // 재현 넷(16진 400만·1,500만 자리, 리터럴 800만·2,000만) — 담은 데이터 바이트가 몫을 넘지 않은 채 null(일한 양으로 단언)
  const cases: [string, string][] = [
    ["16진 400만 자리", `<${"41".repeat(2_000_000)}>`],
    ["16진 1,500만 자리", `<${"41".repeat(7_500_000)}>`],
    ["리터럴 800만", `(${"A".repeat(8_000_000)})`],
    ["리터럴 2,000만", `(${"A".repeat(20_000_000)})`],
  ];
  for (const [name, str] of cases) {
    for (const show of [`${str} Tj`, `[${str}] TJ`]) {
      const r = new GlyphReader();
      assert.throws(() => r.run(enc(`BT ${show} ET`), EMPTY_VIEW, null), GlyphLimitError, name);
      assert.equal(r.decodedBytes, 0, name); // 그 문자열은 끝까지 담지 않았다
      assert.equal(r.glyphs.length, 0, name);
    }
  }
  // 몫은 피연산자 안의 문자열을 합쳐 센다: 몫의 절반짜리 둘 + 1 바이트
  const half = "A".repeat(cap / 2);
  const r = new GlyphReader();
  assert.throws(() => r.run(enc(`BT [(${half}) (${half}) (A)] TJ ET`), EMPTY_VIEW, null), GlyphLimitError);
  assert.equal(r.decodedBytes, cap);
  // 몫 안이면 읽는다(폰트가 없어 글자는 없다)
  const ok = new GlyphReader();
  ok.run(enc(`BT [(${half}) (${half})] TJ ET`), EMPTY_VIEW, null);
  assert.deepEqual([ok.decodedBytes, ok.skipped], [cap, 1]);
});

test("긴 문자열 하나: 폰트의 코드 길이로 남은 글자 몫을 넘으면 split 을 부르지 않고 끊는다(재검토 2 R3)", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  let splits = 0;
  const font = { id: "F", kind: "simple", baseName: "", embedded: false, vertical: false, trouble: null, text: () => "A", width: () => 500,
    isSpace: () => false, split: (d: Uint8Array) => { splits++; return Array.from(d, (code) => ({ code, bytes: 1 })); } } as unknown as LineFont;
  const view: ResourceView = { ...EMPTY_VIEW, font: () => font };
  // 앞에서 글자 10 개를 낸 뒤 남은 몫 + 1 바이트(1바이트 폰트): split 은 앞 문자열 하나에만
  const r = new GlyphReader();
  assert.throws(() => r.run(enc(`BT /F 1 Tf (${"A".repeat(10)}) Tj (${"A".repeat(GLYPH_LIMIT - 10 + 1)}) Tj ET`), view, null), GlyphLimitError);
  assert.deepEqual([splits, r.glyphs.length], [1, 10]);
  // 남은 몫과 같으면 읽는다
  splits = 0;
  const ok = new GlyphReader();
  ok.run(enc(`BT /F 1 Tf (${"A".repeat(10)}) Tj (${"A".repeat(GLYPH_LIMIT - 10)}) Tj ET`), view, null);
  assert.deepEqual([splits, ok.glyphs.length], [2, GLYPH_LIMIT]);
});

test("BT 안 q /X1 Do Q 는 글자 위치를 바꾸지 않는다 — 폼이 글자 위치 차례도 되돌린다(재검토 r2)", async () => {
  const doc = await formDoc("BT /F1 10 Tf 100 700 Td q /X1 Do Q (B) Tj ET", { X1: form("BT /F1 10 Tf (A) Tj ET") });
  assert.deepEqual((await readPage(doc))!.glyphs.map((g) => [g.text, g.bad]), [["A", null], ["B", null]]);
});

/** 깊이 n 의 폼 사슬(X1 → X2 → … → Xn, 끝에서 글자 하나) */
function chain(n: number): Record<string, SyntheticXObject> {
  const out: Record<string, SyntheticXObject> = {};
  for (let i = 1; i <= n; i++) out[`X${i}`] = i < n ? form(`/X${i + 1} Do`, [`X${i + 1}`]) : form("BT /F1 10 Tf (A) Tj ET");
  return out;
}

test("폼 깊이: 상한까지는 읽고 넘으면 그 쪽은 읽지 못함(null)", async () => {
  const ok = (await readPage(await formDoc("/X1 Do", chain(FORM_DEPTH_LIMIT))))!;
  assert.deepEqual(ok.glyphs.map((g) => g.text), ["A"]);
  assert.equal(await readPage(await formDoc("/X1 Do", chain(FORM_DEPTH_LIMIT + 1))), null);
});

test("폼을 펼친 총 작업량: 같은 폼을 거듭 부르거나 겹쳐 불러 불어나면 null", async () => {
  // 64 × 64 × 64 번 불리는 폼(글자 없음). 펼친 바이트 = 상한의 약 4배
  const fill = "0 0 m ".repeat(Math.ceil((4 * CONTENT_WORK_LIMIT) / 64 ** 3 / 6));
  const calls = (name: string) => `/${name} Do `.repeat(64);
  const doc = await formDoc(calls("X1"), { X1: form(calls("X2"), ["X2"]), X2: form(calls("X3"), ["X3"]), X3: form(fill) });
  assert.equal(await readPage(doc), null);
  // 같은 꼴이 상한 안이면 읽는다(4 × 4 × 4 번)
  const small = (name: string) => `/${name} Do `.repeat(4);
  const ok = await formDoc(small("X1"), { X1: form(small("X2"), ["X2"]), X2: form(small("X3"), ["X3"]), X3: form("BT /F1 1 Tf (A) Tj ET") });
  assert.equal((await readPage(ok))!.glyphs.length, 64);
});

test("빈 폼을 거듭 불러도 펼치는 횟수에 몫을 세어 끊는다", async () => {
  const calls = Math.ceil(CONTENT_WORK_LIMIT / FORM_CALL_WORK) + 1;
  assert.equal(await readPage(await formDoc("/X1 Do ".repeat(calls), { X1: form("") })), null);
  assert.equal((await readPage(await formDoc("/X1 Do ".repeat(1000), { X1: form("") })))!.glyphs.length, 0);
});

test("쪽 하나의 글자 수 상한", async () => {
  const at = async (n: number) => readPage(await formDoc(`BT /F1 1 Tf (${"A".repeat(n)}) Tj ET`, {}));
  assert.equal((await at(GLYPH_LIMIT))!.glyphs.length, GLYPH_LIMIT);
  assert.equal((await at(GLYPH_LIMIT + 1)) === null, true); // 큰 객체를 실패 메시지로 그리지 않게
});

test("q 중첩·표시 내용 중첩 깊이 상한", async () => {
  const q = async (n: number) => readPage(await formDoc(`${"q ".repeat(n)}BT /F1 1 Tf (A) Tj ET`, {}));
  assert.equal((await q(Q_DEPTH_LIMIT))!.glyphs.length, 1);
  assert.equal(await q(Q_DEPTH_LIMIT + 1), null);
  const mc = async (n: number) => readPage(await formDoc(`${"/P BMC ".repeat(n)}BT /F1 1 Tf (A) Tj ET`, {}));
  assert.equal((await mc(MARKED_DEPTH_LIMIT))!.glyphs.length, 1);
  assert.equal(await mc(MARKED_DEPTH_LIMIT + 1), null);
});
