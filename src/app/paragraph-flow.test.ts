// 문단 편집 흐름의 시험(5단계 D 과제 12 — paragraph-flow.ts·paragraph-opening.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineInfo } from "../core/line-info.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { createParagraphFlow } from "./paragraph-flow.ts";
import { freeRun, initialLines, initialText } from "./paragraph-opening.ts";
import { MAX_PARAGRAPH_CHARS } from "../core/paragraph-limits.ts";
import { openedStore } from "./test-support/object-fixtures.ts";

const P = "a".repeat(16);
const info = (n: number, text: string): LineInfo => ({ line: n, print: P, text } as LineInfo);
const lineEdit = (line: number, text: string, format?: { bold: true }) => ({ line, print: P, text, verdict: { tags: [], erased: 0, overflow: false }, ...(format !== undefined ? { format } : {}) });
const INFOS = [info(0, "가나다"), info(1, "라마바"), info(2, "end-"), info(3, "ing here")];
const OK: ParagraphJudgement = { ok: true, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] };
const engineOf = (judge: ParagraphJudgement, calls: unknown[][] = []) => ({
  paragraphCandidate: async () => ({ chain: [0, 1, 2, 3], refusal: null }),
  paragraphJudge: async (...a: unknown[]) => { calls.push(a); return judge; },
});

test("initialLines(D15): 자동이면 사슬 전체, 아니면 누른 줄과 다음 줄(마지막 줄이면 앞 줄)", () => {
  assert.deepEqual(initialLines([4, 5, 6, 7], 5, true), [4, 5, 6, 7]);
  assert.deepEqual(initialLines([4, 5, 6, 7], 5, false), [5, 6]);
  assert.deepEqual(initialLines([4, 5, 6, 7], 7, false), [6, 7]);
});

test("initialText(D10·D16): 지금 글을 잇기 규칙으로 잇는다", () => {
  assert.equal(initialText(INFOS, [0, 1]), "가나다라마바");
  assert.equal(initialText(INFOS, [2, 3]), "ending here");
});

test("open: 후보가 거절이면 그 까닭, 서식이 걸린 줄 편집이 든 문단은 formatted(D10)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const refused = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "justified" as const }) } });
  assert.deepEqual(await refused.open(page, 0, INFOS), { ok: false, reason: "justified" });
  // 막힌 줄이면 후보의 줄 까닭(block)을 그대로 넘긴다 — 화면이 「양식 안의 글」 같은 문구를 고른다(과제 12 검토 m7)
  const form = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "blocked" as const, block: "form" as const }) } });
  assert.deepEqual(await form.open(page, 0, INFOS), { ok: false, reason: "blocked", block: "form" });
  const s = store.getState().doc!.history.present;
  store.dispatch({ type: "line-commit", page, edit: lineEdit(1, "굵게", { bold: true }), expected: s });
  const flow = createParagraphFlow({ store, engine: engineOf(OK), auto: true });
  assert.deepEqual(await flow.open(page, 0, INFOS), { ok: false, reason: "formatted", line: 1 });
});

test("finish: 받아지면 한 칸으로 넣는다 — 다른 문단은 others 로, 접히지 않는 줄 편집은 lines 로 싣는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  store.dispatch({ type: "line-commit", page, edit: lineEdit(9, "다른 줄"), expected: store.getState().doc!.history.present });
  store.dispatch({ type: "line-commit", page, edit: lineEdit(1, "접힐 줄"), expected: store.getState().doc!.history.present });
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  const j = await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "가나다 접힐 줄" }, false);
  assert.equal(j.ok, true);
  assert.deepEqual((calls[0]![4] as { line: number }[]).map((e) => e.line), [9]); // 줄 1 의 편집은 접혀 싣지 않는다
  const now = store.getState().doc!.history.present;
  assert.deepEqual(paragraphEditsOn(now, page).map((e) => [e.lines, e.text, e.verdict.lines]), [[[0, 1], "가나다 접힐 줄", 2]]);
  assert.deepEqual(lineEditsOn(now, page).map((e) => e.line), [9]);
});

