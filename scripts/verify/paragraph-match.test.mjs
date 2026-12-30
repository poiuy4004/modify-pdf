// 문단 후보 선행 측정의 순수 부분 시험(5단계 D 과제 2 — 스펙 8.4)
import assert from "node:assert/strict";
import { test } from "node:test";
import { hangulMajority, joinEvidence, justifiedByScript, matches, pickSeeded, squash, textParagraphs } from "./paragraph-match.mjs";

test("textParagraphs: 빈 줄로 문단을 가르고 줄 글에서 공백을 뺀다", () => {
  assert.deepEqual(textParagraphs("가 나\n다 라\n\n마\n\f"), [["가나", "다라"], ["마"]]);
});

test("matches(8.4): 후보의 줄 집합이 pdftotext 문단 하나의 줄 집합과 같을 때만", () => {
  const paragraphs = [["가나", "다라"], ["마바", "사아", "자차"]];
  assert.equal(matches(["가 나", "다 라"], paragraphs), true);
  assert.equal(matches(["마 바", "사 아"], paragraphs), false); // 한 줄 모자람
  assert.equal(matches(["가 나", "다 라", "마 바"], paragraphs), false); // 두 문단에 걸침
});

test("pickSeeded: 같은 씨앗이면 같은 표본, 수가 모자라면 전부", () => {
  const items = Array.from({ length: 50 }, (_, i) => i);
  assert.deepEqual(pickSeeded(items, 5, 7), pickSeeded(items, 5, 7));
  assert.notDeepEqual(pickSeeded(items, 5, 7), pickSeeded(items, 5, 8));
  assert.equal(pickSeeded(items, 80, 7).length, 50);
});

test("joinEvidence: 줄 경계마다 한글 낱말 중간 줄바꿈·영문 줄 끝 하이픈을 센다", () => {
  assert.deepEqual(joinEvidence(["문단을 다시 나", "눈다", "re-", "flow text", "끝 줄"]), { pairs: 4, koreanMid: 1, hyphenEnd: 1 });
});

test("squash: 모든 공백 글자를 뺀다", () => assert.equal(squash(" a b\tc "), "abc"));

// 조정자 판정 1(양쪽 맞춤 막힘의 글자 갈래): 공백을 뺀 글자 가운데 한글이 절반을 넘으면 한글 후보
test("hangulMajority: 공백을 뺀 글자의 과반이 한글일 때만", () => {
  assert.equal(hangulMajority(["가나다 ab", "라마"]), true);
  assert.equal(hangulMajority(["가나 abc"]), false);
  assert.equal(hangulMajority(["가나 ab"]), false); // 정확히 절반은 과반이 아니다
  assert.equal(hangulMajority([" ", ""]), false);
});

// 조정자 판정 1: 양쪽 맞춤 막힘을 한글 과반 후보와 그 밖으로 가르고, 오른쪽 끝이 모여 막힌(ends) 것 가운데 Tc=Tw=0 인 것의 끝 줄 수를 모은다
// (줄마다 Tc·Tw 가 달라 막힌 것은 첫 줄 값이 0 이어도 늘린 문단이므로 flat 에 넣지 않는다)
test("justifiedByScript: 글자 갈래마다 후보·막힘·까닭 갈래, Tc=Tw=0 막힘의 끝 줄 수", () => {
  const j = (by, tc, tw, edge, inner) => ({ by, tc, tw, edge, inner });
  const got = justifiedByScript([
    { hangul: true, justify: null },
    { hangul: true, justify: j("ends", 0, 0, 4, 5) },
    { hangul: true, justify: j("ends", 0, 0.3, 3, 3) },
    { hangul: true, justify: j("tctw", 0, 0, 1, 2) },
    { hangul: false, justify: j("ends", 0, 0, 2, 2) },
    { hangul: false, justify: null },
  ]);
  assert.deepEqual(got.hangul, { candidates: 4, justified: 3, byEnds: 2, byTcTw: 1, flat: 1, flatEdge: 4, flatInner: 5 });
  assert.deepEqual(got.other, { candidates: 2, justified: 1, byEnds: 1, byTcTw: 0, flat: 1, flatEdge: 2, flatInner: 2 });
});

// 과제 2 고침 2(검토 M3): 스펙 8.4 는 줄 "집합"을 견준다 — 차례는 보지 않고, 같은 줄이 두 번이면 두 번(다중집합)
test("matches: 줄 차례가 달라도 줄 집합이 같으면 일치, 같은 줄의 개수가 다르면 아니다", () => {
  assert.equal(matches(["다 라", "가 나"], [["가나", "다라"]]), true);
  assert.equal(matches(["가 나", "가 나"], [["가나", "다라"]]), false);
});

// 과제 2 고침 2(검토 M4): 쪽 나눔(\f)은 문단을 가르고, 하이픈 뒤가 라틴 소문자가 아니면 낱말 잇기 근거가 아니다
test("textParagraphs: 줄 안의 쪽 나눔(\\f)도 문단을 가른다", () => {
  assert.deepEqual(textParagraphs("abc\fdef"), [["abc"], ["def"]]);
});
test("joinEvidence: 하이픈 뒤가 숫자·대문자면 줄 끝 하이픈으로 세지 않는다", () => {
  assert.deepEqual(joinEvidence(["COVID-", "19 대응", "Anglo-", "Saxon"]), { pairs: 3, koreanMid: 0, hyphenEnd: 0 });
});
