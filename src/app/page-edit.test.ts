// 과제 10: 작업 줄·단축키가 부르는 쪽 편집 동작(page-edit.ts). 가짜 스토어(실제 리듀서) — 원본 5쪽, 지금 쪽 자리 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { VIEW_ONLY_INSERT_REASON } from "./insert-text.ts";
import { createPageEdit, pageActionBlock, panelTargets } from "./page-edit.ts";
import { initialAppState, reduceApp, type AppAction, type AppState, type AppStore } from "./app-store.ts";
import { DELETE_ALL_REASON, INSERTING_EDIT_REASON, VIEW_ONLY_EDIT_REASON } from "./edit-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import type { ViewOnlyReason } from "./diagnosis-messages.ts";

function fakeStore(opts: { pageCount?: number; viewOnly?: ViewOnlyReason; currentPage?: number } = {}) {
  const doc = makeOpenDoc({ sourceId: "a", pageCount: opts.pageCount ?? 5, viewOnly: opts.viewOnly ?? null });
  let state: AppState = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  state = reduceApp(state, { type: "current-page", page: opts.currentPage ?? 2 });
  const dispatched: AppAction[] = [];
  const store: AppStore = {
    getState: () => state,
    subscribe: () => () => {},
    dispatch(action) {
      dispatched.push(action);
      state = reduceApp(state, action);
    },
  };
  const commits = () => dispatched.filter((a) => a.type === "commit").length;
  const set = (next: Partial<AppState>) => void (state = { ...state, ...next });
  return { store, dispatched, commits, set, present: () => state.doc!.history.present };
}

const select = (store: AppStore, ...ids: string[]) => {
  for (const id of ids) store.dispatch({ type: "select", mode: "toggle", id });
};

test("선택 없음: 지금 쪽(자리 2 = 3쪽) 대상. remove() 는 commit 한 번, 순서에서 a:2 빠짐", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  assert.deepEqual(edit.describe("delete"), { label: "3쪽 삭제", blocked: null });
  edit.remove();
  assert.equal(f.commits(), 1);
  assert.deepEqual(f.present().order, ["a:0", "a:1", "a:3", "a:4"]);
});

test("선택 {a:0, a:4}: 이름표는 선택한 2쪽, rotate(90) 은 두 쪽 rotation 90 을 commit 한 번", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  select(f.store, "a:0", "a:4");
  assert.equal(edit.describe("rotate-right").label, "선택한 2쪽 오른쪽으로 회전");
  assert.equal(edit.describe("rotate-left").label, "선택한 2쪽 왼쪽으로 회전");
  edit.rotate(90);
  assert.equal(f.commits(), 1);
  assert.equal(f.present().pages["a:0"]?.rotation, 90);
  assert.equal(f.present().pages["a:4"]?.rotation, 90);
  assert.equal(f.present().pages["a:2"]?.rotation, 0);
});

test("rotate(-90) 은 왼쪽(270), targets 를 주면 그 쪽만", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.rotate(-90, ["a:1"]);
  assert.equal(f.present().pages["a:1"]?.rotation, 270);
  assert.equal(f.present().pages["a:2"]?.rotation, 0);
});

test("선택이 모든 쪽: [삭제]만 막히고(DELETE_ALL_REASON) remove 는 dispatch 없음, 회전은 된다", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  f.store.dispatch({ type: "select-all" });
  assert.equal(edit.describe("delete").blocked, DELETE_ALL_REASON);
  assert.equal(edit.describe("delete").label, "선택한 5쪽 삭제");
  const before = f.dispatched.length;
  edit.remove();
  assert.equal(f.dispatched.length, before);
  assert.equal(edit.describe("rotate-left").blocked, null);
  assert.equal(edit.describe("rotate-right").blocked, null);
});

