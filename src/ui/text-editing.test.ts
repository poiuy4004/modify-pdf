// 과제 15: 텍스트 상자 쓰기의 시작·끝(text-editing.ts)·세션 창고(text-session.ts)·텍스트 도구(text-tool.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TextFlowError, type TextDraft, type TextFlow } from "../app/text-flow.ts";
import type { FontStore } from "../app/font-store.ts";
import type { DocState } from "../core/doc-state.ts";
import type { TextObject } from "../core/objects.ts";
import { A4_GEOMETRY, openedStore, text } from "../app/test-support/object-fixtures.ts";
import { createDraftStore } from "./draft-store.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { TEXT_FONT_FAILED_TEXT, TEXT_FONT_WAIT_TEXT, TEXT_MEASURE_WAIT_TEXT, TEXT_REJECTED_TEXT, abandonText, liveDraft, waitingText, escapeAction, outsidePressFinishes, discardNoteText, editText, finishText, shouldRehide, startEditText, startNewText } from "./text-editing.ts";
import { createTextSessionStore } from "./text-session.ts";
import { draggedBox, textTool } from "./text-tool.ts";
import { resetToolDefaults, getToolDefaults, setToolDefaults } from "./tool-defaults.ts";

const NEW_BOX: TextObject = { ...text("sans-400", 100, 100), text: "" };
const draftOf = (id: string | null, base: TextObject = NEW_BOX): TextDraft => ({ page: "a:0", id, base, text: base.text });

