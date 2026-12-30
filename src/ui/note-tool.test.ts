import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import { noteAtCentered, noteAtFromClick } from "../core/mark-geometry.ts";
import { layerToPage } from "../core/object-layer-geometry.ts";
import type { NoteObject } from "../core/objects.ts";
import { closeNote, editNote, noteCommit, noteText, noteTool, openNewNote } from "./note-tool.ts";
import { setToolDefaults } from "./tool-defaults.ts";
import { listenTools } from "./tool-pointer.ts";
import { GEO, down, move, toolHarness } from "./test-support/tool-harness.ts";

const SIZE = { width: 600, height: 800 };

test("noteText: 짝 없는 서로게이트는 U+FFFD(엔진 wellFormed 와 같다), 나머지는 그대로", () => {
  assert.equal(noteText("가\uD800나\uDC00다😀"), "가�나�다😀");
  assert.equal(noteText("줄\n바꿈"), "줄\n바꿈");
});

test("noteCommit: 새 메모가 비었으면(공백뿐 포함) 넣지 않고, 글이 있으면 add 한 번", () => {
  const draft = { page: "p", id: null, at: { x: 10, y: 50 }, text: "" };
  assert.deepEqual(noteCommit(draft, undefined, "#ffd54f"), { kind: "none" });
  assert.deepEqual(noteCommit({ ...draft, text: " \n " }, undefined, "#ffd54f"), { kind: "none" });
  assert.deepEqual(noteCommit({ ...draft, text: "메모\uD800" }, undefined, "#ffd54f"), {
    kind: "add", obj: { kind: "note", at: { x: 10, y: 50 }, text: "메모�", color: "#ffd54f" },
  });
});

test("noteCommit: 고치던 메모는 글이 바뀌었을 때만 change — 비워도 빈 메모로 남는다(지우기는 Delete), 사라졌으면 아무것도", () => {
  const cur: NoteObject = { kind: "note", at: { x: 1, y: 2 }, text: "원래", color: "#43a047" };
  const draft = { page: "p", id: "n1", at: cur.at, text: "원래" };
  assert.deepEqual(noteCommit(draft, cur, "#ffd54f"), { kind: "none" });
  assert.deepEqual(noteCommit({ ...draft, text: "" }, cur, "#ffd54f"), { kind: "change", obj: { ...cur, text: "" } });
  assert.deepEqual(noteCommit({ ...draft, text: "새 글" }, cur, "#ffd54f"), { kind: "change", obj: { ...cur, text: "새 글" } }, "색은 개체 것 그대로");
  assert.deepEqual(noteCommit({ ...draft, text: "새 글" }, undefined, "#ffd54f"), { kind: "none" });
});

test("메모 도구: 쪽을 누르면 그 점(쪽 안으로 자른 것)에 새 메모 창을 연다 — 아직 넣지 않는다", () => {
  const t = toolHarness("note");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [noteTool], t.env);
  t.host.fire("pointerdown", down(598, 100));
  t.host.fire("pointerup", move(598, 100));
  assert.equal(t.added.length, 0);
  const s = t.notes.get();
  assert.deepEqual(s, { page: "p", id: null, at: noteAtFromClick(layerToPage(GEO, 1, { x: 598, y: 100 }), SIZE, 0), text: "" });
  assert.equal(s!.at.x, 580, "오른쪽 끝에서 20 안쪽");
});

test("돌린 쪽에서도 보이는 방향으로 자른다", () => {
  const g: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const t = toolHarness("note", { geometry: g });
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [noteTool], t.env);
  t.host.fire("pointerdown", down(799, 300));
  t.host.fire("pointerup", move(799, 300));
  assert.deepEqual(t.notes.get()!.at, noteAtFromClick(layerToPage(g, 1, { x: 799, y: 300 }), SIZE, 90));
  assert.equal(t.notes.get()!.at.y, 780);
});

test("닫기: 글을 썼으면 넣기와 글 쓰기가 이력 한 칸(add 한 번 — 지금 도구 기본 색), 비었으면 넣지 않고 닫는다", () => {
  const t = toolHarness("note");
  setToolDefaults({ note: { color: "#1e88e5" } });
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("할 일");
  assert.equal(closeNote(t.ctx.host), "added");
  assert.deepEqual(t.added, [{ page: "p", obj: { kind: "note", at: { x: 10, y: 50 }, text: "할 일", color: "#1e88e5" } }]);
  assert.equal(t.notes.get(), null);
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  assert.equal(closeNote(t.ctx.host), "none");
  assert.equal(t.added.length, 1);
  assert.equal(t.notes.get(), null);
  assert.equal(closeNote(t.ctx.host), "none", "열린 창이 없으면 아무것도");
});