test("빈 targets: 연산 결과가 같은 상태라 dispatch 하지 않는다(규칙 8)", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  const before = f.dispatched.length;
  edit.remove([]);
  edit.rotate(90, []);
  edit.rotate(-90, []);
  assert.equal(f.dispatched.length, before);
});

test("targets 로 모든 쪽을 주어도 remove 는 막힌다", () => {
  const f = fakeStore({ pageCount: 2, currentPage: 0 });
  const edit = createPageEdit(f.store);
  const before = f.dispatched.length;
  edit.remove(["a:1", "a:0"]);
  assert.equal(f.dispatched.length, before);
});

test("쪽이 하나뿐인 문서·선택 없음: 삭제가 막힌다", () => {
  const f = fakeStore({ pageCount: 1, currentPage: 0 });
  const edit = createPageEdit(f.store);
  assert.deepEqual(edit.describe("delete"), { label: "1쪽 삭제", blocked: DELETE_ALL_REASON });
});

test("보기 전용: 세 동작 모두 VIEW_ONLY_EDIT_REASON, rotate·remove 는 dispatch 없음", () => {
  const f = fakeStore({ viewOnly: "damaged" });
  const edit = createPageEdit(f.store);
  for (const kind of ["rotate-left", "rotate-right", "delete"] as const) assert.equal(edit.describe(kind).blocked, VIEW_ONLY_EDIT_REASON, kind);
  const before = f.dispatched.length;
  edit.rotate(90);
  edit.rotate(-90);
  edit.remove();
  assert.equal(f.dispatched.length, before);
});

test("끼워 넣는 동안(editLock): 막히고 이유는 INSERTING_EDIT_REASON", () => {
  const f = fakeStore();
  f.set({ editLock: "inserting" });
  const edit = createPageEdit(f.store);
  assert.equal(edit.describe("rotate-right").blocked, INSERTING_EDIT_REASON);
  const before = f.dispatched.length;
  edit.rotate(90);
  assert.equal(f.dispatched.length, before);
});

test("이름표의 선택 수는 지금 순서에 있는 쪽만 센다(orderedSelection)", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  f.set({ selection: { ids: new Set(["a:1", "gone:9"]), anchor: "a:1" } });
  assert.equal(edit.describe("delete").label, "선택한 1쪽 삭제");
});

test("panelTargets: 선택이 있으면 선택, 없으면 포커스 쪽, 둘 다 없으면 빈 목록", () => {
  const f = fakeStore();
  assert.deepEqual(panelTargets(f.store.getState(), "a:4"), ["a:4"]);
  select(f.store, "a:1");
  assert.deepEqual(panelTargets(f.store.getState(), "a:4"), ["a:1"]);
  f.store.dispatch({ type: "select-clear" });
  assert.deepEqual(panelTargets(f.store.getState(), undefined), []);
  assert.deepEqual(panelTargets(f.store.getState(), "없는쪽"), [], "지금 순서에 없는 포커스 쪽은 대상이 아니다");
});

test("문서가 없으면 아무것도 하지 않는다", () => {
  const dispatched: AppAction[] = [];
  const store: AppStore = { getState: () => initialAppState, subscribe: () => () => {}, dispatch: (a) => void dispatched.push(a) };
  const edit = createPageEdit(store);
  assert.notEqual(edit.describe("delete").blocked, null);
  edit.remove();
  edit.rotate(90);
  assert.equal(dispatched.length, 0);
  assert.deepEqual(panelTargets(initialAppState, "a:0"), []);
});

// 과제 11: 옮기기(끌어 놓기·키보드)
test("moveByKey('up', [a:2]): commit 한 번, 순서 a0 a2 a1 a3 a4, 알림 '3쪽을 2번째 자리로 옮겼습니다', 선택은 옮긴 쪽", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.moveByKey("up", ["a:2"]);
  assert.equal(f.commits(), 1);
  assert.deepEqual(f.present().order, ["a:0", "a:2", "a:1", "a:3", "a:4"]);
  assert.equal(f.store.getState().editNotice?.text, "3쪽을 2번째 자리로 옮겼습니다");
  assert.equal(f.store.getState().selection.ids.size, 0, "선택 없이(포커스 쪽) 옮겼으니 선택을 만들지 않는다");
});

