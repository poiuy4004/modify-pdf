// 4단계 C 과제 9: 찾아 바꾸기의 글꼴 지도(line-replace 의 fonts — D23). 보유 글꼴 부분 집합으로 찍은 실제 문서를 세션에 열고 묻는다.
//  - glyph-missing 곳은 needs 를 싣는다(D20 — 화면의 둘째 걸음이 조각을 고른다).
//  - fonts 가 그 곳 줄의 새 글자 조각을 모두 같은 글꼴로 풀면 편집에 font 를 담아 다른 편집과 함께 계산하고(갈래 = 가장 약한 것), 조각마다 다르면 glyph-missing 그대로.
//  - 받아진 곳의 changes 편집에 font 가 실린다(정규형 — 판정에 added 가 있을 때만).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, MALFORMED_REQUEST_TEXT } from "./session.ts";
import type { EngineRequest, EngineResponse, LineEditInput, LineReplaceResult } from "./protocol.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import { ownedKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { FontKey } from "../core/objects.ts";
import { embeddedLines } from "./test-support/glyph-plan-docs.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";

const pick = (k: FontKey, tag: LineFontChoice["tag"], name: string): LineFontChoice => ({ key: ownedKey(k), tag, name });
const SANS = pick("sans-400", "imported", "본고딕 보통");

async function opened(body: Parameters<typeof embeddedLines>[1], keys: readonly FontKey[] = ["sans-400"]) {
  const doc = await embeddedLines(keys, body);
  const s = createSession({ now: () => new Date(0), loadCMap: nodeCMaps });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: (await doc.save({ useObjectStreams: false })).slice().buffer })).ok, true);
  const fonts = (["sans-400", "sans-700", "serif-400", "pen-400"] as const).map((k) => ({ key: ownedKey(k), bytes: fontBytes(k).slice() }));
  assert.equal((await ask({ type: "font-register", fonts })).ok, true);
  const replace = async (b: Record<string, unknown>): Promise<LineReplaceResult> => {
    const r = await ask({ type: "line-replace", sourceId: "a", index: 0, rotation: 0, edits: [], judge: true, ...b });
    assert.equal(r.ok, true, JSON.stringify(r));
    return (r as unknown as { result: LineReplaceResult }).result;
  };
  return { ask, replace };
}

/** "가나다"·"가나" 두 줄(sans-400 한 조각) */
const twoLines = (show: (k: FontKey, t: string) => string) => `BT 50 700 Td ${show("sans-400", "가나다")} ET BT 50 600 Td ${show("sans-400", "가나")} ET`;

const needsOf = (r: LineReplaceResult): readonly GlyphNeed[] => {
  const o = r.places[0]!.outcome!;
  assert.ok(!o.ok && o.reason === "glyph-missing", JSON.stringify(o));
  return (o as { needs?: readonly GlyphNeed[] }).needs!;
};

test("glyph-missing 곳은 needs 를 싣는다 — 조각 하나·글자 [라], 바뀐 줄 없음", async () => {
  const { replace } = await opened(twoLines);
  const r = await replace({ query: "나", replacement: "라" });
  assert.equal(r.places.length, 2);
  for (const p of r.places) {
    const o = p.outcome!;
    assert.ok(!o.ok && o.reason === "glyph-missing" && o.char === "라");
    assert.deepEqual((o as { needs?: readonly GlyphNeed[] }).needs!.map((n) => n.chars), [["라"]]);
  }
  assert.equal(needsOf(r)[0]!.slot.kind, "type0");
  assert.deepEqual(r.changes, []);
});

test("fonts 가 조각을 풀면 곳마다 받아지고 changes 편집에 font 가 실린다(두 줄 함께 계산)", async () => {
  const { replace } = await opened(twoLines);
  const slot = needsOf(await replace({ query: "나", replacement: "라" }))[0]!.slot.key;
  const r = await replace({ query: "나", replacement: "라", fonts: { [slot]: SANS } });
  const verdict = { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: "본고딕 보통" };
  assert.deepEqual(r.places.map((p) => p.outcome), [{ ok: true, verdict }, { ok: true, verdict }]);
  assert.deepEqual(r.changes!.map((c) => [c.line, c.edit?.text, c.edit?.font, c.edit?.verdict]), [[0, "가라다", SANS, verdict], [1, "가라", SANS, verdict]]);
  // 갈래는 지도의 것 그대로(대체)
  const serif = pick("serif-400", "fallback", "본명조 보통");
  const f = await replace({ query: "나", replacement: "라", fonts: { [slot]: serif } });
  assert.deepEqual(f.changes!.map((c) => c.edit?.font), [serif, serif]);
  assert.ok(f.places.every((p) => p.outcome?.ok === true && p.outcome.verdict.tags.includes("fallback")));
  // 지도에 그 조각이 없으면 그대로 glyph-missing
  const other = await replace({ query: "나", replacement: "라", fonts: { "a:999 0": SANS } });
  assert.equal(needsOf(other).length, 1);
});

