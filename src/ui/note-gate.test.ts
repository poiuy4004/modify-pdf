// 과제 16 브라우저 확인: 메모 창이 열린 동안의 머리 단추·편집 동작 — 텍스트 상자 쓰기 문(writing-gate.ts)과 같은 규칙.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createNoteSessionStore } from "./note-session.ts";
import { createTextSessionStore } from "./text-session.ts";
import { NOTE_HISTORY_REASON, gateActions, lineAwareDropped, writingSession } from "./note-gate.ts";
import { installWritingGate, writingEditStatus, WRITING_HISTORY_REASON } from "./writing-gate.ts";
import type { EditActions, EditStatus } from "./edit-actions.ts";
import { LINE_TEXT } from "../app/line-text.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

type Listener = (e: never) => void;

function fakeWindow() {
  const on = new Map<string, Listener>();
  return { on, addEventListener: (t: string, l: Listener) => void on.set(t, l), removeEventListener: (t: string) => void on.delete(t) };
}

function el(tags: Record<string, boolean>) {
  const node = {
    isConnected: true, clicks: 0,
    closest: (sel: string) => (sel.split(",").some((s) => tags[s.trim()] === true) ? node : null),
    click() { node.clicks++; },
  };
  return node;
}

const ev = (target: unknown) => {
  const e = { target, detail: 0, prevented: false, preventDefault() { e.prevented = true; }, stopPropagation() {} };
  return e;
};

const NOTE = { page: "p", id: null, at: { x: 1, y: 2 }, text: "" };

test("writingSession: 텍스트 상자나 메모 창 중 하나라도 열려 있으면 쓰는 중(메모는 늘 editing), 둘 중 어느 쪽이 바뀌어도 알린다", () => {
  const text = createTextSessionStore(), notes = createNoteSessionStore();
  const s = writingSession(text, notes);
  assert.equal(s.get(), null);
  let n = 0;
  const off = s.subscribe(() => void n++);
  notes.open(NOTE);
  assert.deepEqual(s.get()?.status, { kind: "editing" });
  notes.end();
  assert.equal(s.get(), null);
  assert.equal(n, 2);
  off();
  notes.open(NOTE);
  assert.equal(n, 2, "뗀 뒤에는 알리지 않는다");
});

test("메모 창이 열린 채 [실행 취소]를 누르면: 누르기에서 메모가 commit 되고(바깥 누르기) 그 click 은 먹는다 — 방금 쓴 메모를 되돌리지 않는다", () => {
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore();
  installWritingGate(win as never, writingSession(text, notes));
  notes.open(NOTE);
  const undo = el({ button: true, "[data-writing-block]": true });
  win.on.get("pointerdown")!(ev(undo) as never);
  notes.end(); // useNoteOutside 가 같은 누르기에서 commit 하고 닫는다
  const click = ev(undo);
  win.on.get("click")!(click as never);
  assert.equal(click.prevented, true);
  assert.equal(undo.clicks, 0);
});

test("메모 창이 열린 채 다른 머리 단추(쪽 회전 등)를 누르면 메모를 먼저 저장한 뒤 그 단추가 돈다", () => {
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore();
  installWritingGate(win as never, writingSession(text, notes));
  notes.open(NOTE);
  const rotate = el({ button: true });
  win.on.get("pointerdown")!(ev(rotate) as never);
  notes.end();
  win.on.get("click")!(ev(rotate) as never);
  assert.equal(rotate.clicks, 1);
});

test("메모 창 안의 단추([닫기])는 문이 손대지 않는다", () => {
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore();
  installWritingGate(win as never, writingSession(text, notes));
  notes.open(NOTE);
  const close = el({ button: true, ".note-popover": true });
  win.on.get("pointerdown")!(ev(close) as never);
  const click = ev(close);
  win.on.get("click")!(click as never);
  assert.equal(click.prevented, false);
});

