// 5단계 B3 과제 15: 확인 창 「남을 곳」 절의 보일 값 — 셈·쪽 번호만(말·글은 어디에도 없다 — GC29), 토글의 켜짐·잠김(D13), "켜면" 셈(D15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_REMNANTS, EMPTY_SCRUB_COUNTS, type RemnantReport } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { remnantView, type RemnantView } from "./redact-remnants-view.ts";

const PAGES = { order: ["a", "b", "c", "d", "e", "f", "g"], marked: ["a"], full: [] };
/** 찾을 말이 있는 보고(말 0 의 줄은 redact-remnants-terms.test.ts — 최종 고침 I-2) */
const report = (over: Partial<RemnantReport>): RemnantReport => ({ ...EMPTY_REMNANTS, terms: 1, ...over });
const src = (hits: number, limited = false, unreadable = 0) => ({ hits, limited, unreadable });
const sources = (over: Partial<Record<keyof RemnantReport["sources"], ReturnType<typeof src>>>) => ({ ...EMPTY_REMNANTS.sources, ...over });
const hits = (page: string, n: number) => ({ page, rects: [[0, 0, 10, 10] as const], hits: n, capped: 0, unplaced: 0 });
const view = (r: RemnantReport, current = NO_SCRUBS, chosen = NO_SCRUB_CHOICE) => remnantView(r, current, chosen, PAGES);
const allText = (v: RemnantView): string => JSON.stringify(v);
const group = (v: RemnantView, title: string) => v.groups.find((g) => g.title === title);

test("빈 보고(찾을 말은 있음) → empty 참, 묶음·단추 없음", () => {
  const v = view(report({}));
  assert.equal(v.empty, true);
  assert.deepEqual(v.groups, []);
  assert.deepEqual(v.misses, []);
});

test("쪽 글 hits → [그곳도 가리기 표시](mark text), 다른 쪽·같은 쪽 영역 밖을 나눠 셈·쪽 번호만", () => {
  const v = view(report({ text: [hits("a", 1), hits("b", 1), hits("e", 2)], images: [hits("d", 1)] }));
  const g = group(v, "쪽의 글·그림")!;
  assert.deepEqual(g.actions, [{ kind: "mark", which: "text" }, { kind: "mark", which: "images" }]);
  assert.deepEqual(g.lines, ["다른 쪽의 같은 글 3곳(2·5쪽)", "같은 쪽 영역 밖의 같은 글 1곳(1쪽)", "같은 그림의 다른 그리기 1곳(4쪽)"]);
  assert.equal(v.empty, false);
});

test("current.docInfo 참 → 그 묶음 on·locked 참, chosen 만 참 → on 참·locked 거짓", () => {
  const r = report({ sources: sources({ info: src(2), xmp: src(1) }) });
  const locked = group(view(r, { ...NO_SCRUBS, docInfo: true }), "문서 정보·XMP")!;
  assert.deepEqual([locked.on, locked.locked], [true, true]);
  assert.deepEqual(locked.lines[0], "문서 정보 2곳·XMP 1곳");
  const picked = group(view(r, NO_SCRUBS, { ...NO_SCRUB_CHOICE, docInfo: true }), "문서 정보·XMP")!;
  assert.deepEqual([picked.on, picked.locked], [true, false]);
  const off = group(view(r), "문서 정보·XMP")!;
  assert.deepEqual([off.on, off.locked, off.actions], [false, false, [{ kind: "toggle", scrub: "docInfo" }]]);
});

test("직접 쓴 메모 줄: 쪽 번호와 함께, 단추 없음 — hits 0 이면 줄이 없다", () => {
  const v = view(report({ notes: { hits: 2, pages: ["c", "g"] } }));
  const g = group(v, "쪽의 글·그림")!;
  assert.deepEqual(g.lines, ["직접 쓴 메모에 남음 2개(3·7쪽) — [찾은 것 지우기]는 직접 쓴 메모를 지우지 않습니다. 메모를 고치거나 지워 주세요"]);
  assert.deepEqual(g.actions, []);
  assert.equal(view(report({ notes: { hits: 0, pages: [] } })).empty, true);
});

