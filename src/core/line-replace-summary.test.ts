// 4단계 B 과제 9: [모두 바꾸기] 요약의 셈(계획 D16)과 엔진 바뀜의 줄 단위 병합(과제 7 수정 1 의 changes 계약).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { isLineEdit, putLineEdit, type LineEdit, type LineVerdict } from "./line-edits.ts";
import {
  mergeChanges, replaceChanges, summarizeReplace, type ReplaceChangeShape, type ReplaceOutcomeShape, type ReplacePageInput, type ReplaceResultShape,
} from "./line-replace-summary.ts";
import type { PageBlock } from "./line-info.ts";

const V = (tags: LineVerdict["tags"] = []): LineVerdict => ({ tags, erased: tags.includes("erased") ? 1 : 0, overflow: false });
const P = (n: number) => `${n}`.padStart(16, "0");
const ok = (tags: LineVerdict["tags"] = []): ReplaceOutcomeShape => ({ ok: true, verdict: V(tags) });
const no = (reason: Extract<ReplaceOutcomeShape, { ok: false }>["reason"]): ReplaceOutcomeShape => ({ ok: false, reason });
const place = (line: number, outcome?: ReplaceOutcomeShape) => ({ line, ...(outcome === undefined ? {} : { outcome }) });
const result = (places: ReturnType<typeof place>[], changes: ReplaceChangeShape[] | null = null, truncated = false): ReplaceResultShape =>
  ({ places, changes, block: null, truncated });
const page = (id: string, screen: number, r: ReplaceResultShape, dropped?: number): ReplacePageInput =>
  ({ page: id, screen, result: r, ...(dropped === undefined ? {} : { dropped }) });
const edit = (line: number, text: string, verdict = V(), format?: { color: `#${string}` }): LineEdit =>
  ({ line, print: P(line), text, verdict, ...(format === undefined ? {} : { format }) });
const change = (line: number, text: string, verdict = V()): ReplaceChangeShape => ({ line, edit: { line, print: P(line), text, verdict } });

test("곳 단위 셈과 갈래 고르기(shifted > erased, 굵게는 셈에서 뺀다)", () => {
  const s = summarizeReplace([
    page("a:0", 6, result([
      place(0, ok()), place(0, ok()), // 한 줄 두 곳 — 곳마다 센다
      place(1, ok(["erased", "shifted"])), place(2, ok(["erased"])), place(3, ok(["bold"])),
      place(4, no("glyph-missing")),
    ], [0, 1, 2, 3].map((n) => change(n, "바뀐 글")))),
    page("a:1", 4, result([place(0, { ok: false, reason: "blocked", block: "vertical" }), place(1, no("conflict")), place(2, no("tab-break")), place(3)])),
  ]);
  assert.equal(s.screenTotal, 10);
  assert.equal(s.accepted, 5);
  assert.deepEqual(s.buckets, { kept: 3, shifted: 1, erased: 1, same: 0, font: 1, blocked: 1, "duplicate-page": 0, unreadable: 0, "no-text": 0, conflict: 1, limit: 0, refused: 2, unseen: 0, imported: 0, "same-name": 0, fallback: 0 });
  assert.equal(s.extra, 0);
  assert.equal(s.truncated, false);
  assert.equal(s.dropped, 0);
  assert.equal(s.unreadPages, 0);
  assert.equal(s.redacted, false);
});

test("바꿔도 글이 같은 곳(바뀜에 그 줄이 없다)은 same — M 에 넣지 않는다, 다시 묶기로 빠진 줄(lost)은 함께 고칠 수 없음(수정 1 m1)", () => {
  const s = summarizeReplace([
    { ...page("a:0", 4, result([place(0, ok()), place(1, ok()), place(2, ok()), place(2, ok())], [change(0, "x"), change(2, "y")])), lost: [2] },
  ]);
  assert.equal(s.accepted, 1);
  assert.deepEqual([s.buckets.kept, s.buckets.same, s.buckets.conflict], [1, 1, 2]);
});

