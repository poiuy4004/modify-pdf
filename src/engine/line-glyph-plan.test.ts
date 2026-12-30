import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { ownedKey, type GlyphFontKey } from "../core/glyph-font-key.ts";
import { registeredFont, resetRegistry } from "./font-registry.ts";
import { relayoutLine, type PageModel } from "./line-apply.ts";
import type { CodeUnit } from "./line-cmap.ts";
import type { GlyphSource, NewFont } from "./line-encode.ts";
import type { LineFont } from "./line-font.ts";
import { slotOf } from "./line-font-sample-slot.ts";
import { overlayResources } from "./line-glyph-overlay.ts";
import { collectGlyphNeeds } from "./line-glyph-plan.ts";
import { registrySource } from "./line-glyph-source.ts";
import { glyphSubset, resetGlyphSubsets } from "./line-glyph-subset.ts";
import { planLineEdit, type EditInput } from "./line-plan.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { choice, embeddedLines, pageOf, planGlyphs, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { gidOf } from "./test-support/glyph-subset-docs.ts";
import { lineDoc, modelOf, nodeCMaps, textOf } from "./test-support/line-docs.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

const SANS = ownedKey("sans-400");
const edit = (m: PageModel, line: number, text: string, extra: Partial<EditInput> = {}): EditInput => ({ line, print: m.lines[line]!.print, text, ...extra });

