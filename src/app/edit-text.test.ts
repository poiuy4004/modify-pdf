import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dragBadgeText,
  DELETE_ALL_REASON,
  INSERTING_EDIT_REASON,
  VIEW_ONLY_EDIT_REASON,
  actionLabel,
  blankPointLabel,
  editToastText,
  insertPointLabel,
  splitNoticeName,
  thumbOptionName,
  THUMB_PANEL_NAME,
  UNDO_NOTICE_TEXT, REDO_NOTICE_TEXT,
} from "./edit-text.ts";
import { createDocState } from "../core/doc-state.ts";
import { editRecordOf } from "../core/edit-record.ts";
import { movePages } from "../core/page-ops.ts";

test("editToastText: 삭제 — 한 장은 편집 전 쪽 번호, 여러 장은 개수", () => {
  assert.equal(editToastText({ kind: "delete", pages: ["a:3"], from: 3 }), "4쪽을 삭제했습니다");
  assert.equal(editToastText({ kind: "delete", pages: ["a:1", "a:3", "a:4"], from: 1 }), "쪽 3개를 삭제했습니다");
});

test("editToastText: 회전 — by 90 이 오른쪽", () => {
  assert.equal(editToastText({ kind: "rotate", pages: ["a:3"], from: 3, by: 90 }), "4쪽을 오른쪽으로 돌렸습니다");
  assert.equal(editToastText({ kind: "rotate", pages: ["a:3"], from: 3, by: -90 }), "4쪽을 왼쪽으로 돌렸습니다");
  assert.equal(editToastText({ kind: "rotate", pages: ["a:0", "a:1", "a:2"], from: 0, by: 90 }), "쪽 3개를 오른쪽으로 돌렸습니다");
  assert.equal(editToastText({ kind: "rotate", pages: ["a:0", "a:1", "a:2"], from: 0, by: -90 }), "쪽 3개를 왼쪽으로 돌렸습니다");
});

test("editToastText: 이동 — 한 장은 '자리로', 여러 장은 '자리부터'", () => {
  assert.equal(editToastText({ kind: "move", pages: ["a:2"], from: 2, to: 4 }), "3쪽을 5번째 자리로 옮겼습니다");
  assert.equal(editToastText({ kind: "move", pages: ["a:0", "a:1", "a:2"], from: 0, to: 4 }), "쪽 3개를 5번째 자리부터 옮겼습니다");
});

test("editToastText: 끼워 넣기 — 원본 이름이 있으면 앞에, 없으면 빼고", () => {
  const pages = Array.from({ length: 12 }, (_, i) => `b:${i}`);
  const record = { kind: "insert", pages, at: 7, source: "b" } as const;
  assert.equal(editToastText(record, "보고서.pdf"), "보고서.pdf 의 쪽 12개를 8번째 자리에 넣었습니다");
  assert.equal(editToastText(record), "쪽 12개를 8번째 자리에 넣었습니다");
  assert.equal(editToastText(record, ""), "쪽 12개를 8번째 자리에 넣었습니다");
});

test("editToastText: 빈 쪽", () => {
  assert.equal(editToastText({ kind: "blank", pages: ["blank-1"], at: 7 }), "빈 쪽을 8번째 자리에 넣었습니다");
});

test("editToastText: 이동 — 한 장은 쪽 번호와 자리", () => {
  assert.equal(editToastText({ kind: "move", pages: ["a:2"], from: 2, to: 4 }), "3쪽을 5번째 자리로 옮겼습니다");
});

test("actionLabel: 선택이 없으면 지금 쪽 번호", () => {
  assert.equal(actionLabel("delete", { selected: 0, currentPage: 3 }), "3쪽 삭제");
  assert.equal(actionLabel("rotate-left", { selected: 0, currentPage: 3 }), "3쪽 왼쪽으로 회전");
  assert.equal(actionLabel("rotate-right", { selected: 0, currentPage: 3 }), "3쪽 오른쪽으로 회전");
  assert.equal(actionLabel("extract", { selected: 0, currentPage: 3 }), "3쪽 추출");
});