const blockedBy = (block: PageBlock): ReplaceResultShape => ({ places: [], changes: null, block, truncated: false });

test("쪽 수준 까닭이 있는 쪽의 화면 일치는 모두 그 까닭의 칸 — 그 밖이 아니다(수정 1 m2, 수정 2 Minor 1 — 까닭별), 읽지 못한 쪽 수를 싣는다(I1)", () => {
  const s = summarizeReplace([
    page("a:0", 3, blockedBy("duplicate-page")), page("a:1", 1, result([place(0, ok())], [change(0, "x")])),
    page("a:2", 2, blockedBy("unreadable")), page("a:3", 5, blockedBy("no-text")),
  ], 2);
  assert.deepEqual([s.buckets["duplicate-page"], s.buckets.unreadable, s.buckets["no-text"]], [3, 2, 5]);
  assert.deepEqual([s.buckets.unseen, s.accepted, s.screenTotal], [0, 1, 11]);
  assert.equal(s.unreadPages, 2);
});

test("합 불변식(수정 2 Minor 2): 곳마다 정확히 한 칸 — 칸의 합 = N + extra (막힌 쪽·same·lost·거절·꼴 틀림·화면>엔진·엔진>화면·잘림을 섞어)", () => {
  const bad = { line: 0, edit: { line: 0, print: "x", text: "가", verdict: V() } };
  const pages: ReplacePageInput[] = [
    page("dup", 4, blockedBy("duplicate-page")),
    page("unread", 1, blockedBy("unreadable")),
    // 화면 5 > 엔진 4: 받아짐(그대로·자리 달라짐)·same·거절, 그 밖 1
    page("a:0", 5, result([place(0, ok()), place(1, ok(["shifted"])), place(2, ok()), place(3, no("glyph-missing"))], [change(0, "x"), change(1, "y")])),
    // 엔진 4 > 화면 2: lost·지움·막힌 줄·판정 없음, extra 2, 잘림
    { ...page("a:1", 2, result([place(0, ok()), place(1, ok(["erased"])), place(2, no("blocked")), place(3)], [change(0, "x"), change(1, "y")], true)), lost: [0] },
    // 꼴 틀린 바뀜: 받아진 곳도 refused, 거절은 까닭대로
    page("a:2", 2, result([place(0, ok()), place(1, no("conflict"))], [bad])),
    page("blank", 3, result([])),
  ];
  const s = summarizeReplace(pages);
  const total = Object.values(s.buckets).reduce((n, v) => n + v, 0);
  assert.equal(s.screenTotal, 17);
  assert.equal(s.extra, 2);
  assert.equal(total, s.screenTotal + s.extra);
  assert.deepEqual(s.buckets, {
    kept: 1, shifted: 1, erased: 1, same: 1, font: 1, blocked: 1, "duplicate-page": 4, unreadable: 1, "no-text": 0, conflict: 2, limit: 0, refused: 2, unseen: 4, imported: 0, "same-name": 0, fallback: 0,
  });
  assert.equal(s.accepted, 3);
  assert.equal(s.truncated, true);
});

test("그 밖 = 쪽마다 max(0, 화면 − 엔진) — 묻지 않은 쪽(빈 쪽 등)은 화면 일치 모두", () => {
  const s = summarizeReplace([
    page("a:0", 3, result([place(0, ok())])),
    page("blank", 2, result([])),
    page("a:1", 1, result([place(0, ok()), place(1, ok())], [change(0, "x"), change(1, "y")])),
  ]);
  assert.equal(s.buckets.unseen, 4);
  assert.equal(s.screenTotal, 6);
});

test("엔진이 많은 쪽은 extra 로 — 잘린 쪽이 있으면 truncated, 함께 되돌린 줄은 더한다", () => {
  const s = summarizeReplace([
    page("a:0", 1, result([place(0, ok()), place(1, ok()), place(2, no("conflict"))], null, true), 2),
    page("a:1", 2, result([place(0, ok())]), 1),
  ]);
  assert.equal(s.extra, 2);
  assert.equal(s.buckets.unseen, 1);
  assert.equal(s.truncated, true);
  assert.equal(s.dropped, 3);
});