test("moveByKey: 선택이 있었으면 옮긴 쪽이 선택으로 남는다", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  select(f.store, "a:3");
  edit.moveByKey("up", ["a:3"]);
  assert.deepEqual([...f.store.getState().selection.ids], ["a:3"]);
});

test("과제 10 검토 I1 재현: 본문에서 ⌘](지금 쪽) 뒤 패널에서 다른 쪽에 포커스 → Delete 는 포커스한 쪽을 지운다", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.rotate(90); // 지금 쪽 a:2
  assert.equal(f.store.getState().selection.ids.size, 0);
  edit.remove(panelTargets(f.store.getState(), "a:4"));
  assert.deepEqual(f.present().order, ["a:0", "a:1", "a:2", "a:3"]);
});

test("끌어 옮기기: 선택 없이 끌면 선택을 만들지 않고, 선택이 있었으면(선택 밖 쪽을 끌었어도) 옮긴 쪽이 선택", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.move(["a:0"], "a:3");
  assert.equal(f.store.getState().selection.ids.size, 0);
  select(f.store, "a:1");
  edit.move(["a:4"], "a:1");
  assert.deepEqual([...f.store.getState().selection.ids], ["a:4"]);
});

test("빈 쪽 추가: 선택 없이 하면 선택을 만들지 않고 새 빈 쪽으로 간다(과제 13 검토 Important 1 — Ruling(I))", () => {
  const f = fakeStore();
  createPageEdit(f.store).addBlank();
  assert.equal(f.store.getState().selection.ids.size, 0);
  assert.equal(f.store.getState().view.currentPage, 3);
});

test("moveByKey: 떨어진 두 쪽을 아래로 → 묶음째 맨 뒤, 이력 한 칸", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.moveByKey("down", ["a:1", "a:3"]);
  assert.equal(f.commits(), 1);
  assert.deepEqual(f.present().order, ["a:0", "a:2", "a:4", "a:1", "a:3"]);
  assert.equal(f.store.getState().editNotice?.text, "쪽 2개를 4번째 자리부터 옮겼습니다");
  f.store.dispatch({ type: "undo" });
  assert.deepEqual(f.present().order, ["a:0", "a:1", "a:2", "a:3", "a:4"], "실행 취소 한 번으로 되돌아간다");
});

test("moveByKey: 연속으로 누르면 누를 때마다 이력 한 칸", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.moveByKey("down", ["a:0"]);
  edit.moveByKey("down", ["a:0"]);
  assert.equal(f.commits(), 2);
  assert.deepEqual(f.present().order, ["a:1", "a:2", "a:0", "a:3", "a:4"]);
  edit.moveByKey("start", ["a:0"]);
  edit.moveByKey("end", ["a:0"]);
  assert.deepEqual(f.present().order, ["a:1", "a:2", "a:3", "a:4", "a:0"]);
});

test("moveByKey: 옮길 수 없으면(맨 앞에서 위·빈 대상·모든 쪽·순서 그대로) dispatch 없음", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  const before = f.dispatched.length;
  edit.moveByKey("up", ["a:0"]);
  edit.moveByKey("start", ["a:0"]);
  edit.moveByKey("down", ["a:4"]);
  edit.moveByKey("end", ["a:4"]);
  edit.moveByKey("up", []);
  edit.moveByKey("up", ["a:0", "a:1", "a:2", "a:3", "a:4"]);
  edit.moveByKey("down", ["없는쪽"]);
  assert.equal(f.dispatched.length, before);
});