test("꺼진 토글에도 '켜면' 줄이 scrubsIf 의 셈으로, 셈이 0 인 토글은 그 줄이 없다", () => {
  const found = { ...EMPTY_SCRUB_COUNTS, annotsRemoved: 1, fieldsEmptied: 1 };
  const r = report({ sources: sources({ annot: src(1), field: src(1), outline: src(2), dest: src(1), alt: src(1) }), scrubsIf: { ...EMPTY_REMNANTS.scrubsIf, found } });
  const g = group(view(r), "주석·양식 값·책갈피·목적지 이름·쪽 레이블·레이어 이름")!;
  assert.deepEqual(g.lines, [
    "주석 1곳·양식 값 1곳·책갈피 2곳·목적지 이름 1곳",
    "목적지 이름을 바꾸면 다른 파일·주소에서 이 이름으로 가는 링크는 작동하지 않습니다",
    "켜면: 주석·양식 칸에서 걸린 곳 2곳을 지웁니다 — 그 가운데 주석 1개는 통째로 빼고, 양식 칸 1개는 값을 비웁니다(칸은 남고 비어 보입니다)",
  ]);
  const alt = group(view(r), "읽기용 대체 글")!;
  assert.deepEqual(alt.lines, ["구조 대체 글 1곳"]);
});

test("첨부만 있으면 [첨부 파일 모두 빼기], JS 만 있으면 단추 없음, 하한이면 'n개 이상'", () => {
  const a = group(view(report({ attachments: 2 })), "첨부 파일·JavaScript")!;
  assert.deepEqual(a.actions, [{ kind: "toggle", scrub: "attachments" }]);
  assert.deepEqual(a.lines, ["첨부 파일 2개가 있습니다(내용은 찾지 않았습니다)"]);
  const js = group(view(report({ scripts: 1 })), "첨부 파일·JavaScript")!;
  assert.deepEqual(js.actions, []);
  assert.deepEqual(js.lines, ["문서 JavaScript 가 있습니다(내용은 찾지 않았습니다)"]);
  const low = group(view(report({ attachments: 2, attachLimited: true })), "첨부 파일·JavaScript")!;
  assert.deepEqual(low.lines, ["첨부 파일 2개 이상이 있습니다(내용은 찾지 않았습니다)"]);
});

test("찾지 못한 곳은 셈으로 보인다(misses) — 토글 없음", () => {
  const v = view(report({
    imageDrawsUnlocated: 1, unreadPages: 2, unmapped: 4, termsDropped: 12, altKept: 1,
    text: [{ ...hits("b", 3), capped: 1, unplaced: 1 }],
    sources: sources({ outline: src(5, true), xmp: src(0, false, 1) }), externalDests: src(1, true),
  }));
  assert.deepEqual(v.misses, [
    "자리를 정하지 못한 그리기 1곳 — 그 쪽에서 직접 가려 주세요",
    "자리를 정하지 못한 같은 글 1곳(2쪽) — 그 쪽에서 직접 가려 주세요",
    "쪽마다 둘 수 있는 영역 수를 넘어 표시하지 못한 곳 1곳(2쪽) — 그 쪽에서 직접 가려 주세요",
    "읽지 못한 쪽 2쪽 — 그 쪽의 글은 찾지 못했습니다",
    "글이 없는 글자 4개는 찾을 말이 되지 못했습니다",
    "말이 많아 찾지 않은 말 12개가 있습니다",
    "다 훑지 못한 출처(한도에 걸림): 책갈피",
    "읽지 못한 출처: XMP 1개 — 그 안의 글은 찾지 못했습니다",
    "폼 안의 대체 글 1곳은 지우지 못합니다",
    "다른 파일로 가는 링크의 목적지 이름 1곳 이상 — 바꾸지 않으므로 남습니다",
  ]);
  assert.ok(group(v, "주석·양식 값·책갈피·목적지 이름·쪽 레이블·레이어 이름")!.lines[0]!.startsWith("책갈피 5곳 이상"));
});

test("보기의 어떤 글에도 termList 의 말이 들지 않고, 수는 자리 구분(1,234)", () => {
  const r = report({
    termList: ["kim7731"], text: [hits("b", 1234)], notes: { hits: 1, pages: ["b"] }, attachments: 1, scripts: 1,
    sources: sources({ info: src(1), alt: src(1), annot: src(1) }), unreadPages: 1, termsDropped: 1,
  });
  const v = view(r, { ...NO_SCRUBS, found: true }, { ...NO_SCRUB_CHOICE, docInfo: true });
  assert.ok(!allText(v).includes("kim7731"));
  assert.equal(group(v, "쪽의 글·그림")!.lines[0], "다른 쪽의 같은 글 1,234곳(2쪽)");
});
