// 그림 패치와 겹치는 문단·줄 편집 빼기(5단계 D 과제 9 검토 I2·m2): 바깥 고리 하나 — 줄 편집을 뺀 뒤 되살아난 문단이 겹치면 문단을 image-overlap
// 으로 빼고 던지지 않는다. 거절된(taken) 문단의 까닭은 바꾸지 않는다.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Patch } from "./line-patch.ts";
import { computeLines } from "./line-requests.ts";
import { LineShelf, type SourceLines } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { lineDoc, nodeCMaps, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, Z: 600, " ": 600 }, 32, 126);
// 줄 0("AAA BBB")·줄 1("ZZZ")이 한 TJ, 줄 2 "CCC"
const BODY = "BT /F1 10 Tf 100 700 Td [(AAA BBB) -30000 (ZZZ)] TJ 0 -12 Td (CCC) Tj ET";

async function shelfOf(body: string): Promise<SourceLines> {
  const doc = await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  return new LineShelf(nodeCMaps).of("a", await openDocument(await doc.save({ useObjectStreams: false })));
}
const why = (o: { ok: boolean; reason?: string }) => (o.ok ? "ok" : o.reason!);
/** 줄 0 지우기 자리와 줄 1 편집 자리에 함께 걸치는 그림 패치(검토 탐침 zz-probe3 의 꼴) */
const spanning = (): Patch => ({ start: BODY.indexOf("BBB)"), end: BODY.indexOf("(ZZZ)") + 5, bytes: Uint8Array.from(" q Q", (c) => c.charCodeAt(0)) });

test("줄 편집을 뺀 뒤 되살아난 문단이 그림과 겹치면 문단도 image-overlap — 던지지 않는다(검토 I2)", async () => {
  const lines = await shelfOf(BODY);
  const m = (await lines.page(0)).model!;
  assert.deepEqual(m.lines.map((l) => l.text), ["AAA BBB", "ZZZ", "CCC"]);
  const edit = { line: 1, print: m.lines[1]!.print, text: "ZZA" };
  const p = { lines: [0, 2], prints: [0, 2].map((n) => m.lines[n]!.print), text: "AAA BB CCC" };
  const plain = await computeLines(lines, 0, [edit], [], [p]);
  assert.deepEqual([plain.result!.outcomes.map(why), plain.paragraphs.map(why)], [["ok"], ["conflict"]]);
  const r = await computeLines(lines, 0, [edit], [spanning()], [p]);
  assert.deepEqual(r.result!.outcomes.map(why), ["image-overlap"]);
  assert.deepEqual(r.paragraphs.map(why), ["image-overlap"]);
  assert.equal(textOf(r.result!.content), textOf(m.content), "아무것도 쓰지 않았다");
});

test("거절된(taken) 문단은 image-overlap 으로 이름이 바뀌지 않는다 — 줄 편집이 빠진 뒤의 제 계산 결과를 낸다(검토 m2)", async () => {
  const lines = await shelfOf(BODY);
  const m = (await lines.page(0)).model!;
  const edit = { line: 1, print: m.lines[1]!.print, text: "ZZA" };
  const p = { lines: [1, 2], prints: [1, 2].map((n) => m.lines[n]!.print), text: "ZZZ CC" };
  const image: Patch = { start: BODY.indexOf("(ZZZ)"), end: BODY.indexOf("(ZZZ)") + 5, bytes: Uint8Array.from(" q Q", (c) => c.charCodeAt(0)) };
  const r = await computeLines(lines, 0, [edit], [image], [p]);
  assert.deepEqual(r.result!.outcomes.map(why), ["image-overlap"]);
  const first = await computeLines(lines, 0, [edit], [], [p]);
  assert.deepEqual(first.paragraphs, [{ ok: false, reason: "taken", line: 1 }]);
  // 줄 편집이 그림 탓에 빠지면 taken 이 풀린다 — 문단은 줄 편집 없는 계산과 같은 결과(여기서는 꼴 거절)이고 image-overlap 이 아니다
  assert.deepEqual(r.paragraphs, (await computeLines(lines, 0, [], [], [p])).paragraphs);
  assert.notEqual(why(r.paragraphs[0]!), "image-overlap");
});
