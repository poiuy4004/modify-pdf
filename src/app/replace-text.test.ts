// 4단계 B 과제 9: 찾아 바꾸기 문구(스펙 5.5) — 요약 줄은 0 인 줄·까닭을 뺀다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReplaceSummary } from "../core/line-replace-summary.ts";
import { appliedText, fontStepText, progressText, REPLACE_TEXT, summaryText } from "./replace-text.ts";

const ZERO = { kept: 0, shifted: 0, erased: 0, same: 0, font: 0, blocked: 0, "duplicate-page": 0, unreadable: 0, "no-text": 0, conflict: 0, limit: 0, refused: 0, unseen: 0, imported: 0, "same-name": 0, fallback: 0 };
const sum = (over: Partial<Omit<ReplaceSummary, "buckets">> & { buckets?: Partial<ReplaceSummary["buckets"]> }): ReplaceSummary => ({
  screenTotal: 0, accepted: 0, extra: 0, truncated: false, dropped: 0, unreadPages: 0, redacted: false, ...over, buckets: { ...ZERO, ...over.buckets },
});

test("요약 문구 — 0 인 줄은 빠진다", () => {
  assert.deepEqual(summaryText(sum({ screenTotal: 12, accepted: 3, buckets: { kept: 3 } })), [
    "찾기 결과 12곳 가운데 바꿀 수 있는 곳 3곳",
    "그대로 3곳",
  ]);
  assert.deepEqual(
    summaryText(sum({
      screenTotal: 12_000, accepted: 1_500, extra: 2, truncated: true, dropped: 1, unreadPages: 3,
      buckets: { kept: 1_000, shifted: 400, erased: 100, same: 6, font: 2, blocked: 3, "duplicate-page": 7, unreadable: 1, "no-text": 2, conflict: 0, refused: 4, unseen: 5 },
    })),
    [
      "찾기 결과 12,000곳 가운데 바꿀 수 있는 곳 1,500곳",
      "그대로 1,000곳",
      "자리 달라짐 400곳",
      "지움 100곳",
      "바꿀 수 없음 19곳 — 글꼴 필요 2곳, 고칠 수 없는 줄 3곳, 문서에 여러 번 쓰인 쪽 7곳, 내용을 읽지 못한 쪽 1곳, 고칠 수 있는 글이 없는 쪽 2곳, 그 밖의 까닭 4곳",
      "이미 바꿀 말과 같은 글 6곳(바뀌지 않습니다)",
      "그 밖 5곳(줄을 넘는 일치·넣은 텍스트 상자 등 — 바꾸지 않습니다)",
      "화면 찾기에 보이지 않던 곳 2곳이 위 수에 함께 들어 있습니다",
      "곳이 많은 쪽은 앞의 10,000곳까지만 보았습니다 — 그 뒤의 곳은 바꾸지 않습니다",
      "함께 되돌리는 고친 줄 1개(바꾼 뒤 쪽의 편집을 함께 계산하면 받아지지 않는 줄)",
      "찾기가 읽지 못한 쪽 3쪽은 보지 않아 그 쪽의 곳은 바꾸지 않습니다",
    ],
  );
});

test("빈 결과·바꿀 수 없음만 — 머리 뒤에 빈 결과 문구", () => {
  assert.deepEqual(summaryText(sum({ screenTotal: 2, buckets: { conflict: 2 } })), [
    "찾기 결과 2곳 가운데 바꿀 수 있는 곳 0곳",
    REPLACE_TEXT.empty,
    "바꿀 수 없음 2곳 — 함께 고칠 수 없음 2곳",
  ]);
  assert.equal(REPLACE_TEXT.empty, "바꿀 수 있는 곳이 없습니다");
});