test("꼴이 틀린 엔진 바뀜이 온 쪽은 받아진 곳도 refused 로 센다(엔진 잘못을 상태에 넣지 않는다)", () => {
  const bad = { line: 0, edit: { line: 0, print: "x", text: "가", verdict: V() } };
  const s = summarizeReplace([page("a:0", 2, result([place(0, ok()), place(1, no("conflict"))], [bad]))]);
  assert.equal(s.accepted, 0);
  assert.deepEqual([s.buckets.refused, s.buckets.conflict, s.buckets.kept], [1, 1, 0]);
});

test("mergeChanges: 건드린 줄만 갈아 끼우고 지운다 — 다른 줄(깨진 편집 포함)은 그대로, 같은 편집은 기존 객체", () => {
  const keep = edit(0, "가가");
  const same = edit(2, "마마", V(["shifted"]));
  const broken = edit(5, "깨짐"); // 엔진이 거절하던 편집이라도 응답에 없으면 건드리지 않는다
  const gone = edit(3, "사사");
  const now = [keep, same, gone, broken];
  const m = mergeChanges(now, [change(1, "다다"), { ...change(2, "마마", V(["shifted"])) }, { line: 3, edit: null }, { line: 4, edit: null }])!;
  assert.deepEqual(m.edits.map((e) => e.line), [0, 1, 2, 5]);
  assert.equal(m.edits[0], keep);
  assert.equal(m.edits[2], same, "같은 내용이면 기존 객체(일련번호 그대로)");
  assert.equal(m.edits[3], broken);
  assert.equal(m.cleared, 1, "있던 편집을 지운 줄만 센다");
  assert.deepEqual(mergeChanges(now, null), { edits: now, cleared: 0 });
});

test("mergeChanges: 서식은 바뀜에 실린 그대로 — format: undefined 키·꼴이 틀린 바뀜·차례가 틀린 바뀜은 null", () => {
  const red = { color: "#ff0000" } as const;
  const m = mergeChanges([], [{ line: 0, edit: { line: 0, print: P(0), text: "가", verdict: V(), format: red } }])!;
  assert.deepEqual(m.edits, [edit(0, "가", V(), red)]);
  assert.equal(mergeChanges([], [{ line: 0, edit: { line: 0, print: P(0), text: "가", verdict: V(), format: undefined } }]), null);
  assert.equal(mergeChanges([], [{ line: 0, edit: { line: 1, print: P(1), text: "가", verdict: V() } }]), null, "줄 번호가 다르다");
  assert.equal(mergeChanges([], [change(2, "가"), change(1, "나")]), null, "오름차순이 아니다");
  assert.equal(mergeChanges([], [change(1, "가\t나")]), null, "걸러지지 않은 글");
  assert.equal(mergeChanges([], [{ line: -1, edit: null }]), null);
  assert.equal(mergeChanges([], "x" as unknown as null), null);
});

test("replaceChanges: 같은 편집은 기존 객체, 바뀌지 않은 쪽은 뺀다, 꼴이 틀린 엔진 편집은 넣지 않는다", () => {
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: 3, pageCount: 3 });
  const [p0, p1, p2] = state.order as [string, string, string];
  const old = edit(0, "가가");
  state = putLineEdit(state, p0, old);
  const out = replaceChanges(state, [
    page(p0, 1, result([place(0, ok())], [change(0, "가가")])), // 같은 내용 — 바뀌지 않은 쪽
    page(p1, 1, result([place(1, ok())], [change(1, "나나")])),
    page(p2, 1, result([place(0, ok())], [{ line: 0, edit: { line: 0, print: "x", text: "가", verdict: V() } }])),
  ]);
  assert.deepEqual(out, [{ page: p1, edits: [edit(1, "나나")] }]);
});

