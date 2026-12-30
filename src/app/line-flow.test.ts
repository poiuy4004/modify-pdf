// 4단계 A 과제 11: 줄 정보 읽기·찍힌 글자 집합 준비·판정 → 이력 한 칸(가짜 엔진 — 호출을 기록하고 정해 둔 답을 준다).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo, LineJudgement, LinePageInfo } from "../core/line-info.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { insertBlank, rotatePages } from "../core/page-ops.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { EngineError } from "../engine/errors.ts";
import { createLineFlow } from "./line-flow.ts";
import { commitAction } from "./paragraph-actions.ts";
import { createLineInfoStore, lineVersion } from "./line-info-store.ts";
import { LINE_TEXT } from "./line-text.ts";
import { setupLineFlow } from "./test-support/line-flow-setup.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";
import { MAX_LINE_CHARS } from "../core/limits.ts";

const line = (n: number, text: string): LineInfo => lineInfoOf({ line: n, print: `${n}`.padStart(16, "0"), text, box: [0, 0, 10, 10], order: n, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const INFO: LinePageInfo = { lines: [line(0, "가나"), line(1, "다라")], block: null };
const OK = (tags: ("erased" | "shifted" | "bold")[] = [], unchanged = false, text?: string): LineJudgement => ({
  ok: true, verdict: { tags, erased: tags.includes("erased") ? 1 : 0, overflow: false }, unchanged, ...(text === undefined ? {} : { text }),
});

function setup(over: Partial<{ info: (...a: unknown[]) => Promise<LinePageInfo>; judge: (...a: unknown[]) => Promise<LineJudgement>; glyphs: { next: number; total: number }[] }> = {}) {
  const glyphs = [...(over.glyphs ?? [{ next: 1, total: 1 }])];
  const { store, engine, calls, present, page } = setupLineFlow({
    lineInfo: over.info ?? (async () => INFO),
    lineGlyphs: async () => (glyphs.length > 1 ? glyphs.shift()! : glyphs[0]!),
    lineJudge: over.judge ?? (async () => OK()),
  });
  const infos = createLineInfoStore();
  const flow = createLineFlow({ store, engine, infos });
  return { store, calls, flow, infos, present, page };
}

test("load: 같은 판은 한 번만 읽고 창고에 둔다", async () => {
  const t = setup();
  const [a, b] = await Promise.all([t.flow.load(t.page), t.flow.load(t.page)]);
  assert.deepEqual(a, { status: "ready", info: INFO });
  assert.deepEqual(b, a);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1);
  assert.deepEqual(t.infos.get(t.page, lineVersion(t.present(), t.page)), a);
  // 원본 번호·원본 쪽 번호·더한 회전·그 쪽 편집
  assert.deepEqual(t.calls[0]!.slice(1, 5), ["a", 0, 0, []]);
});

test("load: 실패는 failed 로 남고 retry 가 다시 읽는다", async () => {
  let fail = true;
  const t = setup({ info: async () => { if (fail) throw new EngineError("internal", "x"); return INFO; } });
  assert.equal((await t.flow.load(t.page)).status, "failed");
  fail = false;
  assert.equal((await t.flow.load(t.page)).status, "failed"); // 창고의 failed 를 그대로(자동으로 되풀이하지 않는다)
  assert.equal((await t.flow.retry(t.page)).status, "ready");
});

test("load: cancelled·source-missing 은 창고에서 지우고 던진다(다음에 다시 읽는다)", async () => {
  let code: "cancelled" | null = "cancelled";
  const t = setup({ info: async () => { if (code !== null) throw new EngineError(code, "x"); return INFO; } });
  await assert.rejects(t.flow.load(t.page));
  assert.equal(t.infos.get(t.page, lineVersion(t.present(), t.page)), undefined);
  code = null;
  assert.equal((await t.flow.load(t.page)).status, "ready");
});

test("load: 빈 쪽은 엔진에 묻지 않고 글이 없는 쪽이다", async () => {
  const t = setup();
  t.store.dispatch({ type: "commit", next: insertBlank(t.present(), t.page, { width: 100, height: 100 }, "blank-1") });
  assert.deepEqual(await t.flow.load("blank-1"), { status: "ready", info: { lines: [], block: "no-text" } });
  assert.equal(t.calls.length, 0);
});

test("load: 문서가 바뀐(창고를 비운) 뒤 늦게 온 답은 넣지 않는다", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ info: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.load(t.page);
  await Promise.resolve();
  t.infos.clear();
  t.flow.reset();
  release(INFO);
  await pending;
  assert.equal(t.infos.get(t.page, lineVersion(t.present(), t.page)), undefined);
});

test("prepare: 진행을 단조롭게 알리고, 다 만든 원본은 다시 묻지 않는다", async () => {
  const t = setup({ glyphs: [{ next: 16, total: 40 }, { next: 32, total: 40 }, { next: 8, total: 40 }, { next: 40, total: 40 }] });
  const seen: number[] = [];
  await t.flow.prepare(t.page, (p) => seen.push(p.next));
  assert.deepEqual(seen, [16, 32, 32, 40]);
  const before = t.calls.length;
  await t.flow.prepare(t.page, () => assert.fail("다시 알리지 않는다"));
  assert.equal(t.calls.length, before);
  // 문서가 바뀌면 잊는다
  t.flow.reset();
  await t.flow.prepare(t.page, () => {});
  assert.equal(t.calls.length, before + 1);
});

test("prepare: 워커가 다시 뜨면(forgetGlyphs) 다 만든 원본을 잊어 다음 준비가 다시 진행을 알린다 — 다른 판 기억·줄 정보는 그대로(최종 검토 Minor 3)", async () => {
  const t = setup({ glyphs: [{ next: 40, total: 40 }] });
  await t.flow.prepare(t.page, () => {});
  await t.flow.load(t.page);
  const before = t.calls.length;
  t.flow.forgetGlyphs();
  const seen: number[] = [];
  await t.flow.prepare(t.page, (p) => seen.push(p.next));
  assert.equal(t.calls.length, before + 1);
  assert.deepEqual(seen, [40]);
  assert.equal(t.infos.get(t.page, lineVersion(t.present(), t.page))?.status, "ready"); // 줄 정보 창고는 비우지 않는다
});

