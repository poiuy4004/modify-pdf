// 과제 17: 서명 창의 순수 규칙 — 탭 목록 키보드, 최근 서명 단추 이름, [넣기]가 막힌 까닭, 지켜볼 글꼴.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SIGNATURE_DRAW_EMPTY_TEXT, SIGNATURE_FONT_CANCELLED_TEXT, SIGNATURE_FONT_FAILED_TEXT, SIGNATURE_FONT_WAIT_TEXT, SIGNATURE_IMAGE_EMPTY_TEXT,
  SIGNATURE_IMAGE_FAILED_TEXT, SIGNATURE_IMAGE_WAIT_TEXT, SIGNATURE_NO_PAGE_TEXT, SIGNATURE_TABS, SIGNATURE_TEXT_EMPTY_TEXT,
  fontToWatch, insertBlockReason, recentLabel, tabAfterKey, type InsertInput,
} from "./signature-logic.ts";

test("탭은 그리기·글자로·그림 올리기 차례", () => {
  assert.deepEqual(SIGNATURE_TABS.map((t) => t.label), ["그리기", "글자로", "그림 올리기"]);
});

test("탭 키: ←→ 는 돌아가며, Home·End 는 처음·끝, 그 밖의 키는 null", () => {
  assert.equal(tabAfterKey("draw", "ArrowRight"), "text");
  assert.equal(tabAfterKey("image", "ArrowRight"), "draw");
  assert.equal(tabAfterKey("draw", "ArrowLeft"), "image");
  assert.equal(tabAfterKey("text", "ArrowLeft"), "draw");
  assert.equal(tabAfterKey("text", "Home"), "draw");
  assert.equal(tabAfterKey("text", "End"), "image");
  assert.equal(tabAfterKey("text", "ArrowDown"), null);
  assert.equal(tabAfterKey("text", "Enter"), null);
});

test("최근 서명 단추 이름: 그린 서명·글·그림, 번호는 1부터", () => {
  assert.equal(recentLabel({ kind: "ink", strokes: [[0, 0]], aspect: 1 }, 1), "최근 서명 1: 그린 서명");
  assert.equal(recentLabel({ kind: "text", text: "홍길동" }, 2), "최근 서명 2: 홍길동");
  assert.equal(recentLabel({ kind: "image", asset: "img-1", aspect: 1 }, 3), "최근 서명 3: 그림");
});

const base: InsertInput = { tab: "draw", blocked: null, hasPage: true, inkPoints: 0, text: "", fonts: { pen: "ready", fallback: "ready" }, upload: "none" };

test("[넣기]가 막힌 까닭: 그리기 — 획이 없으면 \"서명을 먼저 그려 주세요\"", () => {
  assert.equal(SIGNATURE_DRAW_EMPTY_TEXT, "서명을 먼저 그려 주세요");
  assert.equal(insertBlockReason(base), SIGNATURE_DRAW_EMPTY_TEXT);
  assert.equal(insertBlockReason({ ...base, inkPoints: 1 }), null, "점 하나도 넣을 수 있다");
});

test("[넣기]가 막힌 까닭: 글자로 — 글이 비었거나(공백만 포함) 글꼴이 없으면", () => {
  const t = { ...base, tab: "text" as const };
  assert.equal(insertBlockReason(t), SIGNATURE_TEXT_EMPTY_TEXT);
  assert.equal(insertBlockReason({ ...t, text: "   " }), SIGNATURE_TEXT_EMPTY_TEXT);
  assert.equal(insertBlockReason({ ...t, text: " \u200b\u2060 " }), SIGNATURE_TEXT_EMPTY_TEXT, "폭 0 글자뿐(최종 검토 A2.M10)");
  assert.equal(insertBlockReason({ ...t, text: "홍길동" }), null);
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "loading", fallback: "ready" } }), SIGNATURE_FONT_WAIT_TEXT);
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "ready", fallback: "loading" } }), SIGNATURE_FONT_WAIT_TEXT, "대체 글꼴도 있어야 잰다");
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "failed", fallback: "ready" } }), SIGNATURE_FONT_FAILED_TEXT);
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "idle", fallback: "ready" } }), SIGNATURE_FONT_CANCELLED_TEXT);
  // 브라우저 확인: 나눔펜글씨를 취소했는데 대체 글꼴이 아직 받는 중이면, 미리보기는 「취소했습니다」인데 [넣기]는 「받는 중」이라 했다
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "idle", fallback: "loading" } }), SIGNATURE_FONT_CANCELLED_TEXT, "취소가 받는 중보다 앞선다");
  assert.equal(insertBlockReason({ ...t, text: "홍길동", fonts: { pen: "failed", fallback: "idle" } }), SIGNATURE_FONT_FAILED_TEXT, "실패가 가장 앞선다");
});

test("[넣기]가 막힌 까닭: 그림 올리기 — 안 골랐음·읽는 중·읽지 못함", () => {
  const t = { ...base, tab: "image" as const };
  assert.equal(insertBlockReason(t), SIGNATURE_IMAGE_EMPTY_TEXT);
  assert.equal(insertBlockReason({ ...t, upload: "converting" }), SIGNATURE_IMAGE_WAIT_TEXT);
  assert.equal(insertBlockReason({ ...t, upload: "error" }), SIGNATURE_IMAGE_FAILED_TEXT);
  assert.equal(insertBlockReason({ ...t, upload: "ready" }), null);
});

test("편집이 막혔으면(보기 전용·끼워 넣는 중) 그 까닭이 먼저, 쪽이 없으면 그다음", () => {
  assert.equal(insertBlockReason({ ...base, inkPoints: 5, blocked: "보기 전용 문서입니다" }), "보기 전용 문서입니다");
  assert.equal(insertBlockReason({ ...base, inkPoints: 5, hasPage: false }), SIGNATURE_NO_PAGE_TEXT);
});

test("지켜볼 글꼴: 나눔펜글씨가 아직이면 그것, 받았으면 대체 글꼴(본고딕 보통), 둘 다 받았으면 null", () => {
  assert.equal(fontToWatch({ pen: "loading", fallback: "loading" }), "pen-400");
  assert.equal(fontToWatch({ pen: "failed", fallback: "ready" }), "pen-400");
  assert.equal(fontToWatch({ pen: "ready", fallback: "loading" }), "sans-400");
  assert.equal(fontToWatch({ pen: "ready", fallback: "ready" }), null);
});