test("actionLabel: 선택이 있으면 늘 '선택한 n쪽'(한 장이어도)", () => {
  assert.equal(actionLabel("delete", { selected: 4, currentPage: 3 }), "선택한 4쪽 삭제");
  assert.equal(actionLabel("rotate-left", { selected: 4, currentPage: 3 }), "선택한 4쪽 왼쪽으로 회전");
  assert.equal(actionLabel("rotate-right", { selected: 4, currentPage: 3 }), "선택한 4쪽 오른쪽으로 회전");
  assert.equal(actionLabel("extract", { selected: 4, currentPage: 3 }), "선택한 4쪽 추출");
  assert.equal(actionLabel("rotate-left", { selected: 1, currentPage: 9 }), "선택한 1쪽 왼쪽으로 회전");
});

test("넣을 자리 이름표", () => {
  assert.equal(insertPointLabel(7), "7쪽 뒤에 넣기");
  assert.equal(blankPointLabel(7), "7쪽 뒤에 빈 쪽 추가");
});

test("넣을 자리 이름표: 맨 앞 자리(0)는 '맨 앞에'", () => {
  assert.equal(insertPointLabel(0), "맨 앞에 넣기");
  assert.equal(blankPointLabel(0), "맨 앞에 빈 쪽 추가");
  assert.equal(insertPointLabel(1), "1쪽 뒤에 넣기");
});

test("수는 ko-KR 자리 구분(1,000 이상), 1,000 미만은 그대로", () => {
  const many = Array.from({ length: 1500 }, (_, i) => `a:${i}`);
  assert.equal(editToastText({ kind: "delete", pages: many, from: 0 }), "쪽 1,500개를 삭제했습니다");
  assert.equal(editToastText({ kind: "delete", pages: ["a:1233"], from: 1233 }), "1,234쪽을 삭제했습니다");
  assert.equal(editToastText({ kind: "move", pages: ["a:0"], from: 0, to: 2999 }), "1쪽을 3,000번째 자리로 옮겼습니다");
  assert.equal(editToastText({ kind: "insert", pages: many, at: 1999, source: "b" }), "쪽 1,500개를 2,000번째 자리에 넣었습니다");
  assert.equal(editToastText({ kind: "blank", pages: ["blank-1"], at: 1000 }), "빈 쪽을 1,001번째 자리에 넣었습니다");
  assert.equal(actionLabel("delete", { selected: 1200, currentPage: 3 }), "선택한 1,200쪽 삭제");
  assert.equal(actionLabel("extract", { selected: 0, currentPage: 2500 }), "2,500쪽 추출");
  assert.equal(insertPointLabel(1000), "1,000쪽 뒤에 넣기");
  assert.equal(blankPointLabel(999), "999쪽 뒤에 빈 쪽 추가");
});

test("editToastText: 원본 이름의 방향 제어·제어 문자를 빼고 문장이 뒤집히지 않게 한다", () => {
  const record = { kind: "insert", pages: ["b:0"], at: 0, source: "b" } as const;
  assert.equal(editToastText(record, "a\u202efdp.exe"), "afdp.exe 의 쪽 1개를 1번째 자리에 넣었습니다");
  assert.equal(editToastText(record, "\u2067보고\u0000서\u2069.pdf"), "보고서.pdf 의 쪽 1개를 1번째 자리에 넣었습니다");
  // 보이는 글자가 남지 않으면 이름 없이
  assert.equal(editToastText(record, "\u202e\u200f "), "쪽 1개를 1번째 자리에 넣었습니다");
});

test("editToastText: 아주 긴 원본 이름은 가운데를 줄인다(확장자는 남긴다)", () => {
  const record = { kind: "insert", pages: ["b:0"], at: 0, source: "b" } as const;
  const name = `${"가".repeat(30)}${"나".repeat(30)}.pdf`;
  const text = editToastText(record, name);
  assert.match(text, /^가+…나+\.pdf 의 쪽 1개를 1번째 자리에 넣었습니다$/);
});

