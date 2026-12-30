import { test } from "node:test";
import assert from "node:assert/strict";
import { findAnnouncement, findPositionText, findCountText, findMessage, findProgressText, pickSelectionQuery, queryFromSelection, type FindSummary } from "./find-messages.ts";

const base: FindSummary = { query: "계약", status: "done", count: 27, current: 2, truncated: false, failedPages: 0, textPages: 5, stopped: false, searchedPages: 40 };

test("개수: 현재 / 전체, 상한이면 '건 이상', 천 단위 쉼표", () => {
  assert.equal(findCountText(base), "3 / 27");
  assert.equal(findCountText({ ...base, count: 10000, truncated: true, current: 0 }), "1 / 10,000건 이상");
  assert.equal(findCountText({ ...base, current: null }), "– / 27");
  assert.equal(findCountText({ ...base, count: 0, current: null }), "");
  assert.equal(findCountText({ ...base, query: " " }), "");
});

test("안내: 없음 / 글자 정보 없음 / 일부 실패(다시 시도)", () => {
  assert.equal(findMessage(base), null);
  assert.deepEqual(findMessage({ ...base, count: 0, current: null }), { text: "찾는 내용이 없습니다", retry: false });
  assert.deepEqual(findMessage({ ...base, count: 0, current: null, textPages: 0 }), { text: "글자 정보가 없는 문서입니다", retry: false });
  assert.deepEqual(findMessage({ ...base, failedPages: 2 }), { text: "일부 쪽을 읽지 못했습니다", retry: true });
  assert.deepEqual(findMessage({ ...base, count: 0, current: null, textPages: 0, failedPages: 3 }), { text: "일부 쪽을 읽지 못했습니다", retry: true });
  assert.equal(findMessage({ ...base, status: "searching", count: 0, current: null }), null);
});

test("진행 문구", () => {
  assert.equal(findProgressText(12, 777), "12쪽 / 전체 777쪽 찾는 중");
  assert.equal(findProgressText(1200, 3000), "1,200쪽 / 전체 3,000쪽 찾는 중");
});

test("보조기기 알림: 다 찾았을 때만", () => {
  assert.equal(findAnnouncement({ ...base, status: "searching" }), "");
  assert.equal(findAnnouncement(base), "27건을 찾았습니다.");
  assert.equal(findAnnouncement({ ...base, truncated: true, count: 10000 }), "10,000건 이상을 찾았습니다. 10,000건까지만 보입니다.");
  assert.equal(findAnnouncement({ ...base, count: 0, current: null }), "찾는 내용이 없습니다.");
  assert.equal(findAnnouncement({ ...base, failedPages: 1 }), "27건을 찾았습니다. 일부 쪽을 읽지 못했습니다.");
});

test("보조기기 알림: 편집 뒤 다시 찾은 판은 편집 문구를 앞에 이어 붙인다(편집 알림이 덮여 사라지지 않게 — 과제 10 검토 Minor 4)", () => {
  assert.equal(findAnnouncement({ ...base, lead: "3쪽을 삭제했습니다" }), "3쪽을 삭제했습니다. 27건을 찾았습니다.");
  assert.equal(findAnnouncement({ ...base, lead: "3쪽을 삭제했습니다", status: "searching" }), "");
  assert.equal(findAnnouncement({ ...base, lead: "" }), "27건을 찾았습니다.");
});

test("선택한 글로 검색어 채우기: 한 줄·200자 이하만", () => {
  assert.equal(queryFromSelection(" 계약서 "), "계약서");
  assert.equal(queryFromSelection(""), null);
  assert.equal(queryFromSelection("   "), null);
  assert.equal(queryFromSelection("갑\n을"), null);
  assert.equal(queryFromSelection("가".repeat(200)), "가".repeat(200));
  assert.equal(queryFromSelection("가".repeat(201)), null);
});

test("선택 글로 채우기는 선택이 문서 글자층 안일 때만 — 입력란 안 선택(쪽 번호 '12')은 아니다", () => {
  const sel = { text: "계약서", anchorInText: true, focusInText: true, activeInEntry: false };
  assert.equal(pickSelectionQuery(sel), "계약서");
  assert.equal(pickSelectionQuery({ ...sel, text: "12", anchorInText: false, focusInText: false, activeInEntry: true }), null);
  assert.equal(pickSelectionQuery({ ...sel, activeInEntry: true }), null);
  assert.equal(pickSelectionQuery({ ...sel, anchorInText: false }), null);
  assert.equal(pickSelectionQuery({ ...sel, focusInText: false }), null);
  assert.equal(pickSelectionQuery({ ...sel, text: "갑\n을" }), null);
  assert.equal(pickSelectionQuery({ ...sel, text: "  " }), null);
  assert.equal(pickSelectionQuery({ ...sel, text: "가".repeat(201) }), null);
});

test("멈춤(찾는 중 Esc): 찾은 쪽까지의 안내와 다시 시도, 알림", () => {
  const st = { ...base, stopped: true, searchedPages: 61 };
  assert.deepEqual(findMessage(st), { text: "찾기를 멈췄습니다(61쪽 살펴봄)", retry: true });
  assert.deepEqual(findMessage({ ...st, count: 0, current: null, textPages: 0 }), { text: "찾기를 멈췄습니다(61쪽 살펴봄)", retry: true });
  assert.equal(findAnnouncement(st), "찾기를 멈췄습니다. 27건을 찾았습니다.");
  assert.equal(findAnnouncement({ ...st, count: 0, current: null }), "찾기를 멈췄습니다. 찾은 곳이 없습니다.");
});

test("findPositionText: 「1,234건 가운데 3번째」(0부터 받아 1부터)", () => {
  assert.equal(findPositionText(1234, 2), "1,234건 가운데 3번째");
});

test("가린 쪽을 건너뛴 안내(5단계 B1 과제 10 — 문구는 화면이 넘긴다): 일치가 있어도 보이고, 다시 시도는 없다(찾기를 다시 해도 미리보기가 생기지 않는다). 알림에도 잇는다", () => {
  const note = "가린 쪽 2개는 미리보기를 만들지 못해 찾지 못했습니다";
  assert.deepEqual(findMessage({ ...base, skippedNote: note }), { text: note, retry: false });
  assert.deepEqual(findMessage({ ...base, count: 0, current: null, skippedNote: note }), { text: note, retry: false });
  assert.deepEqual(findMessage({ ...base, failedPages: 1, skippedNote: note }), { text: `일부 쪽을 읽지 못했습니다. ${note}`, retry: true }, "둘 다 보이고 다시 시도(과제 10 수정 1)");
  assert.equal(findAnnouncement({ ...base, failedPages: 1, skippedNote: note }), `27건을 찾았습니다. 일부 쪽을 읽지 못했습니다. ${note}.`);
  assert.equal(findAnnouncement({ ...base, count: 0, current: null, failedPages: 1, skippedNote: note }), `일부 쪽을 읽지 못했습니다. ${note}.`);
  assert.equal(findAnnouncement({ ...base, skippedNote: note }), `27건을 찾았습니다. ${note}.`);
  assert.equal(findAnnouncement({ ...base, count: 0, current: null, skippedNote: note }), `${note}.`);
  assert.equal(findMessage({ ...base, skippedNote: "" }), null, "빈 문구는 없는 것");
});
