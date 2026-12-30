// 문단 글의 새 글자 글꼴 길(5단계 D 과제 9 — 조정자 판정 4, 보류 M13): 도장 편집은 글꼴 선택을 싣지 않으므로 문단 글의 새 글자는 문단 항목
// (paragraphNeedEntries — 열쇠 lines[0])으로 모이고, 덮개 모형의 새 조각(MPFg)으로 찍힌다. 첫 줄이 새 조각 글자로 끝나도 둘째 줄은 원래 조각으로
// 되돌린 Tf 뒤에 찍혀 다시 읽기가 맞아야 한다.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { resetRegistry } from "./font-registry.ts";
import { groupLines } from "./line-group.ts";
import { glyphModel } from "./line-glyph-plan.ts";
import { resetGlyphSubsets } from "./line-glyph-subset.ts";
import { applyWithParagraphs, paragraphNeedEntries } from "./paragraph-apply.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import { choice, embeddedLines, pageOf, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { modelOf, textOf } from "./test-support/line-docs.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

test("두 줄 도장의 첫 줄이 새 조각(MPFg) 글자로 끝나도 둘째 줄은 원래 조각 Tf 뒤에 찍혀 다시 읽힌다 — added 1, needs 는 문단 첫 줄 열쇠", async () => {
  await registerOwned("sans-400");
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} 0 -40 Td ${show("sans-400", "나다가")} ET`);
  const model = await modelOf(doc);
  const lines = [0, 1], prints = lines.map((n) => model.lines[n]!.print);
  const plain: ParagraphInput = { lines, prints, text: "가나라 다가나" };
  // 글꼴 선택이 없으면 glyph-missing 과 문단 첫 줄 열쇠의 needs
  const g0 = await glyphModel(model, [], pageOf(doc), paragraphNeedEntries(model, [plain]));
  assert.deepEqual(g0.needs.get(0)!.map((n) => n.chars), [["라"]]);
  const missing = applyWithParagraphs(g0.model, [], [plain], { paint: [], annots: [] }).paragraphs[0]!;
  assert.ok(!missing.ok && missing.reason === "glyph-missing" && missing.char === "라", JSON.stringify(missing));
  const font = choice("sans-400");
  const g = await glyphModel(model, [], pageOf(doc), paragraphNeedEntries(model, [{ ...plain, font }]));
  assert.deepEqual([...g.added.keys()], ["MPFg1"]);
  const r = applyWithParagraphs(g.model, [], [{ ...plain, font }], { paint: [], annots: [] });
  const o = r.paragraphs[0]!;
  assert.ok(o.ok && !o.unchanged, JSON.stringify(o));
  assert.deepEqual(o.verdict, { lines: 2, grown: 0, overlap: false, added: 1, fontName: font.name });
  const after = groupLines(r.result.after, model.deps.rotate);
  assert.deepEqual(after.map((l) => l.text), ["가나라", "다가나"]);
  const base = model.read.glyphs[0]!.fontName!;
  const stamp = textOf(r.result.content).slice(textOf(model.content).length);
  // 첫 줄 끝: 새 조각 → 되돌리는 Tf → 둘째 줄 Tm
  assert.match(stamp, new RegExp(`/MPFg1 20 Tf \\[<[0-9a-f]+>\\] TJ /${base} 20 Tf [-0-9. ]+ Tm`), stamp);
  const second = r.result.after.glyphs[after[1]!.first]!;
  assert.equal(second.fontName, base, "둘째 줄 첫 글자는 원래 조각");
});