test("finish: 겹침은 acceptOverlap 이 참일 때만 넣는다, 그대로(unchanged)면 있던 편집을 없앤다, 거절이면 상태를 바꾸지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const over: ParagraphJudgement = { ...OK, verdict: { lines: 3, grown: 1, overlap: true }, overlaps: [[0, 0, 1, 1]] };
  const draft = { lines: [0, 1], prints: [P, P], text: "가 나" };
  const f1 = createParagraphFlow({ store, engine: engineOf(over) });
  await f1.finish(page, draft, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
  await f1.finish(page, draft, true);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page)[0]!.verdict.overlap, true);
  await createParagraphFlow({ store, engine: engineOf({ ...OK, unchanged: true }) }).finish(page, draft, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
  const before = store.getState();
  assert.deepEqual(await createParagraphFlow({ store, engine: engineOf({ ok: false, reason: "justified" }) }).finish(page, draft, false), { ok: false, reason: "justified" });
  assert.equal(store.getState(), before);
});

test("finish: 판정을 기다리는 사이 문서가 바뀌면 stale", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const slow = { ...engineOf(OK), paragraphJudge: async () => { store.dispatch({ type: "line-commit", page, edit: lineEdit(7, "끼어든 편집"), expected: store.getState().doc!.history.present }); return OK; } };
  assert.deepEqual(await createParagraphFlow({ store, engine: slow }).finish(page, { lines: [0, 1], prints: [P, P], text: "가 나" }, false), { ok: false, reason: "stale" });
});

test("judge·finish: 끝 공백·겹 공백·줄바꿈은 정리해서 보낸다 — 거절이 아니다. 빈 글은 엔진에 보내지 않고 empty, 상한을 넘으면 too-long(D36)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  assert.equal((await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가  나\n다 " })).ok, true);
  assert.equal((calls[0]![2] as { text: string }).text, "가 나 다");
  assert.equal((await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "가 나 " }, false)).ok, true);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page)[0]!.text, "가 나"); // 저장되는 글도 정리한 글
  assert.deepEqual(await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "  \n " }), { ok: false, reason: "empty" });
  assert.deepEqual(await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가 ".repeat(MAX_PARAGRAPH_CHARS) }), { ok: false, reason: "too-long" });
  assert.equal(calls.length, 2);
});

test("finish: 같은 초안을 두 번 끝내면 둘째도 받아지고 이력 칸이 늘지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const flow = createParagraphFlow({ store, engine: engineOf(OK) });
  const draft = { lines: [0, 1], prints: [P, P], text: "가 나" };
  assert.equal((await flow.finish(page, draft, false)).ok, true);
  const past = store.getState().doc!.history.past.length;
  assert.equal((await flow.finish(page, draft, false)).ok, true);
  assert.equal(store.getState().doc!.history.past.length, past);
});

test("freeRun(D40): 다른 문단 편집에 든 줄에서 끊긴, 누른 줄을 품은 토막", () => {
  assert.deepEqual(freeRun([0, 1, 2, 3, 4], 3, new Set([1])), [2, 3, 4]);
  assert.deepEqual(freeRun([0, 1, 2, 3, 4], 0, new Set([1])), [0]);
  assert.deepEqual(freeRun([0, 1, 2], 1, new Set()), [0, 1, 2]);
  assert.deepEqual(freeRun([0, 1, 2], 1, new Set([1])), []);
});