/** "가나다" 한 줄(sans-400 부분 집합) */
async function gana() {
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} ET`);
  return { doc, model: await modelOf(doc), page: pageOf(doc) };
}

/** 모형의 새 폰트 하나를 바꿔 끼운 모형(덮개 이음매) */
function withNewFont(m: PageModel, patch: (f: LineFont) => Record<string, unknown>): PageModel {
  const fonts = new Map<GlyphFontKey, NewFont>();
  for (const [k, nf] of m.glyph!.fonts) {
    const props = Object.fromEntries(Object.entries(patch(nf.font)).map(([n, v]) => [n, { value: v }]));
    fonts.set(k, { ...nf, font: Object.create(nf.font, props) as LineFont });
  }
  return { ...m, glyph: { ...m.glyph!, fonts } };
}

test("셋째 걸음 1(G·I3): 글꼴 선택 없으면 glyph-missing + needs(조각 하나, chars [라]), 새 글자가 없으면 같은 모형", async () => {
  const { model, page } = await gana();
  const { g, result } = await planGlyphs(model, [edit(model, 0, "가나라")], page);
  assert.equal(g.model, model);
  assert.equal(g.added.size, 0);
  const o = result.outcomes[0]!;
  assert.ok(!o.ok && o.reason === "glyph-missing" && o.char === "라");
  const head = model.read.glyphs[0]!;
  assert.deepEqual(o.needs, [{ slot: slotOf("a", head.font, 0, head.fontName!), chars: ["라"] }]);
  assert.equal(o.needs![0]!.slot.kind, "type0");
});

test("셋째 걸음 1(I3): 한 편집의 새 글자 셋이 두 조각에 걸치면 needs 둘·chars 모두(첫 실패에서 멈추지 않는다)", async () => {
  const doc = await embeddedLines(["sans-400", "sans-700"], (show) => `BT 50 700 Td ${show("sans-400", "가나")} ${show("sans-700", "다라")} ET`);
  const model = await modelOf(doc);
  assert.equal(model.lines.length, 1);
  const { result } = await planGlyphs(model, [edit(model, 0, "마나바사")], pageOf(doc));
  const o = result.outcomes[0]!;
  assert.ok(!o.ok && o.reason === "glyph-missing");
  assert.deepEqual(o.needs!.map((n) => n.chars), [["마"], ["바", "사"]]);
  assert.notEqual(o.needs![0]!.slot.key, o.needs![1]!.slot.key);
});

test("셋째 걸음 2: 보유 sans-400 를 고르면 받아짐 — imported·added 1·fontName, 폭이 같아 원점 유지(폰트를 바꿨다 되돌림)", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const { g, result } = await planGlyphs(model, [edit(model, 0, "가나라", { font: choice("sans-400") })], page);
  assert.notEqual(g.model, model);
  assert.deepEqual([...g.added.keys()], ["MPFg1"]);
  const o = result.outcomes[0]!;
  assert.deepEqual(o, { ok: true, unchanged: false, verdict: { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: "본고딕 보통" } });
  const code = g.added.get("MPFg1")!.codeOf.get(gidOf(registeredFont(SANS), "라"))!;
  const m = /\/MPFg1 20 Tf \[<([0-9A-Fa-f]{4})>\] TJ \/(\S+) 20 Tf/.exec(textOf(result.content));
  assert.ok(m !== null);
  assert.equal(parseInt(m[1]!, 16), code);
  assert.equal(`/${m[2]}`.slice(1), model.read.glyphs[0]!.fontName);
});

test("셋째 걸음 3(G3): Type 3 줄에 새 글자 → glyph-type3(needs 없음), 글꼴 선택이 없으면 A 그대로 glyph-missing(needs 없음)", async () => {
  await registerOwned("sans-400");
  const doc = await lineDoc(["BT /T3 10 Tf 100 700 Td (AB) Tj ET"], (c) => {
    const proc = c.register(c.stream("600 0 0 0 600 700 d1 0 0 600 700 re f"));
    return { T3: c.register(c.obj({
      Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000], Resources: {},
      CharProcs: { A: proc, B: proc }, Encoding: { Type: "Encoding", Differences: [65, "A", "B"] }, FirstChar: 65, LastChar: 66, Widths: [600, 600],
    })) };
  });
  const model = await modelOf(doc);
  const page = { slot: (f: LineFont, n: string) => slotOf("a", f, 0, n), names: new Set(["T3"]) };
  const withFont = await planGlyphs(model, [edit(model, 0, "ABC", { font: choice("sans-400") })], page);
  assert.deepEqual(withFont.result.outcomes[0], { ok: false, reason: "glyph-type3" });
  assert.equal(withFont.g.model, model);
  const bare = await planGlyphs(model, [edit(model, 0, "ABC")], page);
  assert.deepEqual(bare.result.outcomes[0], { ok: false, reason: "glyph-missing", char: "C" });
});

test("셋째 걸음 4(G2): 나눔펜글씨에 없는 한자 漢 → font-lacks + char", async () => {
  await registerOwned("pen-400");
  const pen = registeredFont(ownedKey("pen-400"));
  assert.equal([...pen.canon.values()].some((cps) => cps.length === 1 && cps[0] === 0x6f22), false); // 확인하고 쓴다
  const { model, page } = await gana();
  const { result } = await planGlyphs(model, [edit(model, 0, "가나漢", { font: choice("pen-400", "fallback", "나눔펜") })], page);
  assert.deepEqual(result.outcomes[0], { ok: false, reason: "font-lacks", char: "漢" });
});

test("셋째 걸음 5(G1 ⓐ): 글리프 찾기 이음매가 { inked: false, space: false } 면 font-lacks", async () => {
  await registerOwned("sans-400");
  const { model } = await gana();
  const fake: GlyphSource = { key: SANS, glyphFor: () => ({ id: gidOf(registeredFont(SANS), "라"), inked: false, space: false }) };
  const m = { ...model, glyph: { fonts: new Map<never, NewFont>(), source: () => fake } };
  assert.deepEqual(planLineEdit(m, edit(m, 0, "가나라", { font: choice("sans-400") }), relayoutLine), { ok: false, reason: "font-lacks", char: "라" });
});

test("셋째 걸음 5(G1 ⓑ): 덮개 LineFont.ink 가 \"empty\"(저장될 새 조각 — 넣은 뒤 확인) 면 font-lacks", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const e = edit(model, 0, "가나라", { font: choice("sans-400") });
  const { g } = await planGlyphs(model, [e], page);
  assert.equal(planLineEdit(g.model, e, relayoutLine).ok, true);
  const empty = withNewFont(g.model, () => ({ ink: (_u: CodeUnit) => "empty" }));
  assert.deepEqual(planLineEdit(empty, e, relayoutLine), { ok: false, reason: "font-lacks", char: "라" });
  const unknown = withNewFont(g.model, () => ({ ink: (_u: CodeUnit) => null }));
  assert.deepEqual(planLineEdit(unknown, e, relayoutLine), { ok: false, reason: "font-lacks", char: "라" });
});

test("셋째 걸음 6: 폭이 다른 글꼴(serif-400 의 라, 966 대 920)은 다시 놓기 — [shifted, fallback], 원점 유지로 가지 않는다", async () => {
  await registerOwned("serif-400");
  const { model, page } = await gana();
  const { result } = await planGlyphs(model, [edit(model, 0, "가나라", { font: choice("serif-400", "fallback", "본명조 보통") })], page);
  assert.deepEqual(result.outcomes[0], { ok: true, unchanged: false, verdict: { tags: ["shifted", "fallback"], erased: 0, overflow: false, added: 1, fontName: "본명조 보통" } });
  assert.equal(result.plans[0]!.moved !== null, true);
});

test("셋째 걸음 7: 공백 \" \" 은 셋째 걸음으로 가지 않는다(A 의 gap 규칙) — 새 글자 없음, added 없음", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const { g, result } = await planGlyphs(model, [edit(model, 0, "가나 다", { font: choice("sans-400") })], page);
  assert.equal(g.model, model);
  const o = result.outcomes[0]!;
  assert.ok(o.ok);
  assert.equal(o.verdict.added, undefined);
  assert.equal(o.verdict.fontName, undefined);
  assert.equal(o.verdict.tags.includes("imported"), false);
});

test("두 걸음(D11): 같은 쪽 두 편집의 같은 열쇠 새 글자 셋은 조각 하나 — 코드는 원래 글리프 번호 오름차순", async () => {
  await registerOwned("sans-400");
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} ET BT 50 600 Td ${show("sans-400", "마바사")} ET`);
  const model = await modelOf(doc);
  const f = choice("sans-400");
  const { g, result } = await planGlyphs(model, [edit(model, 0, "가나라", { font: f }), edit(model, 1, "마자차", { font: f })], pageOf(doc));
  assert.equal(g.added.size, 1);
  const s = g.added.get("MPFg1")!;
  const ids = ["라", "자", "차"].map((c) => gidOf(registeredFont(SANS), c)).sort((a, b) => a - b);
  assert.deepEqual(s.ids, ids);
  assert.deepEqual(ids.map((id) => s.codeOf.get(id)), [1, 2, 3]);
  assert.deepEqual(result.outcomes.map((o) => (o.ok ? o.verdict.added : null)), [1, 2]);
});