test("창이 열린 채 다른 곳에 새 메모를 열면 앞 것을 먼저 닫는다(commit)", () => {
  const t = toolHarness("note");
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("첫째");
  openNewNote(t.ctx.host, "p", { x: 100, y: 500 });
  assert.equal(t.added.length, 1);
  assert.deepEqual(t.notes.get()?.at, { x: 100, y: 500 });
});

test("고른 메모 Enter·누르기로 다시 열고, 닫을 때 바뀐 글만 change. 비우면 빈 메모로 남는다", () => {
  const t = toolHarness("select");
  t.objectsById["n1"] = { kind: "note", at: { x: 1, y: 2 }, text: "원래", color: "#43a047" };
  t.state.doc.history.present = { objects: t.objectsById, order: ["p"], layers: { p: ["n1"] } };
  assert.equal(editNote(t.ctx.host)({ page: "p", ids: ["n1"] }), true);
  assert.deepEqual(t.notes.get(), { page: "p", id: "n1", at: { x: 1, y: 2 }, text: "원래" });
  assert.equal(closeNote(t.ctx.host), "none");
  assert.equal(t.changes.length, 0);
  editNote(t.ctx.host)({ page: "p", ids: ["n1"] });
  t.notes.setText("");
  assert.equal(closeNote(t.ctx.host), "changed");
  assert.deepEqual(t.changes, [{ n1: { kind: "note", at: { x: 1, y: 2 }, text: "", color: "#43a047" } }]);
  assert.equal(editNote(t.ctx.host)({ page: "p", ids: ["n1", "n2"] }), false, "여럿 골랐으면 아니다");
  assert.equal(editNote(t.ctx.host)({ page: "p", ids: ["x"] }), false, "메모가 아니면 아니다");
});

test("넣지 못하면 까닭을 알린다(창은 닫힌다)", () => {
  const t = toolHarness("note", { reject: true });
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("글");
  assert.equal(closeNote(t.ctx.host), "failed");
  assert.deepEqual(t.reports, ["넣지 못했습니다: 메모: 글. 이 쪽에 넣을 수 없는 값입니다"]);
  assert.equal(t.notes.get(), null);
});

test("편집이 막혔으면 창을 열지 않고 까닭을 알린다", () => {
  const t = toolHarness("note", { blocked: "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다" });
  assert.equal(openNewNote(t.ctx.host, "p", noteAtCentered(SIZE, 0)), false);
  assert.equal(t.notes.get(), null);
  assert.deepEqual(t.reports, ["보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"]);
});

test("noteText 는 엔진 wellFormed 와 같은 결과", async () => {
  const { wellFormed } = await import("../engine/draw-annots.ts");
  for (const s of ["", "가", "\uD800", "\uDC00a", "a😀b", "\uDE00\uD83D", "끝\uD83D"]) assert.equal(noteText(s), wellFormed(s));
});

// 검토 I2: 문(note-gate.ts gateActions)이 미뤄 둔 동작(⌘S 내려받기·⌘O 파일 열기)은 closeNote 의 commit 뒤에 돌아야 한다 —
// end() 가 듣는 쪽을 동기로 부르므로 end 를 먼저 하면 commit 전 상태로 파일을 만든다.
test("메모 창을 연 채 ⌘S(gateActions.download): 내려받기가 돌 때 방금 쓴 메모가 이미 상태에 있다(새 메모 add·고친 메모 change)", async () => {
  const { gateActions, writingSession } = await import("./note-gate.ts");
  const { createTextSessionStore } = await import("./text-session.ts");
  const t = toolHarness("note");
  const seen: string[] = [];
  const has = () => Object.values(t.objectsById).map((o) => (o.kind === "note" ? o.text : "")).join("|");
  const base = { download: () => void seen.push(`download:${has()}`), openFiles: () => void seen.push(`open:${has()}`) };
  const a = gateActions(base as never, writingSession(createTextSessionStore(), t.notes), () => void closeNote(t.ctx.host));
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("note via cmd S");
  a.download();
  assert.deepEqual(seen, ["download:note via cmd S"]);
  assert.equal(t.notes.get(), null);
  editNote(t.ctx.host)({ page: "p", ids: ["obj-1"] });
  t.notes.setText("고친 글");
  a.openFiles([]);
  assert.deepEqual(seen, ["download:note via cmd S", "open:고친 글"]);
});