test("writingEditStatus: 메모를 쓰는 중이면 그 이유", () => {
  const st = { canUndo: true, canRedo: false, locked: null } as unknown as EditStatus;
  assert.equal(writingEditStatus(st, true, NOTE_HISTORY_REASON)?.locked, NOTE_HISTORY_REASON);
  assert.equal(writingEditStatus(st, true)?.locked, WRITING_HISTORY_REASON);
});

test("gateActions: 메모 창이 열려 있으면 실행 취소·다시 실행은 하지 않고, 내려받기·파일 열기는 메모를 닫아(commit) 저장한 뒤 한다", () => {
  const text = createTextSessionStore(), notes = createNoteSessionStore();
  const log: string[] = [];
  const base = {
    undo: () => void log.push("undo"), redo: () => void log.push("redo"), download: () => void log.push("download"),
    openFiles: () => void log.push("open"),
  } as unknown as EditActions;
  const finish = () => {
    log.push(notes.get() !== null ? "close-note" : "finish-text");
    notes.end();
  };
  const a = gateActions(base, writingSession(text, notes), finish);
  notes.open(NOTE);
  a.undo();
  a.redo();
  assert.deepEqual(log, []);
  a.download();
  assert.deepEqual(log, ["close-note", "download"]);
  a.undo();
  assert.deepEqual(log, ["close-note", "download", "undo"]);
});

test("gateActions: 쓰는 중 막힌 실행 취소·다시 실행(단축키)은 까닭을 한 번씩 알린다(검토 Minor 9), 쓰지 않으면 알리지 않는다", () => {
  const text = createTextSessionStore(), notes = createNoteSessionStore();
  const told: string[] = [], log: string[] = [];
  const base = { undo: () => void log.push("undo"), redo: () => void log.push("redo") } as unknown as EditActions;
  const a = gateActions(base, writingSession(text, notes), () => notes.end(), () => void told.push(NOTE_HISTORY_REASON));
  notes.open(NOTE);
  a.undo();
  a.redo();
  assert.deepEqual(told, [NOTE_HISTORY_REASON, NOTE_HISTORY_REASON]);
  notes.end();
  a.undo();
  assert.deepEqual(told.length, 2);
  assert.deepEqual(log, ["undo"]);
});

test("gateActions: 텍스트 상자 받기 실패로 미뤄 둔 내려받기·파일 열기는 하지 않고 동작별 까닭을 한 번 알린다(과제 15 재검토 새 지적 1)", async () => {
  const { DROPPED_DOWNLOAD_TEXT, DROPPED_OPEN_TEXT } = await import("./note-gate.ts");
  const text = createTextSessionStore(), notes = createNoteSessionStore();
  const told: string[] = [], log: string[] = [];
  const base = { download: () => void log.push("download"), openFiles: () => void log.push("open") } as unknown as EditActions;
  const a = gateActions(base, writingSession(text, notes), () => {}, () => {}, (t) => void told.push(t));
  text.start({ page: "p", id: null, text: "글" } as never);
  text.setStatus({ kind: "failed", text: "x" } as never);
  a.download();
  a.openFiles([]);
  assert.deepEqual(log, []);
  assert.deepEqual(told, [DROPPED_DOWNLOAD_TEXT, DROPPED_OPEN_TEXT]);
});

// ── 4단계 A 과제 13: 줄을 고치는 중도 쓰는 중(스펙 5.2) ──

const LINE = lineInfoOf({ line: 0, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });

test("writingSession: 줄 초안의 상태 → 문의 상태(editing·judging → editing, settling → waiting, refused·failed → failed), 초안이 없으면 기존 답", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const text = createTextSessionStore(), notes = createNoteSessionStore(), lines = createLineSession();
  const s = writingSession(text, notes, lines);
  assert.equal(s.get(), null);
  let n = 0;
  const off = s.subscribe(() => void n++);
  lines.start("p", LINE);
  assert.deepEqual(s.get(), { status: { kind: "editing" } });
  for (const [status, kind] of [["judging", "editing"], ["settling", "waiting"], ["refused", "failed"], ["failed", "failed"], ["editing", "editing"]] as const) {
    lines.patch({ status });
    assert.deepEqual(s.get(), { status: { kind } }, status);
  }
  lines.end();
  assert.equal(s.get(), null);
  assert.ok(n >= 6, "줄 세션이 바뀌어도 알린다");
  off();
  notes.open(NOTE);
  assert.deepEqual(s.get()?.status, { kind: "editing" }, "메모 창 — 기존 답 그대로");
});