test("두 걸음(D11): 한 편집이 conflict 로 빠져도 판정 길의 조각에는 합집합이 있다(저장 길은 과제 8 이 지킨다)", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const f = choice("sans-400");
  const { g, result } = await planGlyphs(model, [edit(model, 0, "가나라", { font: f }), edit(model, 0, "가나자", { font: f })], page);
  assert.deepEqual(result.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "conflict"]);
  const ids = ["라", "자"].map((c) => gidOf(registeredFont(SANS), c)).sort((a, b) => a - b);
  assert.deepEqual(g.added.get("MPFg1")!.ids, ids);
});

test("살피기(collectGlyphNeeds)는 글꼴 선택이 있는 편집의 글리프만 열쇠마다 모은다", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const c = collectGlyphNeeds(model, [edit(model, 0, "라마다", { font: choice("sans-400") })], page);
  assert.deepEqual(c.ids.get(SANS), ["라", "마"].map((ch) => gidOf(registeredFont(SANS), ch)).sort((a, b) => a - b));
  assert.deepEqual(c.needs.get(0)!.map((n) => n.chars), [["라", "마"]]);
  const none = collectGlyphNeeds(model, [edit(model, 0, "라마다")], page);
  assert.equal(none.ids.size, 0);
});

test("검사 2(G4): 덮개의 ToUnicode 가 라를 마로 읽게 바꾼 가짜 → readback", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const e = edit(model, 0, "가나라", { font: choice("sans-400") });
  const { g } = await planGlyphs(model, [e], page);
  const lie = withNewFont(g.model, (f) => ({ text: (u: CodeUnit) => (f.text(u) === "라" ? "마" : f.text(u)) }));
  assert.deepEqual(planLineEdit(lie, e, relayoutLine), { ok: false, reason: "readback" });
});