test("한 줄의 조각들이 서로 다른 글꼴이면 glyph-missing 그대로, 같은 글꼴이면 받아지고 갈래는 가장 약한 것", async () => {
  const { replace } = await opened((show) => `BT 50 700 Td ${show("sans-400", "가나")} ${show("sans-700", "다라")} ET`, ["sans-400", "sans-700"]);
  const first = await replace({ query: "가나다라", replacement: "마나바사" });
  const needs = needsOf(first);
  assert.deepEqual(needs.map((n) => n.chars), [["마"], ["바", "사"]]);
  const [s1, s2] = needs.map((n) => n.slot.key) as [string, string];
  const apart = await replace({ query: "가나다라", replacement: "마나바사", fonts: { [s1]: SANS, [s2]: pick("sans-700", "imported", "본고딕 굵게") } });
  assert.equal(needsOf(apart).length, 2);
  assert.deepEqual(apart.changes, []);
  const together = await replace({ query: "가나다라", replacement: "마나바사", fonts: { [s1]: SANS, [s2]: { ...SANS, tag: "same-name" } } });
  const o = together.places[0]!.outcome!;
  assert.ok(o.ok, JSON.stringify(o));
  assert.ok(o.verdict.tags.includes("same-name") && !o.verdict.tags.includes("imported"));
  assert.deepEqual(together.changes![0]!.edit!.font, { ...SANS, tag: "same-name" });
  // 같은 열쇠라도 이름이 다르면 다른 선택이다
  const named = await replace({ query: "가나다라", replacement: "마나바사", fonts: { [s1]: SANS, [s2]: { ...SANS, name: "다른 이름" } } });
  assert.equal(needsOf(named).length, 2);
});

test("고른 글꼴에 없는 글자는 font-lacks — 다른 편집과 상관없는 거절이고 기존 편집은 그대로", async () => {
  const { replace } = await opened(twoLines);
  const slot = needsOf(await replace({ query: "나", replacement: "漢" }))[0]!.slot.key;
  const r = await replace({ query: "나", replacement: "漢", fonts: { [slot]: pick("pen-400", "fallback", "나눔손글씨 펜") } });
  assert.deepEqual(r.places.map((p) => p.outcome), [{ ok: false, reason: "font-lacks", char: "漢" }, { ok: false, reason: "font-lacks", char: "漢" }]);
  assert.deepEqual(r.changes, []);
});

test("기존 편집의 글꼴 선택은 그 조각들의 새 글자에 이어 쓴다 — 지도가 없어도 받아진다", async () => {
  const { replace } = await opened(twoLines);
  const slot = needsOf(await replace({ query: "나", replacement: "라" }))[0]!.slot.key;
  const first = await replace({ query: "나", replacement: "라", fonts: { [slot]: SANS } });
  const held: LineEditInput[] = first.changes!.map((c) => ({ line: c.line, print: c.edit!.print, text: c.edit!.text, font: c.edit!.font! }));
  const r = await replace({ query: "가", replacement: "다", edits: held });
  assert.ok(r.places.every((p) => p.outcome?.ok === true), JSON.stringify(r.places));
  assert.deepEqual(r.changes!.map((c) => [c.edit?.text, c.edit?.font]), [["다라다", SANS], ["다라", SANS]]);
  // 바꾼 뒤 새 글자가 사라지면 글꼴 선택도 뗀다(정규형)
  const gone = await replace({ query: "라", replacement: "나", edits: held });
  assert.deepEqual(gone.changes!.map((c) => [c.line, c.edit]), [[0, null], [1, null]]);
});

test("fonts 모양이 틀리면 MALFORMED(값은 글꼴 선택, 열쇠는 문자열)", async () => {
  const { ask } = await opened(twoLines);
  for (const fonts of [3, "x", [SANS], { s: { ...SANS, tag: "x" } }, { s: { ...SANS, extra: 1 } }, { s: "owned:sans-400" }]) {
    const r = await ask({ type: "line-replace", sourceId: "a", index: 0, rotation: 0, edits: [], judge: true, query: "나", replacement: "라", fonts });
    assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(fonts));
  }
});

test("첫 요청부터 fonts 로 묻어도 찍힌 글자 집합을 다 만든 뒤 조각을 푼다 — 다른 조각에 이미 찍힌 글자는 조각으로 세지 않는다", async () => {
  // 세션의 첫 바꾸기 요청: 가→마(sans-400 조각에 없음), 다→라(sans-700 조각에 찍혀 있음 — 새 글자가 아니다). 지도는 sans-400 조각만
  const body = (show: (k: FontKey, t: string) => string) => `BT 50 700 Td ${show("sans-400", "가나")} ${show("sans-700", "다라")} ET`;
  const probe = await opened(body, ["sans-400", "sans-700"]);
  const s1 = needsOf(await probe.replace({ query: "가나다라", replacement: "마나라라" }))[0]!.slot.key;
  const { replace } = await opened(body, ["sans-400", "sans-700"]);
  const r = await replace({ query: "가나다라", replacement: "마나라라", fonts: { [s1]: SANS } });
  assert.ok(r.places[0]!.outcome?.ok === true, JSON.stringify(r.places[0]!.outcome));
  assert.deepEqual(r.changes![0]!.edit!.font, SANS);
});

test("수정 1 m1: 기존 편집이 새 글자를 넣던 조각은 그 편집의 선택이 지도보다 먼저 — 사용자가 고른 글꼴을 말없이 바꾸지 않는다", async () => {
  const { replace } = await opened(twoLines);
  const slot = needsOf(await replace({ query: "나", replacement: "라" }))[0]!.slot.key;
  const first = await replace({ query: "나", replacement: "라", fonts: { [slot]: SANS } });
  const held: LineEditInput[] = first.changes!.map((c) => ({ line: c.line, print: c.edit!.print, text: c.edit!.text, font: c.edit!.font! }));
  const serif = pick("serif-400", "fallback", "본명조 보통");
  const r = await replace({ query: "가", replacement: "마", edits: held, fonts: { [slot]: serif } });
  assert.deepEqual(r.changes!.map((c) => [c.edit?.text, c.edit?.font]), [["마라다", SANS], ["마라", SANS]]);
});