function setup(opts: { finish?: (d: TextDraft) => Promise<void>; edit?: TextDraft | null; block?: string | null } = {}) {
  resetToolDefaults();
  const store = openedStore();
  const finished: TextDraft[] = [];
  const ensured: string[] = [];
  const reports: string[] = [];
  const selected: (readonly string[])[] = [];
  const interim = new Map<string, DocState | null>();
  const flow = {
    finish: (d: TextDraft) => (finished.push(d), opts.finish?.(d) ?? Promise.resolve()),
    edit: () => opts.edit ?? null,
  } as unknown as TextFlow;
  const fonts = { ensure: (k: string) => (ensured.push(k), Promise.resolve(true)) } as unknown as FontStore;
  const session = createTextSessionStore();
  const host = {
    store,
    objects: { blockReason: () => opts.block ?? null, select: (_p: string | null, ids: readonly string[]) => void selected.push(ids) },
    interim: { set: (p: string, s: DocState | null) => void interim.set(p, s) },
    report: (t: string) => void reports.push(t),
    text: { flow, fonts, session },
  } as never;
  return { host, store, session, finished, ensured, reports, selected, interim };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("세션: 시작·글 바꾸기·상태·끝, 같은 글이면 알리지 않는다", () => {
  const s = createTextSessionStore();
  let n = 0;
  s.subscribe(() => void n++);
  s.start(draftOf(null));
  s.setText("가");
  s.setText("가");
  assert.equal(s.get()!.draft.text, "가");
  s.setStatus({ kind: "waiting" });
  s.end();
  assert.equal(s.get(), null);
  assert.equal(n, 4);
});

test("새 상자 시작: 초안이 없으면(막힘) 까닭을 알리고 세션을 열지 않는다. 있으면 그 글꼴을 미리 받는다", () => {
  const t = setup({ block: "보기 전용입니다" });
  assert.equal(startNewText(t.host, null), false);
  assert.deepEqual(t.reports, ["보기 전용입니다"]);
  const u = setup();
  setToolDefaults({ ...getToolDefaults(), text: { ...getToolDefaults().text, font: "serif-700" } });
  assert.equal(startNewText(u.host, draftOf(null)), true);
  assert.deepEqual(u.ensured, ["serif-700"]);
  assert.notEqual(u.session.get(), null);
});

test("끝내기: 기다리는 동안 waiting(두 번 끝내지 않는다), 끝나면 세션을 닫는다. 새 상자는 도구 기본값을 입혀 넘긴다", async () => {
  const t = setup();
  startNewText(t.host, draftOf(null));
  setToolDefaults({ ...getToolDefaults(), text: { ...getToolDefaults().text, size: 20, align: "center" } });
  t.session.setText("안녕");
  finishText(t.host);
  assert.equal(t.session.get()!.status.kind, "waiting");
  finishText(t.host);
  assert.equal(t.finished.length, 1);
  assert.deepEqual([t.finished[0]!.text, t.finished[0]!.base.size, t.finished[0]!.base.align], ["안녕", 20, "center"]);
  await tick();
  assert.equal(t.session.get(), null);
});

test("끝내기: 글꼴을 받지 못하면 글을 둔 채 failed(오류 + 다시 시도), 다시 끝내면 다시 해 본다", async () => {
  let fail = true;
  const t = setup({ finish: () => (fail ? Promise.reject(new TextFlowError("font", "x")) : Promise.resolve()) });
  startNewText(t.host, draftOf(null));
  t.session.setText("글");
  finishText(t.host);
  await tick();
  assert.deepEqual(t.session.get()!.status, { kind: "failed", text: TEXT_FONT_FAILED_TEXT });
  assert.equal(t.session.get()!.draft.text, "글");
  fail = false;
  finishText(t.host);
  await tick();
  assert.equal(t.session.get(), null);
  assert.equal(t.finished.length, 2);
});

test("끝내기: 넣지 못하면(rejected) 까닭을 알리고 닫는다", async () => {
  const t = setup({ finish: () => Promise.reject(new TextFlowError("rejected", "x")) });
  startNewText(t.host, draftOf(null));
  t.session.setText("글");
  finishText(t.host);
  await tick();
  assert.deepEqual(t.reports, [TEXT_REJECTED_TEXT]);
  assert.equal(t.session.get(), null);
});

test("M2: 끝내기를 기다리는 동안 버려진 세션(문서 바뀜)의 늦은 결과는 조용히 버린다 — 새 문서에 오류 띠·새 세션 닫기 없음", async () => {
  let fail!: (e: unknown) => void;
  const t = setup({ finish: () => new Promise<void>((_r, j) => (fail = j)) });
  startNewText(t.host, draftOf(null));
  t.session.setText("글");
  finishText(t.host);
  abandonText(t.host);
  startNewText(t.host, draftOf(null)); // 새 문서에서 새로 쓰기 시작
  fail(new TextFlowError("rejected", "x"));
  await tick();
  assert.deepEqual(t.reports, [], "옛 끝내기의 실패를 알리지 않는다");
  assert.notEqual(t.session.get(), null, "새 세션을 닫지 않는다");
  let ok!: () => void;
  const u = setup({ finish: () => new Promise<void>((r) => (ok = r)) });
  startNewText(u.host, draftOf(null));
  u.session.setText("글");
  finishText(u.host);
  abandonText(u.host);
  startNewText(u.host, draftOf(null));
  ok();
  await tick();
  assert.notEqual(u.session.get(), null, "같은 쪽 번호의 새 세션도 닫지 않는다");
});

test("고치기: 고르고, 그 개체를 뺀 중간 판을 두고, 글꼴을 받기 시작한다. 바뀐 것 없이 끝내면 중간 판을 바로 걷는다", async () => {
  const base = { ...text("serif-400"), text: "원래" };
  const t = setup({ edit: draftOf("t1", base) });
  assert.equal(startEditText(t.host, "t1"), true);
  assert.deepEqual(t.selected, [["t1"]]);
  assert.ok(t.interim.get("a:0") != null, "고치는 동안 캔버스에서 뺀다");
  assert.deepEqual(t.ensured, ["serif-400"]);
  assert.equal(startEditText(t.host, "t1"), false, "이미 쓰는 중이면 새로 열지 않는다");
  finishText(t.host);
  await tick();
  assert.equal(t.interim.get("a:0"), null);
  assert.equal(t.session.get(), null);
});

test("고치는 동안 다시 빼기(shouldRehide): 패널이 바꾼 상태만 — 끝내는 중(waiting)의 commit·사라진 개체·닫힌 세션은 빼지 않는다", () => {
  const present = { objects: { t1: text() } } as unknown as DocState;
  const editing = { draft: draftOf("t1"), status: { kind: "editing" } } as never;
  const waiting = { draft: draftOf("t1"), status: { kind: "waiting" } } as never;
  assert.equal(shouldRehide(editing, present, "t1"), true);
  assert.equal(shouldRehide(waiting, present, "t1"), false, "commit 뒤 상태로 중간 판을 새로 두면 걷기가 끝나지 않는다");
  assert.equal(shouldRehide(editing, present, "t2"), false);
  assert.equal(shouldRehide(null, present, "t1"), false);
  assert.equal(shouldRehide(editing, undefined, "t1"), false);
});

test("Enter 고치기(editText): 텍스트 상자 하나만 골랐을 때만", () => {
  const t = setup({ edit: draftOf("t1") });
  const onEdit = editText(t.host);
  assert.equal(onEdit({ ids: ["t1", "t2"] }), false);
  assert.equal(onEdit({ ids: ["없음"] }), false);
});

test("텍스트 도구: 끈 상자는 보이는 쪽에서 왼쪽·위가 시작점, 너비는 가로 길이(돌린 쪽 포함)", () => {
  const ctx = { geometry: A4_GEOMETRY } as GestureCtx;
  assert.deepEqual(draggedBox({ x: 300, y: 500 }, { x: 100, y: 600 }, ctx), { at: { x: 100, y: 600 }, widthPt: 200 });
  const rotated = { geometry: { ...A4_GEOMETRY, rotation: 90 } } as GestureCtx;
  const r = draggedBox({ x: 100, y: 100 }, { x: 100, y: 250 }, rotated);
  assert.equal(r.widthPt, 150);
});

test("텍스트 도구: 누르기만 하면 그 점에서 시작, 끄는 동안 덧그리기에 빈 상자, 놓으면 지운다", () => {
  resetToolDefaults();
  const begun: [string, { x: number; y: number }, number | null][] = [];
  const draft = createDraftStore();
  const session = createTextSessionStore();
  const flow = {
    begin: (page: string, at: { x: number; y: number }, w: number | null) => {
      begun.push([page, at, w]);
      return draftOf(null, { ...NEW_BOX, frame: { cx: at.x + 50, cy: at.y - 8, w: 100, h: 16, angle: 0 } });
    },
  } as unknown as TextFlow;
  const host = { store: openedStore(), draft, text: { flow, session, fonts: { ensure: async () => true } }, objects: { blockReason: () => null }, report: () => {} };
  const ctx = { page: "a:0", geometry: A4_GEOMETRY, host } as unknown as GestureCtx;
  const s = textTool.begin(ctx, "text", { x: 50, y: 700 }, false);
  s.move([{ x: 150, y: 690 }], false, true, []);
  assert.notEqual(draft.get("a:0"), null);
  s.finish(false, true);
  assert.equal(draft.get("a:0"), null);
  assert.deepEqual(begun.at(-1), ["a:0", { x: 50, y: 700 }, 100]);
  assert.notEqual(session.get(), null);
  const c = textTool.begin(ctx, "text", { x: 10, y: 10 }, false);
  session.end();
  c.finish(false, false);
  assert.deepEqual(begun.at(-1), ["a:0", { x: 10, y: 10 }, null]);
});

test("I2: 끝내기 기다림 문구 — 쓸 글꼴(고른 것·대체) 중 받지 않은 것이 있을 때만 \"글꼴을 받는 중\", 모두 받았으면 \"글자 자리를 재는 중\"", () => {
  const states = (m: Record<string, string>) => ({ state: (k: string) => ({ status: m[k] ?? "idle" }) }) as never;
  assert.equal(waitingText(states({ "serif-700": "ready", "sans-400": "ready" }), "serif-700"), TEXT_MEASURE_WAIT_TEXT);
  assert.equal(waitingText(states({ "serif-700": "loading", "sans-400": "ready" }), "serif-700"), TEXT_FONT_WAIT_TEXT);
  assert.equal(waitingText(states({ "sans-400": "loading" }), "sans-400"), TEXT_FONT_WAIT_TEXT);
  assert.equal(waitingText(states({ "pen-400": "ready" }), "pen-400"), TEXT_FONT_WAIT_TEXT, "대체 글꼴도 필요하다");
});

test("M1: 받기 실패 상태의 Esc 는 다시 시도가 아니라 쓰기 그만두기, 바깥 누르기는 다시 받지 않는다. 기다리는 중 Esc 는 아무것도", () => {
  assert.equal(escapeAction({ kind: "editing" }), "finish");
  assert.equal(escapeAction({ kind: "failed", text: "x" }), "discard");
  assert.equal(escapeAction({ kind: "waiting" }), "none");
  assert.equal(outsidePressFinishes({ kind: "editing" }), true);
  assert.equal(outsidePressFinishes({ kind: "failed", text: "x" }), false);
  assert.match(discardNoteText(false), /사라집니다/);
  assert.match(discardNoteText(true), /고치기 전/);
});

test("M1: 실패 상태에서 그만두면(abandonText) 새 상자는 넣지 않고, 고치던 상자는 중간 판을 걷는다", async () => {
  const t = setup({ finish: () => Promise.reject(new TextFlowError("font", "x")) });
  startNewText(t.host, draftOf(null));
  t.session.setText("글");
  finishText(t.host);
  await tick();
  assert.equal(t.session.get()!.status.kind, "failed");
  abandonText(t.host);
  assert.equal(t.session.get(), null);
  assert.equal(t.finished.length, 1, "다시 받지 않았다");
});

test("liveDraft: UserUnit 이 큰 쪽(3.01·10)의 새 상자도 글자 크기를 쪽 단위 범위로 죈다 — 12pt/10 = 1.2 는 넣지 못했다(최종 검토 A2.M1, 브라우저에서 찾음)", async () => {
  const { makeOpenDoc } = await import("../app/test-support/open-doc.ts");
  for (const userUnit of [2, 3.01, 10]) {
    const doc = makeOpenDoc({ sourceId: "a", pageCount: 1 });
    const src = doc.sources.get("a")!;
    const sources = new Map(doc.sources).set("a", { ...src, pages: src.pages.map((pg) => ({ ...pg, userUnit })) });
    const store = openedStore({ ...doc, sources });
    resetToolDefaults();
    const d = liveDraft({ store }, draftOf(null));
    assert.equal(d.base.size, Math.max(4, 12 / userUnit), `u ${userUnit}`);
  }
});
