// 5단계 B3 과제 14: 찾기 창 요청의 워커 경계 꼴 검사(닫힌 실패). 영역 사각형 만들기는 고침 1 에서 remnant-rect.test.ts 로 옮겼다
import { test } from "node:test";
import assert from "node:assert/strict";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { findProgressOk, findResultOk } from "./redact-find-shapes.ts";

const good = () => ({ pages: [{ page: "a:0", rects: [[100, 695, 180, 720]] }, { page: "a:2", rects: [[1, 2, 3, 4], [5, 6, 7, 8]] }], matches: 4, capped: 1, unplaced: 0, unreadPages: 1 });

test("findResultOk: 바른 결과는 받고, 칸 하나라도 어긋나면 거절한다", () => {
  assert.equal(findResultOk(good()), true);
  assert.equal(findResultOk({ pages: [], matches: 0, capped: 0, unplaced: 0, unreadPages: 0 }), true);
  const bad: unknown[] = [
    null, [], { ...good(), extra: 1 }, { ...good(), unreadPages: undefined }, { ...good(), matches: -1 }, { ...good(), capped: 0.5 },
    { ...good(), matches: 0 }, // capped + unplaced > matches
    { ...good(), pages: [{ page: "a:0", rects: [] }] },
    { ...good(), pages: [{ page: 0, rects: [[1, 2, 3, 4]] }] },
    { ...good(), pages: [{ page: "a:0", rects: [[1, 2, 3, 4]] }, { page: "a:0", rects: [[1, 2, 3, 4]] }] },
    { ...good(), pages: [{ page: "a:0", rects: [[3, 2, 1, 4]] }] }, // 정렬되지 않음
    { ...good(), pages: [{ page: "a:0", rects: [[1, 2, Infinity, 4]] }] },
    { ...good(), pages: [{ page: "a:0", rects: [[1, 2, NaN, 4]] }] },
    { ...good(), pages: [{ page: "a:0", rects: [[1, 2, 1.5, 4]] }] }, // 최소 크기 미만
    { ...good(), pages: [{ page: "a:0", rects: [[1, 2, 3, 4]], text: "kim" }] }, // 그 밖의 칸(질의·글이 실리면 안 된다 — GC29)
    { ...good(), pages: [{ page: "a:0", rects: Array.from({ length: REDACT_AREAS_PER_PAGE + 1 }, () => [1, 2, 3, 4]) }] },
  ];
  for (const b of bad) assert.equal(findResultOk(b), false, JSON.stringify(b));
});

test("findProgressOk: open·survey 는 0/0, work·find 는 2 ≤ total·next ≤ total - 1, 모르는 단계·계획 단계 remnant·그 밖의 칸은 거절", () => {
  for (const p of [{ next: 0, total: 0, phase: "open" }, { next: 0, total: 0, phase: "survey" }, { next: 1, total: 7, phase: "work" }, { next: 6, total: 7, phase: "find" }]) {
    assert.equal(findProgressOk(p), true, JSON.stringify(p));
  }
  const bad: unknown[] = [
    { next: 1, total: 3, phase: "open" }, { next: 3, total: 3, phase: "find" }, { next: 0, total: 1, phase: "work" }, { next: 0, total: 0, phase: "find" },
    { next: 1, total: 3, phase: "remnant" }, { next: 1, total: 3 }, { next: 1, total: 3, phase: "find", images: 0 }, { next: -1, total: 3, phase: "find" }, null,
  ];
  for (const b of bad) assert.equal(findProgressOk(b), false, JSON.stringify(b));
});