test("writingSession: 텍스트 세션과 줄 초안이 함께 있으면 텍스트가 이긴다(기존 차례)", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const text = createTextSessionStore(), notes = createNoteSessionStore(), lines = createLineSession();
  const s = writingSession(text, notes, lines);
  lines.start("p", LINE);
  lines.patch({ status: "settling" });
  text.start({ page: "p", id: null, text: "글" } as never);
  assert.equal(s.get(), text.get());
});

test("줄을 고치는 중 [실행 취소]: 막는 단추라 다시 누르지 않는다. 다른 머리 단추는 끝낸 뒤 다시 누른다. 거절 상태면 먹기만 한다", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore(), lines = createLineSession();
  installWritingGate(win as never, writingSession(text, notes, lines));
  lines.start("p", LINE);
  const rotate = el({ button: true });
  win.on.get("pointerdown")!(ev(rotate) as never);
  lines.patch({ status: "settling" }); // 바깥 누르기가 끝내기를 시작
  const click = ev(rotate);
  win.on.get("click")!(click as never);
  assert.equal(click.prevented, true);
  lines.end("done"); // 미리보기가 그려져 닫힘
  assert.equal(rotate.clicks, 1);
  lines.start("p", LINE);
  lines.patch({ status: "refused", judgement: { ok: false, reason: "glyph-missing" } });
  const other = el({ button: true });
  win.on.get("pointerdown")!(ev(other) as never);
  win.on.get("click")!(ev(other) as never);
  lines.end();
  assert.equal(other.clicks, 0, "거절 상태의 누름은 먹기만");
});

const REFUSED = { ok: false, reason: "glyph-missing", missing: ["힣"] } as never;

test("과제 13 수정 1 I1: 미리 판정이 거절(stale 아님)이면 editing 이어도 문에는 failed — 끝낼 수 없다. stale 이거나 판정 까닭이 stale 이면 editing", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const lines = createLineSession();
  const s = writingSession(undefined, undefined, lines);
  lines.start("p", LINE);
  lines.patch({ text: "가나힣", judgement: REFUSED, stale: false });
  assert.deepEqual(s.get(), { status: { kind: "failed" } });
  lines.patch({ stale: true });
  assert.deepEqual(s.get(), { status: { kind: "editing" } }, "글을 고쳐 판정이 흐려지면 다시 쓰는 중");
  lines.patch({ stale: false, judgement: { ok: false, reason: "stale" } as never });
  assert.deepEqual(s.get(), { status: { kind: "editing" } }, "stale 거절은 끝낼 수 있다");
  lines.patch({ status: "settling", judgement: REFUSED });
  assert.deepEqual(s.get(), { status: { kind: "waiting" } }, "끝내는 중은 기다림");
});

test("과제 13 수정 1 I1: 검토자 재현 — 미리 판정 거절 중 누른 [회전]·내려받기는 Esc(버리기) 뒤에도 돌지 않고, 내려받기는 줄 문구로 알린다", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const { LINE_TEXT } = await import("../app/line-text.ts");
  const win = fakeWindow(), lines = createLineSession();
  const gate = writingSession(undefined, undefined, lines);
  installWritingGate(win as never, gate);
  const told: string[] = [], log: string[] = [];
  const base = { download: () => void log.push("download"), openFiles: () => void log.push("open") } as unknown as EditActions;
  const a = gateActions(base, gate, () => {}, () => {}, (t) => void told.push(t), lineAwareDropped(gate));
  lines.start("p", LINE);
  lines.patch({ text: "가나힣", judgement: REFUSED, stale: false });
  const rotate = el({ button: true });
  win.on.get("pointerdown")!(ev(rotate) as never);
  const click = ev(rotate);
  win.on.get("click")!(click as never);
  assert.equal(click.prevented, true, "누름은 먹는다");
  a.download();
  lines.end(); // Esc — 버리기
  assert.equal(rotate.clicks, 0);
  assert.deepEqual(log, []);
  assert.deepEqual(told, [LINE_TEXT.droppedDownload]);
});