test("open(D40): 이미 문단 편집에 든 줄로 열면 그 편집을 다시 연다(저장된 글). 다른 문단 편집의 줄은 처음 상자에 들지 않고 taken 으로 온다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const flow = createParagraphFlow({ store, engine: engineOf(OK), auto: true });
  await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "고친 문단 글" }, false);
  const again = await flow.open(page, 1, INFOS);
  assert.deepEqual(again, { ok: true, opening: { chain: [0, 1, 2, 3], lines: [0, 1], text: "고친 문단 글", taken: [], reopened: true } });
  const next = await flow.open(page, 2, INFOS); // 사슬은 0~3 이지만 0·1 은 다른 문단 편집
  assert.deepEqual(next, { ok: true, opening: { chain: [0, 1, 2, 3], lines: [2, 3], text: "ending here", taken: [0, 1], reopened: false } });
  await flow.finish(page, { lines: [2, 3], prints: [P, P], text: "ending" }, false);
  const store2 = openedStore(), page2 = store2.getState().doc!.history.present.order[0]!;
  const f2 = createParagraphFlow({ store: store2, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [0, 1, 2], refusal: null }) }, auto: true });
  await f2.finish(page2, { lines: [0, 1], prints: [P, P], text: "가 나" }, false);
  assert.deepEqual(await f2.open(page2, 2, INFOS), { ok: false, reason: "in-other-paragraph" }); // 남은 토막이 한 줄
});

test("open·judge: 적용된 가리기 영역을 요청에 싣는다(D35) — 없으면 undefined", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const seen: unknown[][] = [];
  const engine = { paragraphCandidate: async (...a: unknown[]) => { seen.push(a); return { chain: [0, 1], refusal: null }; }, paragraphJudge: async (...a: unknown[]) => { seen.push(a); return OK; } };
  const flow = createParagraphFlow({ store, engine });
  await flow.open(page, 0, INFOS);
  await flow.judge(page, { lines: [0, 1], prints: [P, P], text: "가 나" });
  assert.equal(seen[0]![4], undefined);
  assert.equal(seen[1]![7], undefined);
  // 영역을 하나 적용한 상태(addRedaction + markApplied — redact-inputs.test.ts 의 꼴)에서는 두 요청의 그 자리에 사각형 목록이 온다
  const s0 = store.getState().doc!.history.present;
  const added = addRedaction(s0, page, [10, 20, 30, 40])!;
  const applied = markApplied(added.state, { [page]: [added.id] });
  const held = { ...store, getState: () => { const s = store.getState(); return { ...s, doc: { ...s.doc!, history: { ...s.doc!.history, present: applied } } }; } } as typeof store;
  const flow2 = createParagraphFlow({ store: held, engine });
  await flow2.open(page, 0, INFOS);
  await flow2.judge(page, { lines: [0, 1], prints: [P, P], text: "가 나" });
  assert.deepEqual(seen[2]![4], [[10, 20, 30, 40]]);
  assert.deepEqual(seen[3]![7], [[10, 20, 30, 40]]);
});

test("open(D35·D40): 가린 줄이 낀 문단 편집은 다시 열지 않는다 — 저장된 글(가린 낱말)이 입력란으로 가지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "가린 낱말이 든 글" }, false);
  const redacted = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "blocked" as const, block: "redacted" as const }) } });
  const r = await redacted.open(page, 0, INFOS); // 가리지 않은 다른 줄을 눌러도 같다
  assert.deepEqual(r, { ok: false, reason: "blocked", block: "redacted" }); // 화면이 줄 까닭 문구를 고른다(과제 12 검토 m7)
  assert.equal(JSON.stringify(r).includes("가린 낱말"), false);
});

test("finish(F11): 다시 연 문단에 줄을 더한 뒤 글이 원래와 같아지면 저장된 그 편집이 없어진다(첫 줄이 달라도)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [1, 2], prints: [P, P], text: "고친 글" }, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 1);
  await createParagraphFlow({ store, engine: engineOf({ ...OK, unchanged: true }) }).finish(page, { lines: [0, 1, 2], prints: [P, P, P], text: "원래 글" }, false);
  assert.equal(paragraphEditsOn(store.getState().doc!.history.present, page).length, 0);
});

