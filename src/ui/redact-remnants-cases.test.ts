// 5단계 B3 과제 15 고침 1(검토 M1·M2·M5·M6·I1): 남을 곳 절의 가장자리 경우 — 잠김·켜 둔 토글은 걸린 곳이 없어도 보이고,
// 사각형이 없거나 상한에 찬 쪽만이면 표시 단추가 없고, 쪽 번호 목록은 10쪽까지, 직접 가릴 곳에는 쪽 번호.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_REMNANTS, EMPTY_SCRUB_COUNTS, type RemnantReport } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { remnantView } from "./redact-remnants-view.ts";

const order = Array.from({ length: 15 }, (_, i) => `p${i + 1}`);
const at = (full: string[] = []) => ({ order, marked: [], full });
/** 찾을 말이 있는 보고(말 0 의 줄은 redact-remnants-terms.test.ts — 최종 고침 I-2) */
const report = (over: Partial<RemnantReport>): RemnantReport => ({ ...EMPTY_REMNANTS, terms: 1, ...over });
const hits = (page: string, rects: number, extra: Partial<{ capped: number; unplaced: number }> = {}) =>
  ({ page, rects: Array.from({ length: rects }, () => [0, 0, 10, 10] as const), hits: 1 + (extra.capped ?? 0) + (extra.unplaced ?? 0), capped: 0, unplaced: 0, ...extra });

test("잠긴 토글은 걸린 곳이 없어도 켜진 채·잠긴 채 보인다(D13)", () => {
  const v = remnantView(report({}), { ...NO_SCRUBS, altText: true }, NO_SCRUB_CHOICE, at());
  assert.deepEqual(v.groups.map((g) => [g.title, g.on, g.locked, g.actions]), [["읽기용 대체 글", true, true, [{ kind: "toggle", scrub: "altText" }]]]);
  assert.equal(v.empty, false);
});

test("이번에 켜 둔 토글은 다시 계산 뒤 걸린 곳이 0 이어도 보여 끌 수 있다(고침 1 I1), 켜졌으면 '적용하면'", () => {
  const r = report({ scrubsIf: { ...EMPTY_REMNANTS.scrubsIf, docInfo: { ...EMPTY_SCRUB_COUNTS, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, info: 4 } } } });
  const v = remnantView(r, NO_SCRUBS, { ...NO_SCRUB_CHOICE, docInfo: true }, at());
  assert.deepEqual(v.groups.map((g) => [g.title, g.on, g.locked, g.lines]), [["문서 정보·XMP", true, false, ["적용하면: 문서 정보 항목 4개를 지웁니다(제목·지은이·주제·키워드는 늘 지움)"]]]);
  assert.deepEqual(remnantView(r, NO_SCRUBS, NO_SCRUB_CHOICE, at()).groups, [], "걸린 곳이 없고 켜지 않았으면 숨긴다");
});

test("사각형이 없는 걸림에는 표시 단추가 없다(글·그림 각각)", () => {
  const v = remnantView(report({ text: [hits("p2", 1)], images: [hits("p3", 0, { unplaced: 0 })] }), NO_SCRUBS, NO_SCRUB_CHOICE, at());
  assert.deepEqual(v.groups[0]!.actions, [{ kind: "mark", which: "text" }]);
  const img = remnantView(report({ images: [hits("p3", 1)] }), NO_SCRUBS, NO_SCRUB_CHOICE, at());
  assert.deepEqual(img.groups[0]!.actions, [{ kind: "mark", which: "images" }]);
});

test("사각형이 있는 쪽이 모두 영역 상한에 찼으면 단추 대신 그 사실 줄(고침 1 M2), 한 쪽이라도 남으면 단추", () => {
  const full = remnantView(report({ text: [hits("p2", 1)], images: [hits("p3", 1)] }), NO_SCRUBS, NO_SCRUB_CHOICE, at(["p2", "p3"]));
  assert.deepEqual(full.groups[0]!.actions, []);
  assert.ok(full.groups[0]!.lines.includes("2·3쪽은 둘 수 있는 가리기 영역 수가 차서 더 표시하지 못합니다 — 그 쪽에서 직접 가려 주세요"), "쪽 번호(미뤄 둔 T15 N2)");
  const some = remnantView(report({ text: [hits("p2", 1), hits("p4", 1)] }), NO_SCRUBS, NO_SCRUB_CHOICE, at(["p2"]));
  assert.deepEqual(some.groups[0]!.actions, [{ kind: "mark", which: "text" }]);
  assert.equal(some.groups[0]!.lines.length, 1);
});

test("쪽 번호 목록은 10쪽까지 + '외 n쪽'(고침 1 M5)", () => {
  const v = remnantView(report({ text: order.map((p) => hits(p, 1)) }), NO_SCRUBS, NO_SCRUB_CHOICE, at());
  assert.equal(v.groups[0]!.lines[0], "다른 쪽의 같은 글 15곳(1·2·3·4·5·6·7·8·9·10쪽 외 5쪽)");
});

test("자리를 정하지 못한 글·상한에 걸린 곳에는 그 갈래가 있는 쪽 번호만(고침 1 M6)", () => {
  const v = remnantView(report({ text: [hits("p5", 1, { unplaced: 2 }), hits("p2", 1, { capped: 1 }), hits("p9", 1)] }), NO_SCRUBS, NO_SCRUB_CHOICE, at());
  assert.deepEqual(v.misses, [
    "자리를 정하지 못한 같은 글 2곳(5쪽) — 그 쪽에서 직접 가려 주세요",
    "쪽마다 둘 수 있는 영역 수를 넘어 표시하지 못한 곳 1곳(2쪽) — 그 쪽에서 직접 가려 주세요",
  ]);
});