test("검사 2(m6): 다른 글자의 글리프를 내는 찾기(대표가 아닌 글자 — 대표로 되읽힘)는 readback, 실제 등록소 찾기는 대표가 아닌 글자를 모른다", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const sans = registeredFont(SANS);
  // 원본 길: 라 를 넣은 덮개 모형
  const { g } = await planGlyphs(model, [edit(model, 0, "가나라", { font: choice("sans-400") })], page);
  const shared: GlyphSource = { key: SANS, glyphFor: (ch) => (ch === "마" ? { id: gidOf(sans, "라"), inked: true, space: false } : registrySource(SANS).glyphFor(ch)) };
  const m = { ...g.model, glyph: { ...g.model.glyph!, source: () => shared } };
  assert.deepEqual(planLineEdit(m, edit(m, 0, "가나마", { font: choice("sans-400") }), relayoutLine), { ok: false, reason: "readback" });
  // 실제 글꼴에서 글리프를 나눠 쓰는 대표가 아닌 글자: 등록소 찾기는 null(그 글자는 font-lacks)
  const raw = fontkit.create(fontBytes("sans-400")) as unknown as { characterSet: number[]; glyphForCodePoint(cp: number): { id: number } };
  const rep = new Map([...sans.canon].filter(([, cps]) => cps.length === 1).map(([id, cps]) => [id, cps[0]!] as const));
  const nonRep = raw.characterSet.find((cp) => { const id = raw.glyphForCodePoint(cp).id; return id > 0 && rep.has(id) && rep.get(id) !== cp; });
  assert.ok(nonRep !== undefined);
  assert.equal(registrySource(SANS).glyphFor(String.fromCodePoint(nonRep)), null);
});

test("검사 3(G5): 저장 이름 MPFg1 을 같은 참조 번호를 가진 다른 열쇠의 옆 문서 폰트로 풀면 verify, 덮개 id 는 원본 폰트 id 와 겹치지 않는다", async () => {
  await registerOwned("sans-400", "pen-400");
  const { model, page } = await gana();
  const e = edit(model, 0, "가나라", { font: choice("sans-400") });
  const { g } = await planGlyphs(model, [e], page);
  const ours = g.model.glyph!.fonts.get(SANS)!.font;
  assert.ok(ours.id.startsWith(`glyph:${SANS}:`));
  assert.equal(model.read.glyphs.some((x) => x.font.id === ours.id), false);
  const pen = registeredFont(ownedKey("pen-400"));
  const other = await glyphSubset(pen, [gidOf(pen, "라")]);
  assert.equal(other.fontRef.tag, g.added.get("MPFg1")!.fontRef.tag);
  const res = await overlayResources(model.deps.res, new Map([["MPFg1", other]]), nodeCMaps);
  const swapped = { ...g.model, deps: { ...g.model.deps, res } };
  const { applyLineEdits } = await import("./line-apply.ts");
  assert.deepEqual(applyLineEdits(swapped, [e], relayoutLine).outcomes[0], { ok: false, reason: "verify" });
});

test("서식과 함께: 굵게·색·크기 서식이 걸린 줄의 새 글자도 서식 단계가 덮는다(⑦ 합성 대조 통과)", async () => {
  await registerOwned("sans-400");
  for (const format of [{ bold: true as const }, { color: "#ff0000" }, { scale: 1.5 }]) {
    const { model, page } = await gana();
    const { result } = await planGlyphs(model, [edit(model, 0, "가나라", { font: choice("sans-400"), format })], page);
    const o = result.outcomes[0]!;
    assert.ok(o.ok, `${JSON.stringify(format)}: ${JSON.stringify(o)}`);
    assert.equal(o.verdict.added, 1);
    assert.ok(o.verdict.tags.includes("imported"));
    const text = textOf(result.content);
    if (format.scale !== undefined) assert.match(text, /\/MPFg1 30 Tf/);
    else assert.match(text, /\/MPFg1 20 Tf/);
  }
});


test("서식과 함께(굵게 — 수정 1 I1): 새 Tf 바로 뒤와 되돌림 Tf 바로 뒤에 서식의 w 를 다시 적는다(값은 줄 앞부분의 w 에서 읽는다)", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  // 원점 유지: 줄 끝 글자를 새 글자로(되돌림 뒤에 찍을 글자가 없다)
  const end = await planGlyphs(model, [edit(model, 0, "가나라", { font: choice("sans-400"), format: { bold: true } })], page);
  assert.ok(end.result.outcomes[0]!.ok);
  const t1 = textOf(end.result.content);
  const w = /(\S+) w /.exec(t1)![1]!;
  assert.match(t1, new RegExp(`/MPFg1 20 Tf ${w.replace(".", "\\.")} w \\[<[0-9A-Fa-f]{4}>\\] TJ`));
  // 다시 놓기: 새 글자가 줄 가운데 — 되돌림 Tf 뒤 남은 글자 앞에도 w
  const mid = await planGlyphs(model, [edit(model, 0, "가라나다", { font: choice("sans-400"), format: { bold: true } })], page);
  assert.ok(mid.result.outcomes[0]!.ok, JSON.stringify(mid.result.outcomes[0]));
  const t2 = textOf(mid.result.content);
  const w2 = /(\S+) w /.exec(t2)![1]!.replace(".", "\\.");
  const back = model.read.glyphs[0]!.fontName!;
  assert.match(t2, new RegExp(`/MPFg1 20 Tf ${w2} w \\[<[0-9A-Fa-f]{4}>\\] TJ /${back} 20 Tf ${w2} w <[0-9A-Fa-f]+> Tj`));
});