test("open(D40): 다시 열기는 후보가 거절이어도 저장된 줄만으로 연다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 글" }, false);
  const refusing = createParagraphFlow({ store, engine: { ...engineOf(OK), paragraphCandidate: async () => ({ chain: [], refusal: "blocked" as const }) } });
  assert.deepEqual(await refusing.open(page, 0, INFOS), { ok: true, opening: { chain: [0, 1], lines: [0, 1], text: "고친 글", taken: [], reopened: true } });
});

test("judge·finish(D40 — 흐름의 지킴): 초안이 저장된 문단 편집 둘 이상에 걸치면 엔진에 묻지 않고 in-other-paragraph(line = 둘째 편집의 원본 줄) — 다른 문단을 말없이 삼키지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  await flow.finish(page, { lines: [0, 1], prints: [P, P], text: "가 나" }, false);
  await flow.finish(page, { lines: [2, 3], prints: [P, P], text: "다 라" }, false);
  const before = store.getState();
  const asked = calls.length;
  const draft = { lines: [1, 2], prints: [P, P], text: "나 다" };
  assert.deepEqual(await flow.judge(page, draft), { ok: false, reason: "in-other-paragraph", line: 2 });
  assert.deepEqual(await flow.finish(page, draft, true), { ok: false, reason: "in-other-paragraph", line: 2 });
  assert.equal(calls.length, asked);
  assert.equal(store.getState(), before);
});

// 과제 12 검토 고침 1
const applyArea = (store: ReturnType<typeof openedStore>, page: string) => {
  const added = addRedaction(store.getState().doc!.history.present, page, [10, 20, 30, 40])!;
  store.dispatch({ type: "commit", next: markApplied(added.state, { [page]: [added.id] }) });
};
const FONT = { key: `user:${"1".repeat(64)}:0`, tag: "imported", name: "글꼴" } as const;

test("judge·finish(I1 — GC19): 판정의 others 는 그 쪽의 다른 문단 편집만 — 다시 여는 자기 편집은 빼고 떨어진 문단은 싣는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const seed = createParagraphFlow({ store, engine: engineOf(OK) });
  await seed.finish(page, { lines: [5, 6], prints: [P, P], text: "떨어진 문단" }, false);
  await seed.finish(page, { lines: [0, 1], prints: [P, P], text: "다시 열 문단" }, false);
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  await flow.judge(page, { lines: [0, 1, 2], prints: [P, P, P], text: "다시 열 문단 더한 줄" });
  await flow.finish(page, { lines: [0, 1, 2], prints: [P, P, P], text: "다시 열 문단 더한 줄" }, false);
  for (const call of calls) assert.deepEqual(call[3], [{ lines: [5, 6], prints: [P, P], text: "떨어진 문단" }]);
  assert.equal(calls.length, 2);
});

test("open(I2 — D35·F3): 적용 영역이 있는 쪽에서 저장된 문단을 다시 열기 전 판정한다 — 늘어난 줄 상자만 가려져 후보는 받아져도 판정이 blocked·redacted 면 열지 않고 저장된 글을 내지 않는다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "가린 낱말이 든 글" }, false);
  applyArea(store, page);
  const calls: unknown[][] = [];
  const blocked: ParagraphJudgement = { ok: false, reason: "blocked", block: "redacted" };
  const r = await createParagraphFlow({ store, engine: engineOf(blocked, calls) }).open(page, 1, INFOS); // 후보는 refusal: null(원본 사슬은 가려지지 않았다)
  assert.deepEqual(r, { ok: false, reason: "blocked", block: "redacted" });
  assert.equal(JSON.stringify(r).includes("가린 낱말"), false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]!.slice(2, 5), [{ lines: [0, 1], prints: [P, P], text: "가린 낱말이 든 글" }, [], []]); // 저장된 편집 그대로, 자기는 others 에 없다
  assert.deepEqual(calls[0]![7], [[10, 20, 30, 40]]);
  const withLine = await createParagraphFlow({ store, engine: engineOf({ ...blocked, line: 1 }) }).open(page, 0, INFOS);
  assert.deepEqual(withLine, { ok: false, reason: "blocked", block: "redacted", line: 1 }); // 엔진의 원본 줄을 그대로(D37)
  // 가림이 아닌 거절·받아짐이면 다시 연다(D40)
  for (const j of [OK, { ok: false, reason: "grows" } as ParagraphJudgement]) {
    const again = await createParagraphFlow({ store, engine: engineOf(j) }).open(page, 0, INFOS);
    assert.equal(again.ok && again.opening.reopened, true);
  }
});