test("closeNote: 넣기에 실패해도 창은 닫히고(end), 미뤄 둔 동작은 그 뒤에 돈다", async () => {
  const { gateActions, writingSession } = await import("./note-gate.ts");
  const { createTextSessionStore } = await import("./text-session.ts");
  const t = toolHarness("note", { reject: true });
  const seen: string[] = [];
  const a = gateActions({ download: () => void seen.push(`download:${t.reports.length}`) } as never, writingSession(createTextSessionStore(), t.notes), () => void closeNote(t.ctx.host));
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("글");
  a.download();
  assert.deepEqual(seen, ["download:1"], "알린 뒤 내려받기");
  assert.equal(t.notes.get(), null);
});

test("메모 창을 연 채 머리 단추(내려받기·회전 등)를 누르면: 누르기(useNoteOutside 가 closeNote)에서 commit 된 뒤 단추가 다시 눌린다", async () => {
  const { writingSession } = await import("./note-gate.ts");
  const { createTextSessionStore } = await import("./text-session.ts");
  const { installWritingGate } = await import("./writing-gate.ts");
  const t = toolHarness("note");
  const on = new Map<string, (e: never) => void>();
  installWritingGate({ addEventListener: (k: string, l: never) => void on.set(k, l), removeEventListener() {} } as never, writingSession(createTextSessionStore(), t.notes));
  const seen: string[] = [];
  const button = { isConnected: true, closest: (s: string) => (s === "button" ? button : null), click: () => void seen.push(`click:${Object.keys(t.objectsById).length}`) };
  const ev = () => ({ target: button, detail: 0, preventDefault() {}, stopPropagation() {} });
  openNewNote(t.ctx.host, "p", { x: 10, y: 50 });
  t.notes.setText("단추 길");
  on.get("pointerdown")!(ev() as never);
  closeNote(t.ctx.host); // useNoteOutside: 같은 누르기의 가로채기 단계
  on.get("click")!(ev() as never);
  assert.deepEqual(seen, ["click:1"], "commit 뒤 단추");
});

test("메모 창(입력란) 안의 단축키: ⌘S·⌘O·⌘F 는 돈다(⌘S·⌘O 는 문을 거쳐 commit 뒤), ⌘Z·⇧⌘Z 는 입력란 글 되돌리기, ⌘[·⌘] 쪽 회전은 막기만", async () => {
  const { shortcutDecision } = await import("../app/shortcuts.ts");
  const key = (k: string, shift = false) => ({ key: k, code: "", ctrlKey: false, metaKey: true, shiftKey: shift, altKey: false, defaultPrevented: false, isComposing: false });
  const ctx = { dialogOpen: false, inTextEntry: true };
  assert.deepEqual(shortcutDecision(key("s"), "mac", ctx), { run: "download", prevent: true });
  assert.deepEqual(shortcutDecision(key("o"), "mac", ctx), { run: "open", prevent: true });
  assert.deepEqual(shortcutDecision(key("f"), "mac", ctx), { run: "find", prevent: true });
  assert.equal(shortcutDecision(key("z"), "mac", ctx), null);
  assert.equal(shortcutDecision(key("z", true), "mac", ctx), null);
  assert.deepEqual(shortcutDecision(key("["), "mac", ctx), { run: null, prevent: true });
  assert.deepEqual(shortcutDecision(key("]"), "mac", ctx), { run: null, prevent: true });
});

test("noteCommit: 메모 글도 제어·방향 제어 문자를 걷고(줄바꿈은 남김) 10,000자에서 자른다(검토 Minor 4)", async () => {
  const { MAX_NOTE_CHARS } = await import("../core/limits.ts");
  const draft = { page: "p", id: null, at: { x: 1, y: 2 }, text: "a‮b\u0007c\nd\te" };
  assert.deepEqual(noteCommit(draft, undefined, "#ffd54f"), { kind: "add", obj: { kind: "note", at: { x: 1, y: 2 }, text: "abc\nd e", color: "#ffd54f" } });
  const long = noteCommit({ ...draft, text: "가".repeat(MAX_NOTE_CHARS + 5) }, undefined, "#ffd54f");
  assert.equal(long.kind === "add" && long.obj.text.length, MAX_NOTE_CHARS);
  assert.equal(MAX_NOTE_CHARS, 10_000);
});
