import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import type { DocState } from "./doc-state.ts";
import { deletePages, insertBlank, insertSource, movePages, rotatePages } from "./page-ops.ts";
import { afterEdit } from "./after-edit.ts";

const S5 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });
const B2 = { id: "b", name: "b.pdf", byteLength: 10, pageCount: 2 };
const DELETED = deletePages(S5, ["a:1", "a:3"]); // a:0 a:2 a:4
const INSERTED = insertSource(S5, B2, 2); // a:0 a:1 b:0 b:1 a:2 a:3 a:4

test('"do" 삭제: 지금 쪽이 남아 있으면 그 쪽을 지킨다', () => {
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: true, currentId: "a:2" }), {
    selection: [],
    keep: "a:2",
    goTo: 1,
  });
});

test('"do" 삭제: 지금 쪽이 지워졌으면 그 자리의 다음 쪽으로', () => {
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: true, currentId: "a:3" }), {
    selection: [],
    keep: null,
    goTo: 2,
  });
});

test('"do" 삭제: 지워진 쪽 뒤에 남은 쪽이 없으면 앞 쪽으로', () => {
  const after = deletePages(S5, ["a:4"]);
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:4" }), {
    selection: [],
    keep: null,
    goTo: 3,
  });
  // 뒤의 여러 쪽을 함께 지웠을 때도 앞으로 남은 마지막 쪽
  const tail = deletePages(S5, ["a:2", "a:3", "a:4"]);
  assert.equal(afterEdit({ before: S5, after: tail, direction: "do", hadSelection: true, currentId: "a:3" }).goTo, 1);
});

test('"do" 끼워 넣기: 새 쪽을 고르고 첫 새 쪽으로 간다', () => {
  assert.deepEqual(afterEdit({ before: S5, after: INSERTED, direction: "do", hadSelection: true, currentId: "a:4" }), {
    selection: ["b:0", "b:1"],
    keep: null,
    goTo: 2,
  });
});

test('"do" 빈 쪽: 그 쪽을 고르고 그 자리로 간다', () => {
  const after = insertBlank(S5, "a:3", { width: 595, height: 842 }, "blank-1");
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:0" }), {
    selection: ["blank-1"],
    keep: null,
    goTo: 4,
  });
});

test('"do" 이동: 옮긴 쪽을 고르고 지금 쪽을 지킨다', () => {
  const after = movePages(S5, ["a:0"], "a:3"); // a:1 a:2 a:0 a:3 a:4
  const r = afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:1" });
  assert.deepEqual(r.selection, ["a:0"]);
  assert.equal(r.keep, "a:1");
});

test('"do" 이동: 선택은 편집 뒤 문서 순서', () => {
  const after = movePages(S5, ["a:0", "a:3"], "a:2"); // a:1 a:0 a:3 a:2 a:4
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:4" }).selection, ["a:0", "a:3"]);
});

test('"do" 회전: 돌린 쪽을 고르고 지금 쪽을 지킨다', () => {
  const after = rotatePages(S5, ["a:3", "a:1"], 90);
  const r = afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:2" });
  assert.deepEqual(r.selection, ["a:1", "a:3"]);
  assert.equal(r.keep, "a:2");
});

test('"undo" 삭제: 되살린 쪽을 고르고 그 첫 쪽으로 간다', () => {
  assert.deepEqual(afterEdit({ before: DELETED, after: S5, direction: "undo", hadSelection: true, currentId: "a:2" }), {
    selection: ["a:1", "a:3"],
    keep: null,
    goTo: 1,
  });
});

test('"undo" 끼워 넣기: 빈 선택. 지금 쪽이 사라졌으면 그 뒤에 남는 첫 쪽으로', () => {
  // INSERTED 에서 b:1 뒤에 남는 첫 쪽은 a:2 — S5 에서 자리 2
  assert.deepEqual(afterEdit({ before: INSERTED, after: S5, direction: "undo", hadSelection: true, currentId: "b:1" }), {
    selection: [],
    keep: null,
    goTo: 2,
  });
});

test('"undo" 끼워 넣기: 지금 쪽이 남아 있으면 지킨다', () => {
  const r = afterEdit({ before: INSERTED, after: S5, direction: "undo", hadSelection: true, currentId: "a:0" });
  assert.deepEqual(r.selection, []);
  assert.equal(r.keep, "a:0");
});

test('"undo" 이동·회전: 건드린 쪽을 고르고 그 첫 쪽으로 간다', () => {
  const moved = movePages(S5, ["a:4"], "a:1"); // a:0 a:4 a:1 a:2 a:3
  assert.deepEqual(afterEdit({ before: moved, after: S5, direction: "undo", hadSelection: true, currentId: "a:0" }), {
    selection: ["a:4"],
    keep: null,
    goTo: 4,
  });
  const rotated = rotatePages(S5, ["a:2", "a:3"], -90);
  assert.deepEqual(afterEdit({ before: rotated, after: S5, direction: "undo", hadSelection: true, currentId: "a:0" }), {
    selection: ["a:2", "a:3"],
    keep: null,
    goTo: 2,
  });
});