test("과제 13 수정 1 I1: 쓰는 중(거절 아님)에 미룬 내려받기는 끝내기로 닫히면 돌고, Esc 로 끝나면 버리고 줄 문구로 알린다", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const { LINE_TEXT } = await import("../app/line-text.ts");
  const lines = createLineSession();
  const gate = writingSession(undefined, undefined, lines);
  const told: string[] = [], log: string[] = [];
  const base = { download: () => void log.push("download"), openFiles: () => void log.push("open") } as unknown as EditActions;
  const a = gateActions(base, gate, () => lines.patch({ status: "settling" }), () => {}, (t) => void told.push(t), lineAwareDropped(gate));
  lines.start("p", LINE);
  a.download();
  lines.end("done");
  assert.deepEqual(log, ["download"]);
  lines.start("p", LINE);
  a.openFiles([]);
  lines.end();
  assert.deepEqual(log, ["download"]);
  assert.deepEqual(told, [LINE_TEXT.droppedOpen]);
});

test("과제 13 수정 1 I1: 텍스트 상자의 버림 문구는 그대로(줄을 고친 적이 있어도)", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const { DROPPED_DOWNLOAD_TEXT } = await import("./note-gate.ts");
  const text = createTextSessionStore(), lines = createLineSession();
  const gate = writingSession(text, undefined, lines);
  const told: string[] = [];
  const base = { download: () => {}, openFiles: () => {} } as unknown as EditActions;
  const a = gateActions(base, gate, () => {}, () => {}, (t) => void told.push(t), lineAwareDropped(gate));
  lines.start("p", LINE);
  lines.end();
  text.start({ page: "p", id: null, text: "글" } as never);
  text.setStatus({ kind: "failed", text: "x" } as never);
  a.download();
  assert.deepEqual(told, [DROPPED_DOWNLOAD_TEXT]);
});

// 5단계 D 과제 14 고침 2·3회차(G1·R2-I1): 열린 문단 편집은 쓰는 중이다 — 문단 전용 갈래 held. 보기 누르기는 지나가고, 바꾸는 단추(PARAGRAPH_BLOCK_ATTR)만
// 먹고 까닭을 알린다. 실행 취소·다시 실행은 막고, 내려받기·열기는 하지 않고 알린다
const PARA = { page: "p", chain: [1, 2], lines: [1, 2], text: "글", taken: [], reopened: false };
const BLOCK = "[data-paragraph-block]";

test("writingSession: 문단 편집이 열려 있으면 쓰는 중(held), 닫히면 기존 답, 문단이 바뀌어도 알린다", async () => {
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const text = createTextSessionStore(), notes = createNoteSessionStore(), para = createParagraphSession();
  const s = writingSession(text, notes, undefined, para);
  let told = 0;
  s.subscribe(() => void told++);
  assert.equal(s.get(), null);
  para.open(PARA as never);
  assert.equal(s.get()?.status.kind, "held");
  assert.equal(s.source(), "line");
  assert.equal(told, 1);
  para.close();
  assert.equal(s.get(), null);
});

test("gateActions: 문단 편집이 열린 동안 실행 취소·다시 실행은 막고 까닭을, 내려받기·열기는 하지 않고 줄·문단 버림 문구를 알린다", async () => {
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const text = createTextSessionStore(), notes = createNoteSessionStore(), para = createParagraphSession();
  const log: string[] = [];
  const base = {
    undo: () => void log.push("undo"), redo: () => void log.push("redo"), download: () => void log.push("download"), openFiles: () => void log.push("open"),
  } as unknown as EditActions;
  const gate = writingSession(text, notes, undefined, para);
  const a = gateActions(base, gate, () => void log.push("finish"), () => void log.push("blocked"), (t) => void log.push(t), lineAwareDropped(gate));
  para.open(PARA as never);
  a.undo();
  a.redo();
  a.download();
  a.openFiles([] as never);
  assert.deepEqual(log, ["blocked", "blocked", LINE_TEXT.droppedDownload, LINE_TEXT.droppedOpen]);
  assert.match(LINE_TEXT.droppedDownload, /줄·문단/);
  para.close();
  a.undo();
  a.download();
  assert.deepEqual(log.slice(4), ["undo", "download"]);
});

