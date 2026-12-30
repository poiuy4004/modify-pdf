import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import { clipboardText, copyGapMessage, handlesTextCopy, keepsTextLayer, missingTextPages, selectionPages, textLayerFit } from "./text-layer-plan.ts";

const A4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
const SCALE_100 = 96 / 72;

test("selectionPages: 선택이 없으면 빈 집합", () => {
  assert.deepEqual([...selectionPages(null, null)], []);
});

test("selectionPages: 시작·끝 쪽만 담는다(사이 쪽은 담지 않는다)", () => {
  assert.deepEqual([...selectionPages(2, 49)].sort((a, b) => a - b), [2, 49]);
  assert.deepEqual([...selectionPages(49, 2)].sort((a, b) => a - b), [2, 49]);
});

test("selectionPages: 한 쪽 안의 선택·한쪽만 쪽 안", () => {
  assert.deepEqual([...selectionPages(5, 5)], [5]);
  assert.deepEqual([...selectionPages(null, 7)], [7]);
  assert.deepEqual([...selectionPages(3, null)], [3]);
});

test("keepsTextLayer: 그림이 있는 쪽은 글자층을 둔다(새로 만들 수 있다)", () => {
  assert.equal(keepsTextLayer({ drawn: true, hasLayer: false, holdsSelection: false }), true);
  assert.equal(keepsTextLayer({ drawn: true, hasLayer: true, holdsSelection: false }), true);
});

test("keepsTextLayer: 그림이 없는 쪽은 글자층을 만들지 않는다(그림보다 먼저 뜨지 않는다)", () => {
  assert.equal(keepsTextLayer({ drawn: false, hasLayer: false, holdsSelection: false }), false);
  assert.equal(keepsTextLayer({ drawn: false, hasLayer: false, holdsSelection: true }), false);
});

test("keepsTextLayer: 범위 밖으로 나가 그림을 놓아도 선택이 걸친 쪽의 글자층은 버리지 않는다", () => {
  assert.equal(keepsTextLayer({ drawn: false, hasLayer: true, holdsSelection: true }), true);
  assert.equal(keepsTextLayer({ drawn: false, hasLayer: true, holdsSelection: false }), false);
});

test("textLayerFit: 배율 100% A4 — PDF.js 글자층 배율과 정수 상자 보정", () => {
  const fit = textLayerFit(A4, SCALE_100);
  assert.equal(fit.totalScale, SCALE_100);
  // 595pt × 4/3 = 793.33 → 상자 793
  assert.ok(Math.abs(fit.x - 793 / (595 * SCALE_100)) < 1e-12);
  assert.ok(Math.abs(fit.y - 1123 / (842 * SCALE_100)) < 1e-12);
});

test("textLayerFit: userUnit 은 글자층 배율에 곱한다(PDF.js 의 --total-scale-factor = scale × userUnit)", () => {
  const fit = textLayerFit({ box: [0, 0, 300, 400], rotation: 0, userUnit: 2 }, 1.5);
  assert.equal(fit.totalScale, 3);
  assert.equal(fit.x, 1);
  assert.equal(fit.y, 1);
});

test("textLayerFit: 회전 90 은 화면 축 기준 보정(가로·세로가 바뀐 상자)", () => {
  const fit = textLayerFit({ box: [0, 0, 595, 842], rotation: 90, userUnit: 1 }, SCALE_100);
  assert.ok(Math.abs(fit.x - 1123 / (842 * SCALE_100)) < 1e-12);
  assert.ok(Math.abs(fit.y - 793 / (595 * SCALE_100)) < 1e-12);
});

test("textLayerFit: 쓸 수 없는 쪽 크기는 A4 로 보고 배율은 유한하다", () => {
  const fit = textLayerFit({ box: [0, 0, Number.NaN, 842], rotation: 0, userUnit: 1 }, SCALE_100);
  assert.ok(Number.isFinite(fit.totalScale) && Number.isFinite(fit.x) && Number.isFinite(fit.y));
});

test("clipboardText: 선택 문자열에서 NUL 만 뺀다(줄바꿈·탭·공백은 그대로)", () => {
  assert.equal(clipboardText("a\u0000b\nc\td e"), "ab\nc\td e");
  assert.equal(clipboardText("계약 기간은"), "계약 기간은");
});

test("handlesTextCopy: 글자층에 걸친 선택이면 우리가 복사한다", () => {
  assert.equal(handlesTextCopy({ editableTarget: false, collapsed: false, touchesTextLayer: true }), true);
});

test("handlesTextCopy: 입력란·편집 가능한 곳이 대상이면 손대지 않는다(입력란 복사를 막지 않게)", () => {
  assert.equal(handlesTextCopy({ editableTarget: true, collapsed: false, touchesTextLayer: true }), false);
});

test("handlesTextCopy: 빈 선택·글자층 밖 선택은 손대지 않는다", () => {
  assert.equal(handlesTextCopy({ editableTarget: false, collapsed: true, touchesTextLayer: true }), false);
  assert.equal(handlesTextCopy({ editableTarget: false, collapsed: false, touchesTextLayer: false }), false);
});

test("missingTextPages: 시작·끝 사이에서 글자층이 없는 쪽(0부터)", () => {
  const has = (set: number[]) => (p: number) => set.includes(p);
  assert.deepEqual(missingTextPages(2, 49, has([2, 47, 48, 49])), Array.from({ length: 44 }, (_, i) => i + 3));
  assert.deepEqual(missingTextPages(5, 5, has([5])), []);
  assert.deepEqual(missingTextPages(5, 6, has([5, 6])), []);
  assert.deepEqual(missingTextPages(6, 2, has([2, 4, 6])), [3, 5]);
  // 끝 쪽(마지막)에 글자층이 없는 경우도 센다(과제 12 검토 N4: p <= max 를 p < max 로 바꾼 변이)
  assert.deepEqual(missingTextPages(2, 5, has([2])), [3, 4, 5]);
  assert.deepEqual(missingTextPages(5, 2, has([5])), [2, 3, 4]);
});

test("copyGapMessage: 빠진 쪽이 없으면 null", () => {
  assert.equal(copyGapMessage([]), null);
});

test("copyGapMessage: 한 쪽·이어진 범위·끊어진 범위(쪽 번호는 1부터)", () => {
  // 스캔 쪽·보호된 시작 쪽처럼 글자층이 없는 까닭이 달라도 참인 문장(과제 12 검토 2)
  const tail = " 화면에 그려지지 않아 복사에 들어가지 않았습니다.";
  assert.equal(copyGapMessage([3]), "선택한 범위 가운데 4쪽은" + tail);
  assert.equal(copyGapMessage([3, 4, 5]), "선택한 범위 가운데 4쪽~6쪽은" + tail);
  assert.equal(copyGapMessage([3, 4, 9]), "선택한 범위 가운데 4쪽~10쪽 사이 일부는" + tail);
});
