// verify:paragraphs 판정 함수의 시험(5단계 D 과제 16 — 계획 D26)
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxesOverlap, checkParagraph, rowEnds, outsideOrigins, overlapAgrees, overlapCovers, paragraphExitCode, pitchOk, squashText, textMatches, vacuity, withinWidth } from "./paragraph-checks.mjs";

test("① 글 견주기: 공백·줄 나눔을 빼고 같아야 한다", () => {
  assert.equal(squashText(" 가 나\n다 "), "가나다");
  assert.equal(textMatches(["가나 다라", "마바"], "가나 다라마바"), true);
  assert.equal(textMatches(["가나 다라", "마"], "가나 다라마바"), false);
  assert.equal(textMatches([], "가"), false);
});

test("② 폭: 줄의 양 끝이 문단 폭(± 허용) 안", () => {
  assert.equal(withinWidth([{ x0: 100, x1: 299.9 }, { x0: 100.2, x1: 180 }], 100, 300, 0.5), true);
  assert.equal(withinWidth([{ x0: 100, x1: 301 }], 100, 300, 0.5), false);
  assert.equal(withinWidth([{ x0: 98, x1: 200 }], 100, 300, 0.5), false);
});

test("② 줄 끝: 끝 공백을 빼고 재고, 줄 머리 금지 문자(마침표 등)는 둘까지 매단다(core text-wrap 규칙 4) — 매단 것 뺀 끝을 따로", () => {
  const g = (text, x, ex, isSpace = false) => ({ text, x, ex, isSpace });
  assert.deepEqual(rowEnds([g("A", 36, 40), g("B", 40, 274), g(".", 274, 276.3), g(" ", 276.3, 278, true)]), { x0: 36, x1: 276.3, hung: 274 });
  assert.deepEqual(rowEnds([g("A", 36, 40), g(")", 40, 42), g(".", 42, 44), g(",", 44, 46)]), { x0: 36, x1: 46, hung: 42 }); // 둘까지만 — 셋째(")")부터는 보통대로 잰다
  assert.deepEqual(rowEnds([g("A", 36, 40), g("B", 40, 50)]), { x0: 36, x1: 50, hung: 50 });
  assert.deepEqual(rowEnds([g(" ", 30, 36, true), g(".", 36, 40)]), { x0: 36, x1: 40, hung: 40 }); // 금지 문자뿐이면 매달지 않는다
});

test("③ 문단 밖 원점: 상자 밖 글자의 (글, x, y) 가 그대로면 0, 옮겨졌거나 사라졌으면 그 수", () => {
  const before = [{ text: "가", x: 10, y: 10 }, { text: "나", x: 150, y: 650 }, { text: "다", x: 10, y: 500 }];
  const box = [100, 600, 300, 700];
  assert.equal(outsideOrigins(before, [{ text: "다", x: 10, y: 500 }, { text: "가", x: 10, y: 10 }, { text: "라", x: 160, y: 640 }], box, 0), 0);
  assert.equal(outsideOrigins(before, [{ text: "가", x: 10.5, y: 10 }, { text: "다", x: 10, y: 500 }], box, 0), 1);
  assert.equal(outsideOrigins(before, [{ text: "가", x: 10, y: 10 }], box, 0), 1);
  // PDF.js 가 float32 로 읽은 원점이 상자 변에 꼭 걸린 문단 글자(316.79998… vs 316.8)는 상자 안이다 — 문단 글이 바뀌어도 "옮겨진 밖 글자"가 아니다
  assert.equal(outsideOrigins([{ text: "w", x: 316.79998779296875, y: 74.257 }], [{ text: "b", x: 316.79998779296875, y: 74.257 }], [316.8, 63.5, 560.84, 90.3], 0), 0);
});

test("④ 줄 간격: 이웃 기준선 차가 모두 간격 ± 0.1", () => {
  assert.equal(pitchOk([700, 688, 676.05, 664], 12, 0.1), true);
  assert.equal(pitchOk([700, 688, 675.8], 12, 0.1), false);
  assert.equal(pitchOk([700], 12, 0.1), true);
});

test("⑤ 겹침: 알림과 독립 계산이 같아야 한다", () => {
  assert.equal(boxesOverlap([0, 0, 10, 10], [10, 0, 20, 10]), false);
  assert.equal(overlapAgrees(true, [[0, 0, 10, 10]], [[5, 5, 6, 6]]), true);
  assert.equal(overlapAgrees(false, [[0, 0, 10, 10]], [[5, 5, 6, 6]]), false);
  assert.equal(overlapAgrees(false, [[0, 0, 10, 10]], [[50, 50, 60, 60]]), true);
  assert.equal(overlapCovers(false, true), false); // 잉크 위로 늘었는데 알리지 않았다
  assert.equal(overlapCovers(true, false), true); // 상자만 겹침 — 어긋남이 아니다
  assert.equal(overlapCovers(false, false), true);
});

test("checkParagraph: 해당 없는 기준은 '-', 하나라도 어긋나면 FAIL. vacuity·종료 코드(던진 후보가 있으면 1)", () => {
  const ok = checkParagraph({ textOk: true, widthOk: true, moved: 0, pixelsPoppler: 0, pixelsPdfjs: 0, grown: 0, pitchOk: null, overlapOk: null, inkOk: true });
  assert.deepEqual(ok.criteria, { "①": "PASS", "②": "PASS", "③": "PASS", "④": "-", "⑤": "-", "⑥": "-", "⑦": "PASS" });
  const bad = checkParagraph({ textOk: true, widthOk: true, moved: 0, pixelsPoppler: 3, pixelsPdfjs: 0, grown: 2, pitchOk: true, overlapOk: false, inkOk: false });
  assert.deepEqual(bad.criteria, { "①": "PASS", "②": "PASS", "③": "FAIL", "④": "PASS", "⑤": "FAIL", "⑥": "-", "⑦": "FAIL" });
  assert.deepEqual(vacuity([{ edits: [ok] }]), ["④", "⑤"]);
  assert.deepEqual(vacuity([{ edits: [ok, bad] }]), []);
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: [], refusals: { tried: 10 } }), 0);
  assert.equal(paragraphExitCode({ docs: [{ edits: [bad] }], vacuity: [], refusals: { tried: 10 } }), 1);
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: ["④"], refusals: { tried: 10 } }), 1);
  assert.equal(paragraphExitCode({ docs: [], vacuity: [], refusals: { tried: 0 } }), 1); // 조용한 0 금지(GC17)
  assert.equal(paragraphExitCode({ docs: [{ edits: [ok] }], vacuity: [], refusals: { tried: 10 }, errors: 1 }), 1); // 던진 후보를 삼키지 않는다
});