test("held: 보기 단추 누르기는 그대로 지나가고, 표지 단추는 먹고 까닭을 알린다(속성 패널 안이어도), 문단 칸 안 단추는 손대지 않는다", async () => {
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore(), para = createParagraphSession();
  let held = 0;
  installWritingGate(win as never, writingSession(text, notes, undefined, para), () => void held++);
  para.open(PARA as never);
  const press = (tags: Record<string, boolean>) => {
    const b = el({ button: true, ...tags });
    win.on.get("pointerdown")!(ev(b) as never);
    const e = ev(b);
    win.on.get("click")!(e as never);
    return e.prevented;
  };
  assert.equal(press({}), false); // 배율·찾기 열기 등
  assert.equal(held, 0);
  assert.equal(press({ [BLOCK]: true }), true); // 쪽 돌리기 등
  assert.equal(held, 1);
  assert.equal(press({ [BLOCK]: true, ".editor__props": true }), true);
  assert.equal(held, 2);
  assert.equal(press({ ".paragraph-editor": true }), false);
  assert.equal(press({ "[data-writing-block]": true }), false); // 실행 취소 단추는 누르기를 먹지 않는다 — 감싼 동작(gateActions)이 막고 까닭을 알린다
  assert.equal(held, 2);
});

test("문단 편집이 없으면 문은 그대로: 표지 단추도 지나가고 까닭을 알리지 않는다", async () => {
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const win = fakeWindow(), text = createTextSessionStore(), notes = createNoteSessionStore(), para = createParagraphSession();
  let held = 0;
  installWritingGate(win as never, writingSession(text, notes, undefined, para), () => void held++);
  const b = el({ button: true, [BLOCK]: true });
  win.on.get("pointerdown")!(ev(b) as never);
  const e = ev(b);
  win.on.get("click")!(e as never);
  assert.equal(e.prevented, false);
  assert.equal(held, 0);
});

// 5단계 D 최종 검토 I1: 다른 쓰기 세션(텍스트 상자·다른 쪽 줄 초안)이 문단 세션과 함께 열려 있을 때. 그 세션이 끝나 held 로 넘어가면 끝난 것으로
// 친다 — 미뤄 둔 누르기는 바로 다시 누르고(다시 누른 click 은 held 갈래를 지난다), 내려받기는 바로 버림 문구를 낸다. 문단을 닫을 때 뒤늦게 돌지 않는다

/** button.click() 이 창의 click 듣개(가로채기 단계)를 거치는 단추 — 먹히지 않은 click 만 센다 */
function liveButton(win: ReturnType<typeof fakeWindow>, tags: Record<string, boolean>) {
  const node = {
    isConnected: true, clicks: 0,
    closest: (sel: string) => (sel.split(",").some((s) => tags[s.trim()] === true) ? node : null),
    click() {
      const e = ev(node);
      win.on.get("click")!(e as never);
      if (!e.prevented) node.clicks++;
    },
  };
  return node;
}

/** 쓰는 중에 단추를 누른다(누르기가 끝내기를 시작 — 끝내기는 비동기라 click 이 세션이 닫히기 전에 온다). 먹혔는가 */
function pressWhileWriting(win: ReturnType<typeof fakeWindow>, b: { closest(sel: string): unknown }, startFinish: () => void): boolean {
  win.on.get("pointerdown")!(ev(b) as never);
  startFinish();
  const e = ev(b);
  win.on.get("click")!(e as never);
  return e.prevented;
}

async function boxAndParagraph() {
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const win = fakeWindow(), text = createTextSessionStore(), para = createParagraphSession();
  const gate = writingSession(text, undefined, undefined, para);
  let held = 0;
  installWritingGate(win as never, gate, () => void held++);
  para.open(PARA as never);
  text.start({ page: "q", id: null, text: "글" } as never);
  return { win, text, para, gate, held: () => held };
}

