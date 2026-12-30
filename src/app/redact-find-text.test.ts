// 5단계 B3 과제 16: 찾기 창 [찾은 곳 가리기 표시]의 끝 문구 — 수가 같을 때·다를 때, 0 이 아닌 셈은 모두 보인다(GC17).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FindMarkCounts } from "./redact-find-state.ts";
import { findMarkFailedText, findMarkLines, findMarkStep } from "./redact-find-text.ts";

const base: FindMarkCounts = { matches: 3, added: 3, already: 0, capped: 0, unplaced: 0, unreadPages: 0, pdfjs: 3, truncated: false };

test("수가 같으면 「찾은 곳 n곳을 가리기 영역으로 표시했습니다」 한 줄(최종 고침 M-8 — n 은 곳 수)", () => {
  assert.deepEqual(findMarkLines(base), ["찾은 곳 3곳을 가리기 영역으로 표시했습니다"]);
});

test("수가 다르면 찾기 창 수·엔진 수·표시한 곳·새로 더한 영역·이미 있던 영역을 모두 보인다", () => {
  assert.deepEqual(findMarkLines({ ...base, matches: 2, added: 2 }), ["찾기 창 3곳·가리기 계산 2곳 가운데 2곳을 영역으로 표시했습니다 — 새로 더한 영역 2개"]);
  assert.deepEqual(findMarkLines({ ...base, pdfjs: 2 }), ["찾기 창 2곳·가리기 계산 3곳 가운데 3곳을 영역으로 표시했습니다 — 새로 더한 영역 3개"]);
  assert.deepEqual(findMarkLines({ ...base, matches: 3, truncated: true }).slice(0, 1), ["찾기 창 3곳 이상·가리기 계산 3곳 가운데 3곳을 영역으로 표시했습니다 — 새로 더한 영역 3개"]);
  // 엔진 수가 더 많고 상한에 걸림: 엔진 수 5 가 첫 줄에 보인다(검토 I2)
  assert.deepEqual(findMarkLines({ ...base, matches: 5, pdfjs: 4, added: 2, already: 1, capped: 2 }), [
    "찾기 창 4곳·가리기 계산 5곳 가운데 3곳을 영역으로 표시했습니다 — 새로 더한 영역 2개, 이미 있던 같은 영역 1개",
    "쪽마다 영역은 200개까지라 2곳은 표시하지 못했습니다",
  ]);
  assert.deepEqual(findMarkLines({ ...base, matches: 2, pdfjs: 3, added: 0, capped: 2 })[0], "찾기 창 3곳·가리기 계산 2곳 가운데 영역으로 표시한 곳이 없습니다 — 아래를 확인해 주세요");
});

test("일부가 이미 있으면 새로 더한 영역과 이미 있던 영역을 나눠 센다", () => {
  assert.deepEqual(findMarkLines({ ...base, matches: 5, pdfjs: 5, added: 2, already: 3 }), ["찾은 곳 5곳을 영역으로 덮었습니다 — 새로 더한 영역 2개, 이미 있던 같은 영역 3개"]);
});

test("상한·자리 못 정함·읽지 못한 쪽은 0 이 아니면 줄로 보인다", () => {
  assert.deepEqual(findMarkLines({ ...base, matches: 6, pdfjs: 6, capped: 2, unplaced: 1, unreadPages: 1 }), [
    "찾은 곳 3곳을 가리기 영역으로 표시했습니다",
    "쪽마다 영역은 200개까지라 2곳은 표시하지 못했습니다",
    "자리를 정하지 못한 곳 1곳은 다 표시하지 못했습니다 — 그곳은 직접 가려 주세요",
    "읽지 못한 쪽 1쪽 — 그 쪽의 글은 찾지 못했습니다",
  ]);
});

test("엔진이 하나도 찾지 못함·이미 모두 표시됨·모두 상한에 걸림", () => {
  assert.deepEqual(findMarkLines({ ...base, matches: 0, added: 0 }), ["찾기 창은 3곳을 찾았지만 가리기 계산에서는 찾은 곳이 없습니다 — 그곳은 직접 가려 주세요"]);
  assert.deepEqual(findMarkLines({ ...base, added: 0, already: 3 }), ["찾은 곳은 이미 가리기 영역으로 표시되어 있습니다"]);
  assert.deepEqual(findMarkLines({ ...base, added: 0, capped: 3 })[0], "찾은 곳을 영역으로 표시하지 못했습니다 — 아래를 확인해 주세요");
});

test("실패 문구와 진행 이름", () => {
  assert.equal(findMarkFailedText("error"), "영역을 표시하지 못했습니다");
  assert.equal(findMarkFailedText("stale"), "찾을 내용이나 문서가 바뀌어 영역을 표시하지 않았습니다");
  assert.equal(findMarkStep({ phase: "open", next: 0, total: 0 }), "문서를 여는 중");
  assert.equal(findMarkStep({ phase: "survey", next: 0, total: 0 }), "가리기 준비 중");
  assert.equal(findMarkStep({ phase: "work", next: 2, total: 9 }), "가리기 계산 2/9");
  assert.equal(findMarkStep({ phase: "find", next: 7, total: 9 }), "찾은 곳 표시 7/9");
});
