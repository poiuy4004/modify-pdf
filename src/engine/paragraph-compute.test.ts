// computeLines 에 실은 문단(5단계 D 과제 9 — GC19: 판정·미리보기·저장이 같은 함수): 문단만 있는 쪽, 적용 때 거절(조정자 판정 2), needs(열쇠 = 첫 줄),
// 적용된 가리기(D35), 그림 패치와 겹친 문단은 image-overlap(줄 편집은 그대로).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Patch } from "./line-patch.ts";
import { computeLines } from "./line-requests.ts";
import { LineShelf, type SourceLines } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { ganaBytes } from "./test-support/glyph-write-docs.ts";
import { lineDoc, nodeCMaps, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const BODY = "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET BT /F1 10 Tf 300 700 Td (ABC) Tj ET";

async function shelf(bytes: Uint8Array): Promise<SourceLines> {
  return new LineShelf(nodeCMaps).of("a", await openDocument(bytes));
}
async function shelfOf(body: string): Promise<SourceLines> {
  const doc = await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  return shelf(await doc.save({ useObjectStreams: false }));
}
async function para(lines: SourceLines, numbers: number[], text: string) {
  const m = (await lines.page(0)).model!;
  return { lines: numbers, prints: numbers.map((n) => m.lines[n]!.print), text };
}

test("문단만 있는 쪽도 계산한다(result 가 null 이 아니다), 문단이 없으면 paragraphs 는 빈 배열이고 줄 편집 계산은 그대로", async () => {
  const lines = await shelfOf(BODY);
  const only = await computeLines(lines, 0, [], undefined, [await para(lines, [0, 1], "AAA BBB AA")]);
  assert.ok(only.result !== null && only.paragraphs.length === 1 && only.paragraphs[0]!.ok, JSON.stringify(only.paragraphs));
  assert.notDeepEqual(only.result.content, (await lines.page(0)).model!.content);
  const none = await computeLines(lines, 0, []);
  assert.deepEqual([none.result, none.paragraphs], [null, []]);
  const m = (await lines.page(0)).model!;
  const edit = { line: 2, print: m.lines[2]!.print, text: "CBA" };
  const a = await computeLines(lines, 0, [edit]), b = await computeLines(lines, 0, [edit], [], [], []);
  assert.deepEqual([a.paragraphs, textOf(a.result!.content)], [[], textOf(b.result!.content)]);
});

test("판정·미리보기 길도 적용 때의 거절을 낸다(조정자 판정 2): ET 앞 cm 으로 기준선이 0.8pt 어긋나면 verify", async () => {
  const lines = await shelfOf("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 1 0 0 1 0 0.8 cm ET");
  const r = await computeLines(lines, 0, [], undefined, [await para(lines, [0, 1], "AAA BBB AA")]);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 1 }]);
});

test("새 글자가 없는 문단은 glyph-missing 에 문단 첫 줄 열쇠의 needs 를 단다", async () => {
  const lines = await shelf(await ganaBytes());
  const r = await computeLines(lines, 0, [], undefined, [await para(lines, [0, 1], "가나라 다가나")]);
  const o = r.paragraphs[0]!;
  assert.ok(!o.ok && o.reason === "glyph-missing" && o.char === "라" && o.needs !== undefined, JSON.stringify(o));
  assert.deepEqual(o.needs.map((n) => n.chars), [["라"]]);
});

test("적용된 가리기 사각형에 걸친 줄이 낀 문단은 blocked(redacted) — 줄 편집은 받는다(D35)", async () => {
  const lines = await shelfOf(BODY);
  const m = (await lines.page(0)).model!;
  const edit = { line: 2, print: m.lines[2]!.print, text: "CBA" };
  const r = await computeLines(lines, 0, [edit], undefined, [await para(lines, [0, 1], "AAA BBB AA")], [[95, 685, 130, 693]]);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "blocked", line: 1, block: "redacted" }]);
  assert.equal(r.result!.outcomes[0]!.ok, true);
});

test("그림 패치가 문단의 ET 자리(도장 자리)에 걸치면 문단은 image-overlap, 다른 블록의 줄 편집은 받는다", async () => {
  const lines = await shelfOf(BODY);
  const m = (await lines.page(0)).model!;
  const at = BODY.indexOf(" ET") + 3; // 첫 블록 ET 의 끝 = 도장을 끼우는 자리
  const image: Patch = { start: at, end: at, bytes: Uint8Array.from(" q Q", (c) => c.charCodeAt(0)) };
  const edit = { line: 2, print: m.lines[2]!.print, text: "CBA" };
  const p = await para(lines, [0, 1], "AAA BBB AA");
  const clear = await computeLines(lines, 0, [edit], [], [p]);
  assert.ok(clear.paragraphs[0]!.ok);
  const r = await computeLines(lines, 0, [edit], [image], [p]);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "image-overlap" }]);
  assert.equal(r.result!.outcomes[0]!.ok, true);
  assert.ok(!textOf(r.result!.content).includes("q BT"), "도장을 쓰지 않았다");
  assert.ok(textOf(r.result!.content).includes("(CBA)"));
});

test("줄 편집과 줄을 함께 쓴 문단은 taken 이고 줄 편집의 needs 를 덮지 않는다(검토 m1 — needs 열쇠 부딪힘)", async () => {
  const lines = await shelf(await ganaBytes());
  const m = (await lines.page(0)).model!;
  const edit = { line: 0, print: m.lines[0]!.print, text: "가라다" };
  const r = await computeLines(lines, 0, [edit], undefined, [await para(lines, [0, 1], "가나마 다가나")]);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "taken", line: 0 }]);
  const o = r.result!.outcomes[0]!;
  assert.ok(!o.ok && o.reason === "glyph-missing" && o.char === "라" && o.needs !== undefined, JSON.stringify(o));
  assert.deepEqual(o.needs.map((n) => n.chars), [["라"]], "문단 글자(마)가 줄 편집의 needs 에 섞이지 않는다");
});