test("최종 검토 I1 ①: 텍스트 상자 + 문단 세션 — 보기 단추는 상자 commit(held 로 넘어감) 직후 다시 눌리고, 문단을 닫아도 더 눌리지 않는다", async () => {
  const { win, text, para, held } = await boxAndParagraph();
  const zoom = liveButton(win, { button: true });
  assert.equal(pressWhileWriting(win, zoom, () => text.setStatus({ kind: "waiting" })), true, "쓰는 중 누르기는 먹는다");
  assert.equal(zoom.clicks, 0);
  text.end(); // 끝내기 끝 — 문단 세션이 남아 held
  assert.equal(zoom.clicks, 1, "held 로 넘어가면 끝난 것 — 다시 눌린 click 은 held 갈래를 지난다");
  para.close();
  assert.equal(zoom.clicks, 1);
  assert.equal(held(), 0);
});

test("최종 검토 I1 ②: 같은 조건의 표지 단추(data-paragraph-block) — commit 뒤 held 알림 1번, 눌리지 않고, 문단을 닫아도 눌리지 않는다", async () => {
  const { win, text, para, held } = await boxAndParagraph();
  const del = liveButton(win, { button: true, [BLOCK]: true });
  assert.equal(pressWhileWriting(win, del, () => text.setStatus({ kind: "waiting" })), true);
  text.end();
  assert.equal(held(), 1, "다시 누른 click 은 held 갈래에서 먹히고 까닭을 알린다");
  assert.equal(del.clicks, 0);
  para.close();
  assert.equal(del.clicks, 0, "문단을 끝내는 순간 쪽이 지워지지 않는다");
  assert.equal(held(), 1);
});

test("최종 검토 I1 ③: 같은 조건의 내려받기 — commit 직후 줄·문단 버림 문구를 알리고 내려받지 않는다. 문단을 닫을 때 다시 뜨지 않는다", async () => {
  const { text, para, gate } = await boxAndParagraph();
  const log: string[] = [];
  const base = { download: () => void log.push("download"), openFiles: () => void log.push("open") } as unknown as EditActions;
  const a = gateActions(base, gate, () => text.setStatus({ kind: "waiting" }), () => {}, (t) => void log.push(t), lineAwareDropped(gate));
  a.download();
  assert.deepEqual(log, [], "상자를 끝내는 중 — 아직 아무 일도 없다");
  text.end();
  assert.deepEqual(log, [LINE_TEXT.droppedDownload], "held 에서 내려받기를 거절하는 것과 같은 결과");
  para.close();
  assert.deepEqual(log, [LINE_TEXT.droppedDownload]);
});

test("최종 검토 I1 ④: 다른 쪽 줄 초안 + 문단 세션 — 줄을 끝내기로 닫으면 다시 눌리고, Esc 로 버리면 다시 누르지 않는다(문단을 닫아도)", async () => {
  const { createLineSession } = await import("./line-session.ts");
  const { createParagraphSession } = await import("./paragraph-session.ts");
  const win = fakeWindow(), lines = createLineSession(), para = createParagraphSession();
  installWritingGate(win as never, writingSession(undefined, undefined, lines, para));
  para.open(PARA as never);
  lines.start("q", LINE);
  const zoom = liveButton(win, { button: true });
  assert.equal(pressWhileWriting(win, zoom, () => lines.patch({ status: "settling" })), true);
  lines.end("done");
  assert.equal(zoom.clicks, 1, "끝내기로 닫힘 — held 로 넘어가도 끝난 것");
  lines.start("q", LINE);
  const fit = liveButton(win, { button: true });
  assert.equal(pressWhileWriting(win, fit, () => {}), true);
  lines.end(); // Esc — 버리기
  assert.equal(fit.clicks, 0);
  para.close();
  assert.equal(fit.clicks, 0, "문단을 닫을 때 뒤늦게 눌리지 않는다");
  assert.equal(zoom.clicks, 1);
});