test("move/moveByKey: 보기 전용·끼워 넣는 중이면 dispatch 없음, 막는 이유는 pageActionBlock('move')", () => {
  const v = fakeStore({ viewOnly: "damaged" });
  const ve = createPageEdit(v.store);
  const vb = v.dispatched.length;
  ve.moveByKey("up", ["a:2"]);
  ve.move(["a:0"], "a:3");
  assert.equal(v.dispatched.length, vb);
  assert.equal(pageActionBlock(v.store.getState(), "move", ["a:2"]), VIEW_ONLY_EDIT_REASON);

  const l = fakeStore();
  l.set({ editLock: "inserting" });
  const le = createPageEdit(l.store);
  const lb = l.dispatched.length;
  le.moveByKey("down", ["a:2"]);
  le.move(["a:0"], null);
  assert.equal(l.dispatched.length, lb);
  assert.equal(pageActionBlock(l.store.getState(), "move", ["a:2"]), INSERTING_EDIT_REASON);
  assert.equal(pageActionBlock(fakeStore().store.getState(), "move", ["a:0", "a:1", "a:2", "a:3", "a:4"]), null, "모든 쪽을 옮기는 것은 막지 않는다(삭제만)");
});

test("move(['a:0'], 'a:3'): commit 한 번. 그대로인 이동(['a:0'], 'a:1')은 dispatch 없음", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.move(["a:0"], "a:3");
  assert.equal(f.commits(), 1);
  assert.deepEqual(f.present().order, ["a:1", "a:2", "a:0", "a:3", "a:4"]);
  const g = fakeStore();
  const ge = createPageEdit(g.store);
  const before = g.dispatched.length;
  ge.move(["a:0"], "a:1");
  ge.move(["a:4"], null);
  ge.move([], "a:2");
  assert.equal(g.dispatched.length, before);
});

test("move: 떨어진 선택을 끌어 맨 앞에 놓기 — 모여서 맨 앞, 지금 쪽(a:2)은 지킨다", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.move(["a:3", "a:1"], "a:0");
  assert.deepEqual(f.present().order, ["a:1", "a:3", "a:0", "a:2", "a:4"]);
  assert.equal(f.store.getState().view.currentPage, 3, "지금 쪽 a:2 의 새 자리");
});

// ── 과제 12: 빈 쪽 추가와 끼워 넣을 자리 ─────────────────────────────────────────────

/** 바탕 a 의 쪽 2 를 300×400·원본 회전 90 으로 둔 가짜 스토어(나머지는 A4) */
function blankStore() {
  const f = fakeStore();
  const doc = f.store.getState().doc!;
  const base = doc.sources.get("a")!;
  const pages = base.pages.map((p, i) => (i === 2 ? { box: [0, 0, 300, 400] as const, rotation: 90 as const, userUnit: 1 } : p));
  f.set({ doc: { ...doc, sources: new Map([["a", { ...base, pages }]]) } });
  return f;
}

test("insertPoint: 선택 없음·지금 쪽 자리 2 → a:2 뒤 「3쪽 뒤에 넣기」, 선택 {a:0, a:4} → a:4 「5쪽 뒤에 넣기」", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  assert.deepEqual(edit.insertPoint(), { afterId: "a:2", label: "3쪽 뒤에 넣기" });
  select(f.store, "a:4", "a:0");
  assert.deepEqual(edit.insertPoint(), { afterId: "a:4", label: "5쪽 뒤에 넣기" });
});

test("describeInsert: 이름표 「PDF 끼워 넣기 — 3쪽 뒤에 넣기」, 보기 전용·끼워 넣는 중이면 막힘", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  assert.deepEqual(edit.describeInsert(), { label: "PDF 끼워 넣기 — 3쪽 뒤에 넣기", blocked: null });
  f.set({ editLock: "inserting" });
  assert.equal(edit.describeInsert().blocked, INSERTING_EDIT_REASON);
  const v = fakeStore({ viewOnly: "damaged" });
  assert.equal(createPageEdit(v.store).describeInsert().blocked, VIEW_ONLY_INSERT_REASON, "보기 전용에는 끼워 넣기 문구");
});