test('"redo" 삭제: 빈 선택과 삭제 규칙', () => {
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "redo", hadSelection: true, currentId: "a:1" }), {
    selection: [],
    keep: null,
    goTo: 1,
  });
  const r = afterEdit({ before: S5, after: DELETED, direction: "redo", hadSelection: true, currentId: "a:4" });
  assert.deepEqual(r, { selection: [], keep: "a:4", goTo: 2 });
});

test('"redo" 회전: 돌린 쪽을 고르고 첫 돌린 쪽으로 간다', () => {
  const after = rotatePages(S5, ["a:4", "a:2"], 90);
  assert.deepEqual(afterEdit({ before: S5, after, direction: "redo", hadSelection: true, currentId: "a:0" }), {
    selection: ["a:2", "a:4"],
    keep: null,
    goTo: 2,
  });
});

test('"redo" 끼워 넣기: 새 쪽을 고르고 첫 새 쪽으로 간다', () => {
  assert.deepEqual(afterEdit({ before: S5, after: INSERTED, direction: "redo", hadSelection: true, currentId: "a:0" }), {
    selection: ["b:0", "b:1"],
    keep: null,
    goTo: 2,
  });
});

test("기록표 없는 상태 쌍: 빈 선택, 지금 쪽이 남아 있으면 지킨다", () => {
  const plain: DocState = { ...S5, order: ["a:4", "a:3", "a:2", "a:1", "a:0"] };
  assert.deepEqual(afterEdit({ before: S5, after: plain, direction: "do", hadSelection: true, currentId: "a:1" }), {
    selection: [],
    keep: "a:1",
    goTo: 3,
  });
  assert.deepEqual(afterEdit({ before: S5, after: plain, direction: "undo", hadSelection: true, currentId: "a:1" }).selection, []);
});

test("currentId 가 undefined 이거나 어디에도 없으면 keep null, goTo 0", () => {
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: true, currentId: undefined }), {
    selection: [],
    keep: null,
    goTo: 0,
  });
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "redo", hadSelection: true, currentId: "zz" }), {
    selection: [],
    keep: null,
    goTo: 0,
  });
});

test("갈 곳이 정해지는 편집(끼워 넣기)은 currentId 가 없어도 새 쪽으로 간다", () => {
  assert.deepEqual(afterEdit({ before: S5, after: INSERTED, direction: "do", hadSelection: true, currentId: undefined }), {
    selection: ["b:0", "b:1"],
    keep: null,
    goTo: 2,
  });
});

test("keep 을 줄 때도 goTo 는 그 쪽의 편집 뒤 자리(범위 안)", () => {
  const r = afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: true, currentId: "a:4" });
  assert.equal(r.keep, "a:4");
  assert.equal(r.goTo, 2);
});

test("한 장 문서: 빈 쪽을 넣고 되돌리기", () => {
  const one = createDocState({ id: "c", name: "c.pdf", byteLength: 1, pageCount: 1 });
  const added = insertBlank(one, "c:0", { width: 100, height: 100 }, "blank-7");
  assert.deepEqual(afterEdit({ before: one, after: added, direction: "do", hadSelection: true, currentId: "c:0" }), {
    selection: ["blank-7"],
    keep: null,
    goTo: 1,
  });
  assert.deepEqual(afterEdit({ before: added, after: one, direction: "undo", hadSelection: true, currentId: "blank-7" }), {
    selection: [],
    keep: null,
    goTo: 0,
  });
});

test("입력 상태를 바꾸지 않는다", () => {
  const order = [...DELETED.order];
  afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: true, currentId: "a:3" });
  assert.deepEqual(DELETED.order, order);
});

test("기록표는 연산이 돌려준 그 객체에서만 읽힌다: 복사본을 넘기면 기록표 없는 쌍처럼 지금 쪽을 지킨다", () => {
  // 같은 객체면 되살린 쪽을 고른다
  assert.deepEqual(afterEdit({ before: DELETED, after: S5, direction: "undo", hadSelection: true, currentId: "a:2" }).selection, ["a:1", "a:3"]);
  // 펼친 복사본·구조 복제는 기록표가 없다(WeakMap) — 오류 없이 조용히 "지금 쪽 지키기"로 떨어진다
  for (const copy of [{ ...DELETED }, structuredClone(DELETED)]) {
    assert.deepEqual(afterEdit({ before: copy, after: S5, direction: "undo", hadSelection: true, currentId: "a:2" }), {
      selection: [],
      keep: "a:2",
      goTo: 2,
    });
  }
  // do·redo 는 after 에서 읽으므로 after 를 복사하면 같은 식으로 떨어진다
  assert.deepEqual(afterEdit({ before: S5, after: { ...INSERTED }, direction: "do", hadSelection: true, currentId: "a:4" }), {
    selection: [],
    keep: "a:4",
    goTo: 6,
  });
});