test("떨어진 쪽들을 그 사이로 모은 이동(기록표 from === to)도 옮겼다는 문구", () => {
  const s5 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });
  const record = editRecordOf(movePages(s5, ["a:0", "a:2"], "a:1"));
  assert.deepEqual(record, { kind: "move", pages: ["a:0", "a:2"], from: 0, to: 0 });
  assert.ok(record?.kind === "move");
  assert.equal(editToastText(record), "쪽 2개를 1번째 자리부터 옮겼습니다");
});

test("막는 이유 문구", () => {
  assert.equal(VIEW_ONLY_EDIT_REASON, "보기 전용 문서라 쪽을 편집할 수 없습니다");
  assert.equal(DELETE_ALL_REASON, "모든 쪽을 지울 수는 없습니다. 한 쪽은 남아야 합니다");
  assert.equal(INSERTING_EDIT_REASON, "PDF 를 끼워 넣는 동안에는 쪽을 편집할 수 없습니다");
});

test("splitNoticeName: 알림 문구 앞의 파일 이름을 떼어 낸다(없거나 맞지 않으면 null)", () => {
  assert.deepEqual(splitNoticeName("부록.pdf 의 쪽 2개를 2번째 자리에 넣었습니다", "부록.pdf"), { name: "부록.pdf", rest: " 의 쪽 2개를 2번째 자리에 넣었습니다" });
  assert.deepEqual(splitNoticeName("3쪽을 삭제했습니다", undefined), { name: null, rest: "3쪽을 삭제했습니다" });
  assert.deepEqual(splitNoticeName("3쪽을 삭제했습니다", "다른.pdf"), { name: null, rest: "3쪽을 삭제했습니다" });
  assert.deepEqual(splitNoticeName("x.pdf 의 쪽", ""), { name: null, rest: "x.pdf 의 쪽" });
  // 이름으로 시작해도 " 의 " 가 바로 뒤따르지 않으면 이름이 아니다(이름이 더 긴 낱말의 앞부분인 경우)
  assert.deepEqual(splitNoticeName("부록.pdf 의 쪽", "부록"), { name: null, rest: "부록.pdf 의 쪽" });
  assert.deepEqual(splitNoticeName("부록.pdf을 넣었습니다", "부록.pdf"), { name: null, rest: "부록.pdf을 넣었습니다" });
});

test("dragBadgeText: 끄는 장수 — 한 장이면 쪽 번호, 여러 장이면 개수(자리 구분)", () => {
  assert.equal(dragBadgeText(1, 7), "7쪽");
  assert.equal(dragBadgeText(2, 5), "쪽 2개");
  assert.equal(dragBadgeText(3, 1), "쪽 3개");
  assert.equal(dragBadgeText(1200, 1), "쪽 1,200개");
  assert.equal(dragBadgeText(1, 1500), "1,500쪽");
});

test("thumbOptionName: 쪽 번호, 빈 쪽, 그리지 못한 쪽", () => {
  assert.equal(thumbOptionName(3, { blank: false, failed: false }), "3쪽");
  assert.equal(thumbOptionName(3, { blank: true, failed: false }), "3쪽, 빈 쪽");
  assert.equal(thumbOptionName(3, { blank: false, failed: true }), "3쪽, 미리보기를 표시하지 못했습니다");
});

test("패널(aside) 이름은 안의 목록 이름(「쪽 목록」)과 다르다(낭독기가 같은 이름을 두 번 읽지 않게)", () => {
  assert.notEqual(THUMB_PANEL_NAME, "쪽 목록");
});

test("최종 검토 Minor 12: 실행 취소·다시 실행 알림 문구는 문구 파일에", () => {
  assert.equal(UNDO_NOTICE_TEXT, "실행 취소했습니다");
  assert.equal(REDO_NOTICE_TEXT, "다시 실행했습니다");
});