test("replace-limit(계산 상한 — 최종 검토 I1)은 limit 칸으로, 받아짐 수에 들지 않는다", () => {
  const s = summarizeReplace([page("a:0", 3, result([place(0, ok()), place(1, no("replace-limit")), place(2, no("replace-limit"))], [change(0, "바뀐 글")]))]);
  assert.deepEqual([s.buckets.kept, s.buckets.limit, s.buckets.refused, s.accepted], [1, 2, 0, 1]);
});

test("새 거절 까닭 둘(font-lacks·glyph-type3)은 글꼴 칸에 든다(4단계 C 과제 4)", () => {
  const s = summarizeReplace([page("a:0", 2, result([place(0, no("font-lacks")), place(1, no("glyph-type3"))]))]);
  assert.equal(s.buckets.font, 2);
  assert.equal(s.buckets.refused, 0);
});

test("바꾸기 바뀜이 실은 글꼴 선택은 병합된 편집 값에 남고 isLineEdit 를 지난다(검토 I3)", () => {
  const font = { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" } as const;
  const verdict: LineVerdict = { tags: ["fallback"], erased: 0, overflow: false, added: 2, fontName: "본고딕 보통" };
  const merged = mergeChanges([], [{ line: 3, edit: { line: 3, print: P(3), text: "가나", verdict, font } }]);
  assert.ok(merged !== null);
  assert.deepEqual(merged.edits[0]!.font, font);
  assert.equal(isLineEdit(merged.edits[0]), true);
  // 정규형이 깨진 바뀜(font 없는 added)은 받지 않는다
  assert.equal(mergeChanges([], [{ line: 3, edit: { line: 3, print: P(3), text: "가나", verdict } }]), null);
});

// 4단계 C 과제 9(D23): 새 글자가 든 곳의 갈래 셋 — 받아진 곳 셈(M)에 들고, 글꼴 갈래가 자리 달라짐·지움보다 앞선다. font-lacks·glyph-type3 은 글꼴 필요
const FONT = { key: "owned:sans-400", name: "본고딕 보통" } as const;
const fontVerdict = (tags: LineVerdict["tags"]): LineVerdict => ({ ...V(tags), added: 1, fontName: FONT.name });
const fontChange = (line: number, tag: "imported" | "same-name" | "fallback", tags: LineVerdict["tags"]): ReplaceChangeShape =>
  ({ line, edit: { line, print: P(line), text: "새 글", verdict: fontVerdict(tags), font: { ...FONT, tag } } });

test("과제 9: imported·same-name·fallback 칸 — 받아진 곳으로 세고 갈래가 자리 달라짐보다 앞선다", () => {
  const s = summarizeReplace([
    page("a:0", 6, result([
      place(0, { ok: true, verdict: fontVerdict(["imported"]) }), place(0, { ok: true, verdict: fontVerdict(["imported"]) }),
      place(1, { ok: true, verdict: fontVerdict(["shifted", "fallback"]) }), place(2, { ok: true, verdict: fontVerdict(["erased", "same-name"]) }),
      place(3, { ok: false, reason: "font-lacks", char: "漢" }), place(4, no("glyph-type3")),
    ], [fontChange(0, "imported", ["imported"]), fontChange(1, "fallback", ["shifted", "fallback"]), fontChange(2, "same-name", ["erased", "same-name"])])),
  ]);
  assert.equal(s.accepted, 4);
  assert.deepEqual([s.buckets.imported, s.buckets.fallback, s.buckets["same-name"], s.buckets.shifted, s.buckets.erased, s.buckets.kept, s.buckets.font], [2, 1, 1, 0, 0, 0, 2]);
  assert.equal(s.buckets.refused, 0, "바뀜의 글꼴 선택이 맞는 꼴이다");
});

test("redacted: 셋째 인자를 참으로 주면 참 — 쪽·곳 셈은 그대로(5단계 B1 I11, 가린 줄은 엔진이 찾기부터 뺀다)", () => {
  const pages = [page("a:0", 1, result([place(0, ok())], [change(0, "바뀐 글")]))];
  const s = summarizeReplace(pages, 0, true);
  assert.equal(s.redacted, true);
  assert.deepEqual({ ...s, redacted: false }, summarizeReplace(pages));
});