test("open(I2): 적용 영역이 없는 쪽의 다시 열기는 판정을 묻지 않는다(지금과 같다)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 글" }, false);
  const calls: unknown[][] = [];
  const r = await createParagraphFlow({ store, engine: engineOf({ ok: false, reason: "blocked", block: "redacted" }, calls) }).open(page, 0, INFOS);
  assert.equal(r.ok, true);
  assert.equal(calls.length, 0);
});

test("open(m2): 후보·다시 열기 판정을 기다리는 사이 문서가 바뀌면 stale — 옛 상태로 연 결과를 버린다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const bump = () => store.dispatch({ type: "line-commit", page, edit: lineEdit(9, "끼어든 편집"), expected: store.getState().doc!.history.present });
  const slowCand = { ...engineOf(OK), paragraphCandidate: async () => { bump(); return { chain: [0, 1, 2, 3], refusal: null }; } };
  assert.deepEqual(await createParagraphFlow({ store, engine: slowCand }).open(page, 0, INFOS), { ok: false, reason: "stale" });
  await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 글" }, false);
  applyArea(store, page);
  const slowJudge = { ...engineOf(OK), paragraphJudge: async () => { store.dispatch({ type: "undo" }); return OK; } };
  assert.deepEqual(await createParagraphFlow({ store, engine: slowJudge }).open(page, 0, INFOS), { ok: false, reason: "stale" });
});

test("open(m1 — D40): 다시 열면 저장된 글꼴 선택을 넘긴다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const added: ParagraphJudgement = { ...OK, verdict: { lines: 2, grown: 0, overlap: false, added: 1, fontName: FONT.name } };
  await createParagraphFlow({ store, engine: engineOf(added) }).finish(page, { lines: [0, 1], prints: [P, P], text: "새 글자", font: FONT }, false);
  const r = await createParagraphFlow({ store, engine: engineOf(OK) }).open(page, 0, INFOS);
  assert.deepEqual(r.ok && r.opening.font, FONT);
});

test("finish(m1): 새 글자를 넣지 않은 판정(added 없음)이면 글꼴 선택을 떼고 저장한다 — 받아진다", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const j = await createParagraphFlow({ store, engine: engineOf(OK) }).finish(page, { lines: [0, 1], prints: [P, P], text: "있는 글자", font: FONT }, false);
  assert.equal(j.ok, true);
  const saved = paragraphEditsOn(store.getState().doc!.history.present, page);
  assert.equal(saved.length, 1);
  assert.equal(Object.hasOwn(saved[0]!, "font"), false);
});

test("judge·finish(m1 — D10): 줄을 더해 서식이 걸린 줄 편집에 닿으면 엔진에 묻지 않고 formatted(line = 원본 줄)", async () => {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  store.dispatch({ type: "line-commit", page, edit: lineEdit(2, "굵게", { bold: true }), expected: store.getState().doc!.history.present });
  const calls: unknown[][] = [];
  const flow = createParagraphFlow({ store, engine: engineOf(OK, calls) });
  const before = store.getState();
  const draft = { lines: [1, 2], prints: [P, P], text: "가 나" };
  assert.deepEqual(await flow.judge(page, draft), { ok: false, reason: "formatted", line: 2 });
  assert.deepEqual(await flow.finish(page, draft, false), { ok: false, reason: "formatted", line: 2 });
  assert.equal(calls.length, 0);
  assert.equal(store.getState(), before);
});