test("prepare: 요청이 나간 사이 끊기면 그 답으로 진행을 알리지 않고 던진다(수정 1)", async () => {
  let release!: (p: { next: number; total: number }) => void;
  const t = setup();
  const ctl = new AbortController();
  const seen: number[] = [];
  const engine = {
    lineInfo: async () => INFO,
    lineGlyphs: () => new Promise<{ next: number; total: number }>((r) => { release = r; }),
    lineJudge: async () => OK(),
  };
  const flow = createLineFlow({ store: t.store, engine: engine as never, infos: createLineInfoStore() });
  const pending = flow.prepare(t.page, (p) => seen.push(p.next), ctl.signal);
  await Promise.resolve();
  ctl.abort();
  release({ next: 40, total: 40 });
  await assert.rejects(pending);
  assert.equal(seen.length, 0);
  // 끊겼으니 다 만들었다고 기억하지 않는다 — 다음 prepare 는 다시 묻는다
  const again = flow.prepare(t.page, (p) => seen.push(p.next));
  await Promise.resolve();
  release({ next: 40, total: 40 });
  await again;
  assert.deepEqual(seen, [40]);
});

test("prepare: dispose 뒤에는 엔진에 묻지 않고 던진다", async () => {
  const t = setup();
  t.flow.dispose();
  await assert.rejects(t.flow.prepare(t.page, () => assert.fail("알리지 않는다")));
  assert.equal(t.calls.length, 0);
});

test("prepare: 끊기면 다음 요청을 보내지 않는다", async () => {
  const t = setup({ glyphs: [{ next: 16, total: 40 }, { next: 32, total: 40 }, { next: 40, total: 40 }] });
  const ctl = new AbortController();
  await assert.rejects(t.flow.prepare(t.page, () => ctl.abort(), ctl.signal));
  assert.equal(t.calls.filter((c) => c[0] === "glyphs").length, 1);
});

test("finish: 통과하면 이력 한 칸에 편집 값(줄·지문·글·갈래)을 넣는다", async () => {
  const t = setup({ judge: async () => OK(["shifted"]) });
  const j = await t.flow.finish(t.page, INFO.lines[1]!, "다라마");
  assert.equal(j.ok, true);
  assert.deepEqual(lineEditsOn(t.present(), t.page), [{ line: 1, print: INFO.lines[1]!.print, text: "다라마", verdict: { tags: ["shifted"], erased: 0, overflow: false } }]);
  const judge = t.calls.find((c) => c[0] === "judge")!;
  assert.deepEqual(judge.slice(3, 5), [{ line: 1, print: INFO.lines[1]!.print, text: "다라마" }, []]);
});

test("finish: 판정에 남는 글(text)이 있으면 친 글이 아니라 그 글을 저장하고 판정을 그대로 돌려준다", async () => {
  const t = setup({ judge: async () => OK(["shifted"], false, "다 라") });
  const j = await t.flow.finish(t.page, INFO.lines[1]!, "다  라 ");
  assert.deepEqual(j, OK(["shifted"], false, "다 라"));
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.text), ["다 라"]);
});

test("finish: unchanged + text(공백만 더 침)는 편집을 남기지 않는다", async () => {
  const t = setup({ judge: async () => OK([], true, "가나") });
  const before = t.present();
  await t.flow.finish(t.page, INFO.lines[0]!, "가나 ");
  assert.equal(t.present(), before);
  assert.deepEqual(t.present().lineEdits, {});
});

test("finish: 거절이면 상태가 그대로다", async () => {
  const t = setup({ judge: async () => ({ ok: false, reason: "glyph-missing", char: "힣" }) });
  const before = t.present();
  assert.deepEqual(await t.flow.finish(t.page, INFO.lines[0]!, "가힣"), { ok: false, reason: "glyph-missing", char: "힣" });
  assert.equal(t.present(), before);
});

test("finish: 원본과 같아졌으면 있던 편집을 없앤다", async () => {
  let answer = OK(["shifted"]);
  const t = setup({ judge: async () => answer });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다");
  answer = OK([], true);
  await t.flow.finish(t.page, INFO.lines[0]!, "가나");
  assert.deepEqual(t.present().lineEdits, {});
});

test("finish: 그대로(unchanged) 판정 뒤 편집이 없던 줄은 아무 칸도 생기지 않는다", async () => {
  const t = setup({ judge: async () => OK([], true) });
  const history = t.store.getState().doc!.history;
  await t.flow.finish(t.page, INFO.lines[0]!, "가나");
  assert.equal(t.store.getState().doc!.history, history);
  assert.deepEqual(lineEditsOn(t.present(), t.page), []);
});

test("finish: 다른 줄의 편집을 others 로 싣는다", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await t.flow.finish(t.page, INFO.lines[1]!, "다다");
  const second = t.calls.filter((c) => c[0] === "judge")[1]!;
  assert.deepEqual(second[4], [{ line: 0, print: INFO.lines[0]!.print, text: "가가" }]);
});

test("finish: 엔진 오류는 던지고 상태가 그대로다", async () => {
  const t = setup({ judge: async () => { throw new EngineError("internal", "x"); } });
  const before = t.present();
  await assert.rejects(t.flow.finish(t.page, INFO.lines[0]!, "가"));
  assert.equal(t.present(), before);
});

test("finish: 판정을 기다리는 사이 상태가 바뀌면 넣지 않고 stale 로 거절한다", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await Promise.resolve();
  t.store.dispatch({ type: "line-commit", page: t.page, edit: { line: 1, print: INFO.lines[1]!.print, text: "x", verdict: { tags: [], erased: 0, overflow: false } }, expected: t.present() });
  release(OK());
  const j = await pending;
  // 엔진의 conflict 와 가르는 화면 전용 까닭. 낭독은 거절 문구를 보이는 입력 칸이 한 번 한다(흐름은 line-status 를 내지 않는다 — 수정 1)
  assert.deepEqual(j, { ok: false, reason: "stale" });
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [1]);
  assert.equal(t.store.getState().lineStatus, null);
});