test('"do" 이동: 지금 쪽이 옮긴 쪽이면 그 쪽을 따라간다', () => {
  const after = movePages(S5, ["a:1"], null); // a:0 a:2 a:3 a:4 a:1
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:1" }), {
    selection: ["a:1"],
    keep: "a:1",
    goTo: 4,
  });
});

test('"do" 삭제: 지운 묶음 가운데를 보던 중이면 묶음 뒤 첫 남은 쪽으로', () => {
  const after = deletePages(S5, ["a:1", "a:2", "a:3"]); // a:0 a:4
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:2" }), {
    selection: [],
    keep: null,
    goTo: 1,
  });
});

test("빈 쪽: 되돌리면 빈 선택과 다음 쪽, 다시 하면 그 쪽을 고르고 그 자리로", () => {
  const added = insertBlank(S5, "a:1", { width: 595, height: 842 }, "blank-2"); // a:0 a:1 blank-2 a:2 a:3 a:4
  assert.deepEqual(afterEdit({ before: added, after: S5, direction: "undo", hadSelection: true, currentId: "blank-2" }), {
    selection: [],
    keep: null,
    goTo: 2,
  });
  assert.deepEqual(afterEdit({ before: added, after: S5, direction: "undo", hadSelection: true, currentId: "a:4" }), {
    selection: [],
    keep: "a:4",
    goTo: 4,
  });
  assert.deepEqual(afterEdit({ before: S5, after: added, direction: "redo", hadSelection: true, currentId: "a:4" }), {
    selection: ["blank-2"],
    keep: null,
    goTo: 2,
  });
});

test("떨어진 쪽들을 그 사이로 모으는 이동: 기록표가 from === to 여도 옮긴 편집으로 다룬다", () => {
  const after = movePages(S5, ["a:0", "a:2"], "a:1"); // a:0 a:2 a:1 a:3 a:4
  assert.deepEqual(after.order, ["a:0", "a:2", "a:1", "a:3", "a:4"]);
  assert.deepEqual(afterEdit({ before: S5, after, direction: "do", hadSelection: true, currentId: "a:1" }), {
    selection: ["a:0", "a:2"],
    keep: "a:1",
    goTo: 2,
  });
  assert.deepEqual(afterEdit({ before: after, after: S5, direction: "undo", hadSelection: true, currentId: "a:3" }), {
    selection: ["a:0", "a:2"],
    keep: null,
    goTo: 0,
  });
});

// ── 과제 10 검토 I1: 선택 없이(지금 쪽·포커스 쪽 대상으로) 한 편집은 선택을 만들지 않는다 ─────────────────

test('"do" 회전·이동·삭제: 편집 전 선택이 없었으면 결과 선택도 비어 있다(자리 규칙은 그대로)', () => {
  const rotated = rotatePages(S5, ["a:1"], 90);
  assert.deepEqual(afterEdit({ before: S5, after: rotated, direction: "do", hadSelection: false, currentId: "a:1" }), {
    selection: [],
    keep: "a:1",
    goTo: 1,
  });
  const moved = movePages(S5, ["a:0"], "a:3");
  assert.deepEqual(afterEdit({ before: S5, after: moved, direction: "do", hadSelection: false, currentId: "a:1" }), {
    selection: [],
    keep: "a:1",
    goTo: 0,
  });
  assert.deepEqual(afterEdit({ before: S5, after: DELETED, direction: "do", hadSelection: false, currentId: "a:3" }), {
    selection: [],
    keep: null,
    goTo: 2,
  });
});

test('"do" 끼워 넣기·빈 쪽: 편집 전 선택이 없었으면 선택을 만들지 않고, 화면은 첫 새 쪽으로 간다(과제 13 검토 Important 1, Ruling(I))', () => {
  assert.deepEqual(afterEdit({ before: S5, after: INSERTED, direction: "do", hadSelection: false, currentId: "a:4" }), {
    selection: [],
    keep: null,
    goTo: 2,
  });
  const blank = insertBlank(S5, "a:3", { width: 595, height: 842 }, "blank-1");
  assert.deepEqual(afterEdit({ before: S5, after: blank, direction: "do", hadSelection: false, currentId: "a:0" }), {
    selection: [],
    keep: null,
    goTo: 4,
  });
});

test('"undo"·"redo": 편집 전 선택과 무관하게 건드린 쪽을 고른다(스펙 3장)', () => {
  const rotated = rotatePages(S5, ["a:1"], 90);
  assert.deepEqual(afterEdit({ before: rotated, after: S5, direction: "undo", hadSelection: false, currentId: "a:0" }).selection, ["a:1"]);
  assert.deepEqual(afterEdit({ before: S5, after: rotated, direction: "redo", hadSelection: false, currentId: "a:0" }).selection, ["a:1"]);
});
