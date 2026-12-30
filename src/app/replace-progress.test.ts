// 4단계 C 과제 9 수정 2 n1: 진행률 tracker 는 유한한 값만 받는다(NaN 이 단조 묶음을 깨지 않게).
import { test } from "node:test";
import assert from "node:assert/strict";
import { progressTracker, type ReplaceProgress } from "./replace-progress.ts";

test("유한하지 않은 띠 비율은 무시하고, 앞 값을 지킨 뒤 1 로 끝난다", () => {
  const seen: ReplaceProgress[] = [];
  const t = progressTracker((p) => seen.push(p));
  t.pages(1, 1);
  t.fonts("font-slots", 0, 1, NaN);
  t.fonts("font-slots", 0, 1, Infinity);
  t.fonts("font-slots", 1, 1, 0.5);
  t.fonts("font-pages", 1, 1, 1);
  assert.deepEqual(seen.map((p) => p.ratio), [0.7, 0.85, 1]);
});