test("finish: 이력이 받지 않으면(끼워 넣는 중) stale 거절 — 화면은 칸을 닫지 않아 친 글을 잃지 않는다(수정 1 I-2 ①)", async () => {
  const t = setup();
  t.store.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
  assert.equal(t.store.getState().editLock, "inserting");
  const before = t.present();
  assert.deepEqual(await t.flow.finish(t.page, INFO.lines[0]!, "가가"), { ok: false, reason: "stale" });
  assert.equal(t.present(), before);
  assert.equal(t.store.getState().lineStatus, null);
});

test("finish: 그대로 판정이고 편집이 없던 줄은 그 ok 판정을 그대로 돌려준다(수정 1 I-2 ②)", async () => {
  const t = setup({ judge: async () => OK([], true) });
  assert.deepEqual(await t.flow.finish(t.page, INFO.lines[0]!, "가나"), OK([], true));
  assert.equal(t.store.getState().lineStatus, null);
});

test("finish: 이미 고친 줄을 다시 고칠 때 others 에 자기 줄이 빠진다(수정 1 I-2 ③)", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await t.flow.finish(t.page, INFO.lines[0]!, "가가가");
  const second = t.calls.filter((c) => c[0] === "judge")[1]!;
  assert.deepEqual(second[4], []);
});

test("finish: 같은 글로 다시 끝내면 이력이 그대로이고 ok 판정을 돌려준다(수정 1 I-1)", async () => {
  const t = setup({ judge: async () => OK(["shifted"]) });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다");
  const history = t.store.getState().doc!.history;
  assert.deepEqual(await t.flow.finish(t.page, INFO.lines[0]!, "가나다"), OK(["shifted"]));
  assert.equal(t.store.getState().doc!.history, history);
});

test("finish: 판정을 기다리는 사이 실행 취소로 같은 편집이 없어지면 stale — 같은 편집 검사보다 stale 검사가 앞이다(과제 13)", async () => {
  let hold = false;
  let release!: (j: LineJudgement) => void;
  const t = setup({ judge: () => (hold ? new Promise((r) => { release = r; }) : Promise.resolve(OK(["shifted"]))) });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다");
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.text), ["가나다"]);
  hold = true;
  const pending = t.flow.finish(t.page, INFO.lines[0]!, "가나다");
  await Promise.resolve();
  t.store.dispatch({ type: "undo" });
  release(OK(["shifted"]));
  // 같은 편집 검사가 앞이면 "이미 있다"로 ok 를 돌려주고 칸이 닫힌다 — 실행 취소로 편집은 사라졌는데 글을 잃는다
  assert.deepEqual(await pending, { ok: false, reason: "stale" });
  assert.deepEqual(lineEditsOn(t.present(), t.page), []);
});

test("걸러지지 않은 글은 엔진에 보내지 않는다", async () => {
  const t = setup();
  assert.deepEqual(await t.flow.judge(t.page, INFO.lines[0]!, "가\n나"), { ok: false, reason: "too-long" });
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 0);
});

test("revert: 그 줄의 편집을 없애고 알린다. 없던 줄이면 아무것도 하지 않는다", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가가");
  await t.flow.revert(t.page, 0); // 과제 8 부터 Promise — 알림은 연쇄가 끝난 뒤
  assert.deepEqual(t.present().lineEdits, {});
  assert.equal(t.store.getState().lineStatus?.text, "줄을 원래대로 돌렸습니다");
  const history = t.store.getState().doc!.history;
  await t.flow.revert(t.page, 0);
  assert.equal(t.store.getState().doc!.history, history);
});

test("accept: 미리보기가 실어 온 줄 정보를 그 판에 넣는다", async () => {
  const t = setup();
  t.flow.accept(t.page, t.present(), INFO);
  assert.deepEqual(t.infos.get(t.page, lineVersion(t.present(), t.page)), { status: "ready", info: INFO });
  await t.flow.load(t.page);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 0);
});

test("서식이 실린 편집은 판정의 others 와 줄 정보 읽기에 format 을 싣는다(4단계 B 과제 6 — 과제 1 Minor 5: 조건부로만)", async () => {
  const t = setup();
  const format = { color: "#ff0000" } as const;
  const edit = { line: 0, print: INFO.lines[0]!.print, text: "가나", verdict: { tags: [], erased: 0, overflow: false }, format };
  t.store.dispatch({ type: "line-commit", page: t.page, edit, expected: t.present() });
  assert.deepEqual(lineEditsOn(t.present(), t.page), [edit]);
  await t.flow.finish(t.page, INFO.lines[1]!, "다다");
  const judged = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.deepEqual(judged[4], [{ line: 0, print: INFO.lines[0]!.print, text: "가나", format }]);
  assert.equal(Object.hasOwn(judged[3] as object, "format"), false, "서식 없는 새 편집에는 format 키가 없다");
  await t.flow.load(t.page);
  const read = t.calls.filter((c) => c[0] === "info").at(-1)!;
  assert.deepEqual((read[4] as unknown[])[0], { line: 0, print: INFO.lines[0]!.print, text: "가나", format });
  assert.equal(Object.hasOwn((read[4] as object[])[1]!, "format"), false);
});

// ── 4단계 B 과제 8: 서식 흐름·되돌리기 연쇄(D24)·여러 쪽 한 칸 ──