test("needs(수정 1 m4): 판정의 글자가 needs 에 없으면(Type 3 바탕이 먼저 걸림) 다른 조각의 needs 를 달지 않는다", async () => {
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td /T3 20 Tf (AB) Tj ${show("sans-400", "가나")} ET`, (pdf) => {
    const c = pdf.context;
    const proc = c.register(c.stream("600 0 0 0 600 700 d1 0 0 600 700 re f"));
    return { T3: c.register(c.obj({
      Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000], Resources: {},
      CharProcs: { A: proc, B: proc }, Encoding: { Type: "Encoding", Differences: [65, "A", "B"] }, FirstChar: 65, LastChar: 66, Widths: [600, 600],
    })) };
  });
  const model = await modelOf(doc);
  assert.equal(model.lines.length, 1);
  const { result } = await planGlyphs(model, [edit(model, 0, "ACB가다")], pageOf(doc));
  const o = result.outcomes[0]!;
  assert.ok(!o.ok && o.reason === "glyph-missing" && o.char === "C", JSON.stringify(o));
  assert.equal(o.needs, undefined);
});

test("과제 11 수정 2(I2): 살피기는 셋째 걸음으로 새 글자를 넣을 바탕 조각들(slots — 조각마다 그 글자)을 함께 낸다. 글꼴 선택이 없으면 비어 있다", async () => {
  await registerOwned("sans-400");
  const doc = await embeddedLines(["sans-400", "sans-700"], (show) => `BT 50 700 Td ${show("sans-400", "가나")} ${show("sans-700", "다라")} ET`);
  const model = await modelOf(doc);
  const page = pageOf(doc);
  const a = model.read.glyphs[0]!, b = model.read.glyphs[2]!;
  const keyA = page.slot(a.font, a.fontName!).key, keyB = page.slot(b.font, b.fontName!).key;
  assert.notEqual(keyA, keyB);
  const font = choice("sans-400");
  const only = (text: string) => collectGlyphNeeds(model, [edit(model, 0, text, { font })], page).slots.get(0)?.map((n) => [n.slot.key, n.chars]);
  assert.deepEqual(only("마나다라"), [[keyA, ["마"]]], "조각 A 의 글자만 바꿈");
  assert.deepEqual(only("가나다사"), [[keyB, ["사"]]], "조각 B 의 글자만 바꿈");
  assert.deepEqual(only("마나다사"), [[keyA, ["마"]], [keyB, ["사"]]]);
  assert.equal(collectGlyphNeeds(model, [edit(model, 0, "마나다라")], page).slots.size, 0, "글꼴 선택 없음");
  assert.equal(collectGlyphNeeds(model, [edit(model, 0, "가나다라", { font })], page).slots.size, 0, "새 글자 없음");
});

test("5단계 D 과제 9: 문단 항목(key = 첫 줄)의 없는 글자가 needs.get(key) 에 조각별로 모이고, font 를 주면 ids 에 그 글자의 글리프 번호가 모인다", async () => {
  await registerOwned("sans-400");
  const { model, page } = await gana();
  const base = model.read.glyphs[0]!, lineGlyphs = model.read.glyphs.slice(0, 3);
  const entry = { key: 7, chars: [{ base, char: "라" }, { base, char: "마" }, { base, char: "가" }], lineGlyphs };
  const plain = collectGlyphNeeds(model, [], page, undefined, [entry]);
  assert.deepEqual(plain.needs.get(7)!.map((n) => n.chars), [["라", "마"]]);
  assert.equal(plain.ids.size, 0);
  const chosen = collectGlyphNeeds(model, [], page, undefined, [{ ...entry, font: choice("sans-400") }]);
  assert.deepEqual(chosen.ids.get(SANS), ["라", "마"].map((ch) => gidOf(registeredFont(SANS), ch)).sort((a, b) => a - b));
  assert.deepEqual(chosen.slots.get(7)!.map((n) => n.chars), [["라", "마"]]);
});
