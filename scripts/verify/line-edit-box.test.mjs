// 검증의 편집 상자(4단계 B 과제 12b): 고친 줄의 잉크 상자(LineInfo.ink)를 쓰고, 윤곽을 읽지 못한 줄(inkKnown false)을 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editBox, excludeBox, inkUnknownLines, savedLineInk, unionBox, unembedded } from "./line-edit-box.mjs";

const doc = {
  pages: [{ index: 2, lines: [
    { line: 0, box: [10, 10, 20, 20], ink: [5, 8, 20, 25], inkKnown: true },
    { line: 1, box: [10, 30, 20, 40], ink: [10, 30, 20, 40], inkKnown: false },
  ] }],
  units: new Map([["2:0", [{ kind: "glyph", embedded: true }]], ["2:1", [{ kind: "glyph", embedded: false }]]]),
};

test("편집 상자는 줄 상자가 아니라 잉크 상자다(결합 점처럼 전진폭 밖에 그린 잉크까지)", () => {
  assert.deepEqual(editBox(doc, 2, 0), [5, 8, 20, 25]);
  assert.equal(editBox(doc, 2, 9), undefined);
  assert.equal(editBox(doc, 0, 0), undefined);
});

test("윤곽을 읽지 못한 고친 줄(inkKnown false)을 쪽·줄로 적고, 내장 안 된 폰트 줄을 가른다", () => {
  const accepted = [{ page: 2, line: 0 }, { page: 2, line: 1 }];
  assert.deepEqual(inkUnknownLines(doc, accepted), [{ page: 3, line: 1 }]);
  assert.deepEqual(accepted.map((e) => unembedded(doc, e)), [false, true]);
});

test("기록 문구: 없으면 빈 글, 여덟 줄까지 적고 나머지는 …", async () => {
  const { inkNote } = await import("./line-edit-box.mjs");
  assert.equal(inkNote([]), "");
  assert.equal(inkNote([{ page: 3, line: 1 }]), "윤곽 모름(inkKnown false) 줄 1: 3쪽 1");
  assert.match(inkNote(Array.from({ length: 9 }, (_, i) => ({ page: 1, line: i }))), /줄 9: .* …$/);
});

test("unionBox(과제 14 수정 1): 옛 줄 잉크 ∪ 저장본 새 줄 잉크 — 한쪽이 없으면 다른 쪽 그대로", () => {
  assert.deepEqual(unionBox([10, 20, 100, 30], [10, 19, 120, 30]), [10, 19, 120, 30]);
  assert.deepEqual(unionBox([10, 20, 100, 30], [12, 21, 90, 29]), [10, 20, 100, 30], "안에 들면 옛 상자 그대로(지우기 편집)");
  assert.deepEqual(unionBox([10, 20, 100, 30], null), [10, 20, 100, 30]);
  assert.deepEqual(unionBox(undefined, [1, 2, 3, 4]), [1, 2, 3, 4]);
});

test("savedLineInk(과제 14 수정 1): 저장본 줄 정보에서 편집 글과 같은 글(공백 무시)이고 옛 잉크와 세로로 겹치는 줄의 잉크, 없으면 null", () => {
  const lines = [
    { line: 0, text: "가 나 다", ink: [0, 700, 50, 712] },
    { line: 5, text: "가나다", ink: [0, 500, 60, 512] },
    { line: 6, text: "다른 줄", ink: [0, 480, 60, 492] },
  ];
  assert.deepEqual(savedLineInk(lines, "가나다", [0, 501, 55, 511]), [0, 500, 60, 512], "같은 글이 둘이면 옛 자리와 겹치는 줄");
  assert.equal(savedLineInk(lines, "없는 글", [0, 501, 55, 511]), null);
  assert.equal(savedLineInk(lines, "가나다", [0, 100, 55, 110]), null, "세로로 겹치지 않으면 다른 줄");
});

test("savedLineInk(수정 2 m1c): 같은 높이의 다른 단(가로로 겹치지 않음)에 있는 같은 글은 고르지 않는다", () => {
  const lines = [
    { line: 1, text: "가나다", ink: [300, 500, 360, 512] }, // 오른쪽 단
    { line: 2, text: "가나다", ink: [0, 500, 60, 512] },
  ];
  assert.deepEqual(savedLineInk(lines, "가나다", [2, 501, 55, 511]), [0, 500, 60, 512]);
  assert.equal(savedLineInk([lines[0]], "가나다", [2, 501, 55, 511]), null);
});

test("excludeBox(수정 2 m1a·b): 옛 잉크 ∪ 새 잉크와 늘어난 폭(pt, 왼·아래·오른·위). 넘침(overflow) 편집은 넓히지 않고 옛 잉크만", () => {
  assert.deepEqual(excludeBox([10, 20, 100, 30], [10, 19.5, 112, 30], false), { box: [10, 19.5, 112, 30], grow: [0, 0.5, 12, 0], widened: true, overflow: false });
  assert.deepEqual(excludeBox([10, 20, 100, 30], [12, 21, 90, 29], false), { box: [10, 20, 100, 30], grow: [0, 0, 0, 0], widened: false, overflow: false });
  assert.deepEqual(excludeBox([10, 20, 100, 30], [10, 20, 130, 30], true), { box: [10, 20, 100, 30], grow: [0, 0, 0, 0], widened: false, overflow: true }, "넘친 줄이 덮은 이웃 화소를 가리지 않는다");
  assert.deepEqual(excludeBox([10, 20, 100, 30], null, false), { box: [10, 20, 100, 30], grow: [0, 0, 0, 0], widened: false, overflow: false });
});