const RED = { color: "#ff0000" } as const;
const V = (tags: ("erased" | "shifted" | "bold")[] = []) => ({ tags, erased: tags.includes("erased") ? 1 : 0, overflow: false });
/** 그 줄에 편집 값을 곧바로 넣는다(판정을 거친 것으로 친다) */
const put = (t: ReturnType<typeof setup>, n: number, text: string, verdict = V(), format?: typeof RED) =>
  t.store.dispatch({ type: "line-commit", page: t.page, edit: { line: n, print: INFO.lines[n]!.print, text, verdict, ...(format === undefined ? {} : { format }) }, expected: t.present() });
const INFO3: LinePageInfo = { lines: [line(0, "가나"), line(1, "다라"), line(2, "마바")], block: null };
/** 남는 편집으로 물은 줄 정보: 줄마다 verdict(null = 받아지지 않음) */
const infoWith = (verdicts: Record<number, ReturnType<typeof V> | null>): LinePageInfo =>
  ({ lines: INFO3.lines.map((l) => ({ ...l, verdict: verdicts[l.line] ?? null })), block: null });
const put3 = (t: ReturnType<typeof setup>, n: number, text: string, verdict = V()) =>
  t.store.dispatch({ type: "line-commit", page: t.page, edit: { line: n, print: INFO3.lines[n]!.print, text, verdict }, expected: t.present() });

test("finish 에 서식을 실으면 판정 요청의 edit.format 이고 편집 값에도 실린다 — 서식이 없으면 format 키가 없다(과제 1 Minor 5)", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가나", undefined, RED);
  const judged = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.deepEqual(judged[3], { line: 0, print: INFO.lines[0]!.print, text: "가나", format: RED });
  assert.deepEqual(lineEditsOn(t.present(), t.page)[0]!.format, RED);
  await t.flow.finish(t.page, INFO.lines[1]!, "다다", undefined, undefined);
  const plain = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.equal(Object.hasOwn(plain[3] as object, "format"), false);
  assert.equal(Object.hasOwn(lineEditsOn(t.present(), t.page)[1]!, "format"), false);
});

test("finish: 글을 모두 지운 줄에는 서식을 싣지 않는다(D1 — 엔진이 MALFORMED 로 던지지 않게)", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "", undefined, RED);
  const judged = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.equal(Object.hasOwn(judged[3] as object, "format"), false);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => [e.text, Object.hasOwn(e, "format")]), [["", false]]);
});

test("finish: 서식만 바뀌고 글이 원본과 같아도 흐름은 서식을 버리지 않는다 — unchanged 판단은 엔진이 한다(D3)", async () => {
  const t = setup({ judge: async () => OK([], false) });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나", undefined, RED);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => [e.text, e.format]), [["가나", RED]]);
});

test("judge: 초안의 서식을 판정 요청에 싣는다", async () => {
  const t = setup();
  await t.flow.judge(t.page, INFO.lines[0]!, "가나", undefined, { bold: true });
  assert.deepEqual((t.calls.at(-1)![3] as { format?: unknown }).format, { bold: true });
});

test("format(): 줄 층의 서식 바꾸기 → 지금 글 + 새 서식으로 판정, line-commit 한 칸. 거절이면 상태 그대로", async () => {
  let answer: LineJudgement = OK(["bold"]);
  const t = setup({ judge: async () => answer });
  put(t, 1, "다라마", V(["shifted"]));
  const past = t.store.getState().doc!.history.past.length;
  assert.deepEqual(await t.flow.format(t.page, INFO.lines[1]!, { bold: true }), OK(["bold"]));
  const judged = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.deepEqual(judged[3], { line: 1, print: INFO.lines[1]!.print, text: "다라마", format: { bold: true } }, "편집 글(줄 정보 글이 아니라)로 판정한다");
  assert.deepEqual(lineEditsOn(t.present(), t.page), [{ line: 1, print: INFO.lines[1]!.print, text: "다라마", verdict: V(["bold"]), format: { bold: true } }]);
  assert.equal(t.store.getState().doc!.history.past.length, past + 1);
  answer = { ok: false, reason: "format-mode" };
  const before = t.present();
  assert.deepEqual(await t.flow.format(t.page, INFO.lines[1]!, RED), { ok: false, reason: "format-mode" });
  assert.equal(t.present(), before);
});

test("format(): 편집이 없는 줄은 줄 정보의 글로, 서식을 없애 원본과 같아지면(unchanged) 편집을 없앤다", async () => {
  let answer: LineJudgement = OK();
  const t = setup({ judge: async () => answer });
  await t.flow.format(t.page, INFO.lines[0]!, RED);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => [e.text, e.format]), [["가나", RED]]);
  answer = OK([], true);
  await t.flow.format(t.page, INFO.lines[0]!, undefined);
  const judged = t.calls.filter((c) => c[0] === "judge").at(-1)!;
  assert.equal(Object.hasOwn(judged[3] as object, "format"), false, "서식을 없애면 format 키를 싣지 않는다");
  assert.deepEqual(t.present().lineEdits, {});
});

test("format(): 탭이 든 원본 줄은 엔진에 묻지 않고 tab-break(편집 글에는 탭을 둘 수 없다)", async () => {
  const t = setup();
  assert.deepEqual(await t.flow.format(t.page, line(0, "가\t나"), RED), { ok: false, reason: "tab-break" });
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 0);
});

test("format(): 판정을 기다리는 동안 그 줄은 바쁨 — 같은 줄의 두 번째 서식·되돌리기는 엔진에 묻지 않는다(중복 실행 막기, 과제 10 이 즉시 aria-disabled)", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const seen: boolean[] = [];
  const off = t.flow.subscribeBusy(() => seen.push(t.flow.busy(t.page, 0)));
  const first = t.flow.format(t.page, INFO.lines[0]!, RED);
  assert.equal(t.flow.busy(t.page, 0), true, "부르자마자 바쁨");
  assert.equal(t.flow.busy(t.page, 1), false);
  assert.deepEqual(await t.flow.format(t.page, INFO.lines[0]!, { bold: true }), { ok: false, reason: "stale" });
  const revert = t.flow.revert(t.page, 0); // 바쁜 동안의 되돌리기는 진행 중인 일을 기다릴 뿐이다
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 1);
  release(OK());
  await first;
  await revert;
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 0, "되돌리기는 엔진에 묻지 않았다");
  assert.equal(t.flow.busy(t.page, 0), false);
  assert.deepEqual(seen, [true, false]);
  off();
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.format), [RED]);
});