test("addBlank: 지금 쪽이 300×400·회전 90 으로 보이면 빈 쪽 400×300 이 바로 뒤에, commit 한 번", () => {
  const f = blankStore();
  const edit = createPageEdit(f.store);
  assert.deepEqual(edit.describeBlank(), { label: "3쪽 뒤에 빈 쪽 추가", blocked: null });
  edit.addBlank();
  assert.equal(f.commits(), 1);
  const order = f.present().order;
  assert.equal(order.length, 6);
  const id = order[3]!;
  assert.equal(order[2], "a:2");
  assert.deepEqual(f.present().pages[id], { kind: "blank", id, width: 400, height: 300, rotation: 0 });
  assert.equal(f.store.getState().view.currentPage, 3, "새 빈 쪽으로 간다");
});

test("addBlank: 돌린 쪽(더한 회전 90) 뒤에서는 돌린 뒤 보이는 크기", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.rotate(90, ["a:2"]);
  edit.addBlank();
  const page = f.present().pages[f.present().order[3]!];
  assert.equal(page?.kind, "blank");
  assert.deepEqual(page?.kind === "blank" ? [page.width, page.height] : null, [842, 595]);
});

test("addBlank: 선택 {a:0, a:3} → a:3 뒤", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  select(f.store, "a:0", "a:3");
  edit.addBlank();
  assert.equal(f.present().order[3], "a:3");
  assert.equal(f.present().pages[f.present().order[4]!]?.kind, "blank");
});

test("addBlank: 두 번 부르면 번호가 다르고, 실행 취소 뒤 다시 부르면 새 번호", () => {
  const f = fakeStore();
  const edit = createPageEdit(f.store);
  edit.addBlank();
  const first = f.present().order.find((id) => f.present().pages[id]?.kind === "blank")!;
  edit.addBlank();
  const blanks = f.present().order.filter((id) => f.present().pages[id]?.kind === "blank");
  assert.equal(blanks.length, 2);
  assert.notEqual(blanks[0], blanks[1]);
  f.store.dispatch({ type: "undo" });
  f.store.dispatch({ type: "undo" });
  edit.addBlank();
  const again = f.present().order.find((id) => f.present().pages[id]?.kind === "blank")!;
  assert.ok(!blanks.includes(again), `${again} 는 앞의 번호(${blanks.join(",")})와 다르다`);
  assert.match(first, /^blank-\d+$/);
});

test("addBlank: 보기 전용·끼워 넣는 중이면 dispatch 없음", () => {
  const v = fakeStore({ viewOnly: "damaged" });
  const before = v.dispatched.length;
  createPageEdit(v.store).addBlank();
  assert.equal(v.dispatched.length, before);
  const l = fakeStore();
  l.set({ editLock: "inserting" });
  const lb = l.dispatched.length;
  createPageEdit(l.store).addBlank();
  assert.equal(l.dispatched.length, lb);
  assert.equal(createPageEdit(l.store).describeBlank().blocked, INSERTING_EDIT_REASON);
});

test("addBlank: 빈 쪽 뒤에 또 넣으면 그 빈 쪽의 크기, 빈 쪽만 남은 문서에서도 된다", () => {
  const f = fakeStore({ pageCount: 1, currentPage: 0 });
  const edit = createPageEdit(f.store);
  edit.addBlank();
  edit.remove(["a:0"]);
  assert.equal(f.present().order.length, 1);
  f.store.dispatch({ type: "go-to-page", page: 0 });
  edit.addBlank();
  const [b1, b2] = f.present().order;
  assert.notEqual(b1, b2);
  const p2 = f.present().pages[b2!];
  assert.deepEqual(p2?.kind === "blank" ? [p2.width, p2.height] : null, [595, 842]);
});