test("알림 문구: 적용·진행·한 곳·못 바꿈·stale·취소", () => {
  assert.equal(appliedText(1_234, 0), "1,234곳을 바꿨습니다");
  assert.equal(appliedText(3, 2), "3곳을 바꿨습니다 — 함께 되돌린 줄 2개");
  assert.equal(appliedText(3, 0, 1), "3곳을 바꿨습니다 — 찾기가 읽지 못한 쪽 1쪽은 바꾸지 않았습니다");
  assert.equal(appliedText(3, 2, 4), "3곳을 바꿨습니다 — 함께 되돌린 줄 2개, 찾기가 읽지 못한 쪽 4쪽은 바꾸지 않았습니다");
  assert.equal(REPLACE_TEXT.same, "이미 바꿀 말과 같은 글이라 바뀌지 않았습니다");
  assert.equal(progressText(2, 10), "쪽 2/10 확인 중");
  assert.equal(REPLACE_TEXT.one, "바꿨습니다");
  assert.equal(REPLACE_TEXT.none, "이곳은 바꿀 수 없습니다");
  assert.equal(REPLACE_TEXT.stale, "문서가 바뀌어 다시 확인해야 합니다");
  assert.equal(REPLACE_TEXT.cancelled, "바꾸기를 멈췄습니다");
  assert.equal(REPLACE_TEXT.truncatedFind, "찾기 결과가 10,000곳을 넘어 모두 바꾸기를 할 수 없습니다 — 찾을 말을 좁혀 주세요");
  assert.equal(REPLACE_TEXT.waitFind, "찾기가 끝나면 확인합니다");
});

test("요약 문구 — 계산 상한에 닿아 바꾸지 않은 곳(replace-limit, 최종 검토 I1)은 바꿀 수 없음의 까닭 하나로 센다", () => {
  assert.deepEqual(summaryText(sum({ screenTotal: 10, accepted: 6, buckets: { kept: 6, conflict: 1, limit: 3 } })), [
    "찾기 결과 10곳 가운데 바꿀 수 있는 곳 6곳",
    "그대로 6곳",
    "바꿀 수 없음 4곳 — 함께 고칠 수 없음 1곳, 한 쪽에 함께 확인할 곳이 많음 3곳",
  ]);
});

test("과제 9: 새 글자 칸 — 대체 글꼴·가져온 글자·같은 이름 글꼴(스펙 5.5: 그대로·자리 달라짐·지움 다음), 글꼴 확인 단계 문구", () => {
  assert.deepEqual(summaryText(sum({ screenTotal: 9, accepted: 9, buckets: { kept: 1, imported: 2, "same-name": 3, fallback: 1, shifted: 2 } })), [
    "찾기 결과 9곳 가운데 바꿀 수 있는 곳 9곳",
    "그대로 1곳",
    "자리 달라짐 2곳",
    "대체 글꼴 1곳",
    "가져온 글자 2곳",
    "같은 이름 글꼴 3곳",
  ]);
  assert.equal(REPLACE_TEXT.fontStep, "글꼴 확인");
  // 수정 1 m4: 둘째 단계 안의 두 걸음 — 조각 n/M 다음 쪽 n/K
  assert.equal(fontStepText("font-slots", 1, 12), "글꼴 확인 — 조각 1/12");
  assert.equal(fontStepText("font-pages", 1_000, 1_200), "글꼴 확인 — 쪽 1,000/1,200");
});

test("적용된 가리기 영역이 있으면 끝에 고정 문구 하나 — 셈은 싣지 않는다(5단계 B1 I11)", () => {
  assert.deepEqual(summaryText(sum({ screenTotal: 3, accepted: 1, unreadPages: 1, redacted: true, buckets: { kept: 1, unseen: 2 } })), [
    "찾기 결과 3곳 가운데 바꿀 수 있는 곳 1곳",
    "그대로 1곳",
    "그 밖 2곳(줄을 넘는 일치·넣은 텍스트 상자 등 — 바꾸지 않습니다)",
    "찾기가 읽지 못한 쪽 1쪽은 보지 않아 그 쪽의 곳은 바꾸지 않습니다",
    "가린 영역의 줄은 바꾸지 않습니다",
  ]);
});