test("format(): 판정을 기다리는 사이 상태가 바뀌면 stale(A 의 규칙 그대로)", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.format(t.page, INFO.lines[0]!, RED);
  await Promise.resolve();
  put(t, 1, "x");
  release(OK());
  assert.deepEqual(await pending, { ok: false, reason: "stale" });
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [1]);
});

test("revert: 남는 편집이 없으면 엔진에 묻지 않고 그 줄만 되돌린다(A 그대로)", async () => {
  const t = setup();
  put(t, 0, "가가");
  await t.flow.revert(t.page, 0);
  assert.deepEqual(t.present().lineEdits, {});
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 0);
  assert.equal(t.store.getState().lineStatus?.text, "줄을 원래대로 돌렸습니다");
});

test("revert: 남는 편집이 받아지지 않으면 함께 빼고 한 칸·알림(D24) — 실행 취소 한 번에 모두 돌아온다", async () => {
  const t = setup({ info: async () => infoWith({ 2: V() }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  put3(t, 2, "마마");
  const before = t.present();
  const kept = lineEditsOn(before, t.page)[2]!;
  await t.flow.revert(t.page, 0);
  const read = t.calls.filter((c) => c[0] === "info").at(-1)!;
  assert.deepEqual(read.slice(1, 5), ["a", 0, 0, [{ line: 1, print: INFO3.lines[1]!.print, text: "다다" }, { line: 2, print: INFO3.lines[2]!.print, text: "마마" }]]);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [2]);
  assert.equal(lineEditsOn(t.present(), t.page)[0], kept, "바뀌지 않은 편집은 같은 객체(일련번호 그대로)");
  assert.equal(t.store.getState().lineStatus?.text, "원래대로 되돌렸습니다 — 함께 되돌린 줄 1개");
  t.store.dispatch({ type: "undo" });
  assert.equal(t.present(), before);
});

test("revert: 판정이 바뀐 남는 편집은 값의 verdict 를 새 판정으로 고친다(검사 6 이 서게)", async () => {
  const t = setup({ info: async () => infoWith({ 1: V(["shifted"]) }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다", V());
  await t.flow.revert(t.page, 0);
  assert.deepEqual(lineEditsOn(t.present(), t.page), [{ line: 1, print: INFO3.lines[1]!.print, text: "다다", verdict: V(["shifted"]) }]);
  assert.equal(t.store.getState().lineStatus?.text, "줄을 원래대로 돌렸습니다");
});

test("revert: 남는 편집의 서식은 그대로 간다 — format: undefined 키를 만들지 않는다", async () => {
  const t = setup({ info: async () => infoWith({ 1: V(["bold"]), 2: V() }) });
  put(t, 0, "가가");
  put(t, 1, "다라", V(), { color: "#ff0000" });
  t.store.dispatch({ type: "line-commit", page: t.page, edit: { line: 2, print: INFO3.lines[2]!.print, text: "마마", verdict: V() }, expected: t.present() });
  await t.flow.revert(t.page, 0);
  const edits = lineEditsOn(t.present(), t.page);
  assert.deepEqual(edits.map((e) => e.format), [RED, undefined]);
  assert.equal(Object.hasOwn(edits[1]!, "format"), false);
});

test("revert: 엔진 실패면 그 줄만 되돌린다(사용자 동작은 막지 않는다)", async () => {
  const t = setup({ info: async () => { throw new EngineError("internal", "x"); } });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  await t.flow.revert(t.page, 0);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [1]);
  assert.equal(t.store.getState().lineStatus?.text, "줄을 원래대로 돌렸습니다");
});

test("revert: 기다리는 사이 상태가 바뀌면 넣지 않고 stale 를 알린다(먼저 받은 편집이 이긴다)", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ info: () => new Promise((r) => { release = r; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  const pending = t.flow.revert(t.page, 0);
  assert.equal(t.flow.busy(t.page, 0), true);
  await Promise.resolve();
  put3(t, 2, "마마");
  const now = t.present();
  release(infoWith({ 1: V() }));
  await pending;
  assert.equal(t.present(), now);
  assert.equal(t.store.getState().lineStatus?.text, LINE_TEXT.stale);
  assert.equal(t.flow.busy(t.page, 0), false);
});

test("setMany: line-set 을 보내고 받아졌는지 돌려준다", () => {
  const t = setup();
  const expected = t.present();
  const edit = { line: 0, print: INFO.lines[0]!.print, text: "가가", verdict: V() };
  assert.equal(t.flow.setMany([{ page: t.page, edits: [edit] }], expected), true);
  assert.deepEqual(lineEditsOn(t.present(), t.page), [edit]);
  assert.equal(t.flow.setMany([{ page: t.page, edits: [] }], expected), false, "expected 가 지난 상태면 받지 않는다");
});

test("revert: 기다리는 동안 같은 줄의 두 번째 되돌리기는 엔진에 다시 묻지 않고 같은 일을 기다린다(중복 실행 막기)", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ info: () => new Promise((r) => { release = r; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  const past = t.store.getState().doc!.history.past.length;
  const a = t.flow.revert(t.page, 0);
  const b = t.flow.revert(t.page, 0);
  await Promise.resolve();
  release(infoWith({ 1: V() }));
  await Promise.all([a, b]);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1);
  assert.equal(t.store.getState().doc!.history.past.length, past + 1);
});

// ── 과제 8 수정 1: 편집을 빼는 모든 길이 되돌리기 연쇄를 탄다(I1), 서식 사전 거절(Minor) ──

test("finish: 원본대로 다시 친 줄(unchanged)도 되돌리기 연쇄 — 남는 편집을 다시 묶어 한 칸, 함께 뺀 수를 알린다(수정 1 I1)", async () => {
  const t = setup({ judge: async () => OK([], true), info: async () => infoWith({ 2: V() }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  put3(t, 2, "마마");
  const before = t.present();
  assert.deepEqual(await t.flow.finish(t.page, INFO3.lines[0]!, "가나"), OK([], true));
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [2]);
  assert.equal(t.store.getState().lineStatus?.text, "원래대로 되돌렸습니다 — 함께 되돌린 줄 1개");
  t.store.dispatch({ type: "undo" });
  assert.equal(t.present(), before, "한 칸");
});

test("format(undefined): 서식만 있던 줄의 서식을 지우면(unchanged) 연쇄 — 갈래가 바뀐 남는 편집을 고치고, 함께 뺀 것이 없으면 알리지 않는다(수정 1 I1)", async () => {
  const t = setup({ judge: async () => OK([], true), info: async () => infoWith({ 1: V(["shifted"]) }) });
  put(t, 0, "가나", V(), RED);
  put3(t, 1, "다다");
  await t.flow.format(t.page, INFO3.lines[0]!, undefined);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1);
  assert.deepEqual(lineEditsOn(t.present(), t.page), [{ line: 1, print: INFO3.lines[1]!.print, text: "다다", verdict: V(["shifted"]) }]);
  assert.equal(t.store.getState().lineStatus, null);
});

test("finish: unchanged 연쇄를 기다리는 사이 상태가 바뀌면 넣지 않고 stale(수정 1 I1)", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ judge: async () => OK([], true), info: () => new Promise((r) => { release = r; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  const pending = t.flow.finish(t.page, INFO3.lines[0]!, "가나");
  await new Promise((r) => setTimeout(r, 0));
  put3(t, 2, "마마");
  const now = t.present();
  release(infoWith({ 1: V() }));
  assert.deepEqual(await pending, { ok: false, reason: "stale" });
  assert.equal(t.present(), now);
});

test("revert: 줄 정보의 지문이 편집과 다른 줄은 같은 줄이 아니다 — 함께 뺀다(수정 1 Minor)", async () => {
  const t = setup({ info: async () => ({ lines: INFO3.lines.map((l) => ({ ...l, verdict: V(), print: l.line === 1 ? "ffffffffffffffff" : l.print })), block: null }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  put3(t, 2, "마마");
  await t.flow.revert(t.page, 0);
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [2]);
  assert.equal(t.store.getState().lineStatus?.text, "원래대로 되돌렸습니다 — 함께 되돌린 줄 1개");
});

test("revert: 기다리는 사이 문서가 바뀌면(reset) 새 문서에 알리지 않는다(수정 1 Minor 4)", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ info: () => new Promise((r) => { release = r; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  const pending = t.flow.revert(t.page, 0);
  await Promise.resolve();
  t.flow.reset();
  put3(t, 2, "마마");
  release(infoWith({ 1: V() }));
  await pending;
  assert.equal(t.store.getState().lineStatus, null);
});

test("format(): 편집 없는 줄의 사전 거절 — 1,000자를 넘는 원본은 too-long(tab-break 가 아니다), 고칠 수 없는 줄은 blocked. 엔진에 묻지 않는다(수정 1 Minor)", async () => {
  const t = setup();
  assert.deepEqual(await t.flow.format(t.page, line(0, "가".repeat(MAX_LINE_CHARS + 1)), RED), { ok: false, reason: "too-long" });
  assert.deepEqual(await t.flow.format(t.page, { ...line(1, "다라"), block: "vertical" }, RED), { ok: false, reason: "blocked", block: "vertical" });
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 0);
});

test("format(): 글을 모두 지운 줄에 서식을 주면 엔진에 묻지 않고 format-empty — 서식을 지우는 것(undefined)은 그대로 판정한다(수정 1 Minor 2)", async () => {
  const t = setup();
  put(t, 0, "");
  const before = t.present();
  assert.deepEqual(await t.flow.format(t.page, INFO.lines[0]!, RED), { ok: false, reason: "format-empty" });
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 0);
  assert.equal(t.present(), before);
  await t.flow.format(t.page, INFO.lines[0]!, undefined);
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 1);
});

// ── 과제 8 재검토 m1(과제 9 에서): 기다리는 사이 문서가 바뀌면(reset) 남는 길에서도 새 문서에 알리지 않는다 ──

test("revert: lineInfo 가 던지는 사이 reset — 그 줄만 되돌리는 길(only)도 새 문서에 알리지 않는다(과제 8 재검토 m1)", async () => {
  let fail!: (e: unknown) => void;
  const t = setup({ info: () => new Promise((_, rej) => { fail = rej; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  const pending = t.flow.revert(t.page, 0);
  await Promise.resolve();
  t.flow.reset();
  fail(new EngineError("internal", "x"));
  await pending;
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [1], "그 줄은 되돌렸다");
  assert.equal(t.store.getState().lineStatus, null);
});

test("finish: unchanged 연쇄의 줄 정보를 기다리는 사이 reset — 함께 뺀 줄이 있어도 새 문서에 알리지 않는다(과제 8 재검토 m1, line-flow r.current)", async () => {
  let release!: (i: LinePageInfo) => void;
  const t = setup({ judge: async () => OK([], true), info: () => new Promise((r) => { release = r; }) });
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  put3(t, 2, "마마");
  const pending = t.flow.finish(t.page, INFO3.lines[0]!, "가나");
  while (!t.calls.some((c) => c[0] === "info")) await new Promise((r) => setTimeout(r, 0));
  t.flow.reset();
  release(infoWith({ 2: V() }));
  assert.deepEqual(await pending, OK([], true));
  assert.deepEqual(lineEditsOn(t.present(), t.page).map((e) => e.line), [2], "함께 뺐다");
  assert.equal(t.store.getState().lineStatus, null);
});

// ---- 4단계 C 과제 10: 글꼴 선택을 편집에 싣기(D2 정규형) ----
const FONT = { key: "owned:sans-400" as const, tag: "imported" as const, name: "본고딕 보통" };
const ADDED: LineJudgement = { ok: true, verdict: { tags: ["imported"], erased: 0, overflow: false, added: 2, fontName: "본고딕 보통" }, unchanged: false };

test("judge·finish: 글꼴 선택을 판정 요청의 edit.font 로 싣고, 새 글자가 들어가면(added > 0) 편집 값에도 싣는다", async () => {
  const t = setup({ judge: async () => ADDED });
  await t.flow.judge(t.page, INFO.lines[0]!, "가나다", undefined, undefined, FONT);
  assert.deepEqual((t.calls.at(-1)![3] as { font?: unknown }).font, FONT);
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다", undefined, undefined, FONT);
  assert.deepEqual(lineEditsOn(t.present(), t.page)[0]!.font, FONT);
});

test("finish: 판정이 받아졌어도 added 가 0 이면 font 를 떼고 저장한다(정규형 D2). 글을 모두 지운 줄에는 싣지 않는다", async () => {
  const t = setup();
  await t.flow.finish(t.page, INFO.lines[0]!, "가나", undefined, undefined, FONT);
  assert.equal(Object.hasOwn((t.calls.at(-1)![3] as object), "font"), true, "판정에는 싣는다");
  assert.equal(Object.hasOwn(lineEditsOn(t.present(), t.page)[0]!, "font"), false);
  await t.flow.finish(t.page, INFO.lines[1]!, "", undefined, undefined, FONT);
  assert.equal(Object.hasOwn((t.calls.at(-1)![3] as object), "font"), false);
});

test("format(): 새 글자를 넣은 편집의 글꼴 선택을 그대로 싣는다(서식만 바꿔도 글꼴을 잃지 않는다)", async () => {
  const t = setup({ judge: async () => ADDED });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나다", undefined, undefined, FONT);
  await t.flow.format(t.page, INFO.lines[0]!, { bold: true });
  assert.deepEqual((t.calls.at(-1)![3] as { font?: unknown }).font, FONT);
  assert.deepEqual(lineEditsOn(t.present(), t.page)[0]!.font, FONT);
});

// ---- 4단계 C 과제 11 수정 2(I2): 고른 글꼴을 견준 적 없는 조각에 새 글자가 들어가면 끝내기는 가장 약한 갈래로 ----
const SLOT = (key: string) => ({ key, baseName: "NotoSansKR-Regular", embedded: true, kind: "type0" as const, serif: false, bold: false, judgeable: true });
const withSlots = (keys: string[], tag: "imported" | "fallback" = "imported"): LineJudgement =>
  ({ ok: true, verdict: { tags: [tag], erased: 0, overflow: false, added: keys.length, fontName: "본고딕 보통" }, unchanged: false, addedSlots: keys.map((k) => ({ slot: SLOT(k), chars: ["힣"] })) });

test("I2 finish: 조각 A 로 고른 imported 글꼴인데 판정이 조각 B 에도 새 글자를 넣었다고 하면, 갈래를 fallback 으로 낮춰 다시 판정하고 그것을 저장한다", async () => {
  const t = setup({ judge: async (...a: unknown[]) => withSlots(["a:1 0 R", "a:2 0 R"], (a[2] as { font: { tag: "imported" | "fallback" } }).font.tag) });
  const j = await t.flow.finish(t.page, INFO.lines[0]!, "가나힣힣", undefined, undefined, FONT, ["a:1 0 R"]);
  assert.equal(j.ok, true);
  const fonts = t.calls.filter((c) => c[0] === "judge").map((c) => (c[3] as { font?: { tag: string } }).font?.tag);
  assert.deepEqual(fonts, ["imported", "fallback"]);
  assert.deepEqual(lineEditsOn(t.present(), t.page)[0]!.font, { ...FONT, tag: "fallback" });
  assert.ok(!lineEditsOn(t.present(), t.page)[0]!.verdict.tags.includes("imported"), "가져온 글자가 저장되지 않는다");
});

test("I2 finish: 새 글자의 조각이 모두 고를 때의 조각 안이면 그대로(한 번만 판정). 조각을 넘기지 않으면(다른 호출자) 보지 않는다", async () => {
  const t = setup({ judge: async () => withSlots(["a:1 0 R"]) });
  await t.flow.finish(t.page, INFO.lines[0]!, "가나힣", undefined, undefined, FONT, ["a:1 0 R"]);
  assert.equal(t.calls.filter((c) => c[0] === "judge").length, 1);
  assert.deepEqual(lineEditsOn(t.present(), t.page)[0]!.font, FONT);
  const u = setup({ judge: async () => withSlots(["a:1 0 R", "a:2 0 R"]) });
  await u.flow.finish(u.page, INFO.lines[0]!, "가나힣", undefined, undefined, FONT);
  assert.deepEqual(lineEditsOn(u.present(), u.page)[0]!.font, FONT);
});

test("그림 편집이 있는 쪽(5단계 A D12′): 판정·줄 정보는 그림 편집을 싣는다(판정은 회전 없이 — 최종 검토 I1). 판은 그림 편집도 본다", async () => {
  const t = setup();
  const img = { draw: 0, print: "00000000000000a0", removed: true as const };
  const before = lineVersion(t.present(), t.page);
  t.store.dispatch({ type: "commit", next: rotatePages(putImageEdit(t.present(), t.page, img), [t.page], 90) });
  assert.notEqual(lineVersion(t.present(), t.page), `90#`);
  assert.notEqual(lineVersion(t.present(), t.page), before);
  await t.flow.load(t.page);
  const info = t.calls.find((c) => c[0] === "info")!;
  assert.deepEqual(info.slice(1, 7), ["a", 0, 90, [], undefined, [img]]);
  await t.flow.judge(t.page, INFO.lines[0]!, "새");
  const judge = t.calls.find((c) => c[0] === "judge")!;
  assert.deepEqual(judge[6], [img]);
});

test("그림 편집이 없는 쪽은 요청이 지금과 같다(그림 인자를 싣지 않는다)", async () => {
  const t = setup();
  await t.flow.load(t.page);
  await t.flow.judge(t.page, INFO.lines[0]!, "새");
  assert.equal(t.calls.find((c) => c[0] === "info")!.length, 5);
  assert.equal(t.calls.find((c) => c[0] === "judge")!.length, 6);
});

test("적용된 가리기 영역이 있는 쪽은 줄 정보 요청에 그 사각형(쪽 공간)을 싣고 새 판으로 다시 읽는다 — 적용하지 않은 영역은 싣지 않는다(5단계 B1 C2)", async () => {
  const t = setup();
  await t.flow.load(t.page);
  const added = addRedaction(t.present(), t.page, [10, 20, 30, 40])!;
  t.store.dispatch({ type: "commit", next: added.state });
  await t.flow.load(t.page);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1); // 적용하지 않은 영역은 판을 바꾸지 않는다
  t.store.dispatch({ type: "commit", next: markApplied(t.present(), { [t.page]: [added.id] }) });
  await t.flow.load(t.page);
  const infos = t.calls.filter((c) => c[0] === "info");
  assert.equal(infos.length, 2); // 가리기 전 줄 정보를 다시 쓰지 않는다
  assert.deepEqual(infos[1]!.slice(1, 8), ["a", 0, 0, [], undefined, undefined, [[10, 20, 30, 40]]]);
});

test("accept: 적용된 가리기 영역이 있는 쪽은 미리보기 줄 정보를 넣지 않는다 — 줄 정보 요청의 결과만 쓴다(과제 8 수정 1 — C2 겹쳐 지키기)", async () => {
  const t = setup();
  const added = addRedaction(t.present(), t.page, [10, 20, 30, 40])!;
  t.store.dispatch({ type: "commit", next: markApplied(added.state, { [t.page]: [added.id] }) });
  const version = lineVersion(t.present(), t.page);
  t.flow.accept(t.page, t.present(), INFO);
  assert.equal(t.infos.get(t.page, version), undefined);
  const loaded = await t.flow.load(t.page);
  t.flow.accept(t.page, t.present(), { lines: [line(0, "옛 글")], block: null });
  assert.deepEqual(t.infos.get(t.page, version), loaded); // 읽은 칸을 덮어쓰지 않는다
});

// 5단계 D 과제 12(D31·GC16·GC19): 문단 편집이 있는 쪽의 줄 요청은 그 쪽의 문단 편집을 싣는다. 없으면 요청이 지금과 같다
const PARA = { lines: [5, 6], prints: ["b".repeat(16), "c".repeat(16)], text: "문단 글", verdict: { lines: 2, grown: 0, overlap: false } };
const PARA_INPUT = { lines: [5, 6], prints: ["b".repeat(16), "c".repeat(16)], text: "문단 글" };
const putPara = (t: ReturnType<typeof setup>) => t.store.dispatch(commitAction(t.present(), t.page, PARA)!);

test("문단 편집이 있는 쪽의 줄 판정·줄 정보 요청은 paragraphs 를 싣는다, 없으면 인자 수가 지금과 같다(D31·GC16)", async () => {
  const plain = setup();
  await plain.flow.load(plain.page);
  await plain.flow.judge(plain.page, INFO.lines[0]!, "새");
  assert.equal(plain.calls.find((c) => c[0] === "info")!.length, 5);
  assert.equal(plain.calls.find((c) => c[0] === "judge")!.length, 6);
  const t = setup();
  putPara(t);
  await t.flow.load(t.page);
  await t.flow.judge(t.page, INFO.lines[0]!, "새");
  const info = t.calls.find((c) => c[0] === "info")!;
  assert.deepEqual(info.slice(1), ["a", 0, 0, [], undefined, undefined, undefined, [PARA_INPUT]]);
  const judge = t.calls.find((c) => c[0] === "judge")!;
  assert.deepEqual(judge.slice(5), [undefined, undefined, [PARA_INPUT], undefined]);
});

test("문단 편집이 있는 쪽의 줄 판정은 적용된 가리기 영역도 싣는다(F4 — D35·GC19)", async () => {
  const t = setup();
  putPara(t);
  const added = addRedaction(t.present(), t.page, [10, 20, 30, 40])!;
  t.store.dispatch({ type: "commit", next: markApplied(added.state, { [t.page]: [added.id] }) });
  await t.flow.judge(t.page, INFO.lines[0]!, "새");
  await t.flow.load(t.page);
  const judge = t.calls.find((c) => c[0] === "judge")!;
  assert.deepEqual(judge.slice(7), [[PARA_INPUT], [[10, 20, 30, 40]]]);
  const info = t.calls.find((c) => c[0] === "info")!;
  assert.deepEqual(info.slice(7), [[[10, 20, 30, 40]], [PARA_INPUT]]);
});

test("문단 편집이 있는 쪽의 서식 바꾸기·되돌리기 연쇄도 문단을 싣는다(D31) — 없으면 되돌리기의 줄 정보 인자 수가 지금과 같다", async () => {
  const plain = setup({ info: async () => infoWith({ 1: V() }) });
  put3(plain, 0, "가가");
  put3(plain, 1, "다다");
  await plain.flow.revert(plain.page, 0);
  assert.equal(plain.calls.filter((c) => c[0] === "info").at(-1)!.length, 5);
  const t = setup({ info: async () => infoWith({ 1: V() }) });
  putPara(t);
  put3(t, 0, "가가");
  put3(t, 1, "다다");
  await t.flow.format(t.page, INFO3.lines[1]!, RED);
  assert.deepEqual(t.calls.filter((c) => c[0] === "judge").at(-1)!.slice(7), [[PARA_INPUT], undefined]);
  await t.flow.revert(t.page, 0);
  assert.deepEqual(t.calls.filter((c) => c[0] === "info").at(-1)!.slice(5), [undefined, undefined, undefined, [PARA_INPUT]]);
});
