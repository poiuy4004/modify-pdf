// 5단계 B2 과제 9 고침 1(I1·M1·M6): 워커 경계의 가리기 꼴 거르기(engine-connection.ts)를 직접 본다 — 진행(progressOk), 까닭별 수(wholeOk), 쪽 보고(pageReportOk).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyCounts, emptyRewrite, emptyWhole } from "../core/redact-report.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { pageReportOk, planResultOk, progressOk, wholeOk } from "./engine-connection.ts";

test("progressOk: 알려진 phase 만, open·survey 는 0/0·풀 그림 0, work 는 2 ≤ total·next ≤ total - 1·풀 그림 수 ≤ total - 2(5단계 B2 과제 10 — T10-3, 최종 고침 M7: 총량에 문서 열기·마무리가 늘 들고 엔진은 마무리 전까지만 센다)", () => {
  for (const ok of [
    { next: 0, total: 0, phase: "open", images: 0 }, { next: 0, total: 0, phase: "survey", images: 0 }, { next: 1, total: 3, phase: "work", images: 0 },
    { next: 2, total: 3, phase: "work", images: 1 }, { next: 1, total: 2, phase: "work", images: 0 },
  ]) {
    assert.equal(progressOk(ok), true, JSON.stringify(ok));
  }
  const bad: unknown[] = [
    { next: 0, total: 0 }, { next: 1, total: 3 }, { next: 0, total: 0, phase: "done" }, { next: 1, total: 3, phase: "Work" }, { next: 1, total: 3, phase: 2 },
    { next: 1, total: 3, phase: "survey" }, { next: 0, total: 1, phase: "open" }, { next: 0, total: 0, phase: "work" }, { next: 4, total: 3, phase: "work" },
    { next: -1, total: 3, phase: "work" }, { next: 0.5, total: 3, phase: "work" }, null, [], "work",
    { next: 1, total: 3, phase: "work" }, { next: 1, total: 3, phase: "work", images: 3 }, { next: 1, total: 3, phase: "work", images: -1 },
    { next: 1, total: 3, phase: "work", images: 0.5 }, { next: 0, total: 0, phase: "open", images: 1 }, { next: 0, total: 0, phase: "survey", images: 2 },
    { next: 3, total: 3, phase: "work", images: 1 }, { next: 1, total: 3, phase: "work", images: 2 }, { next: 1, total: 1, phase: "work", images: 0 }, { next: 0, total: 1, phase: "work", images: 0 },
  ];
  for (const b of bad) assert.equal(progressOk(b), false, JSON.stringify(b));
});

test("wholeOk: 네 까닭 열쇠가 모두 있고 그것뿐이며 값은 0 이상 정수", () => {
  assert.equal(wholeOk(emptyWhole()), true);
  assert.equal(wholeOk({ ...emptyWhole(), "copy-limit": 3 }), true);
  const bad: unknown[] = [{}, { "decode-failed": 1 }, { ...emptyWhole(), extra: 0 }, { ...emptyWhole(), unsupported: -1 }, { ...emptyWhole(), unsupported: 1.5 }, [], null];
  for (const b of bad) assert.equal(wholeOk(b), false, JSON.stringify(b));
});

test("pageReportOk: 쪽 page(문자열)·pageBlocked(까닭 또는 null)·영역 id(1 이상 정수)·blocked(까닭 또는 null)도 거른다", () => {
  const good = {
    page: "s1:0", pageBlocked: null, extrasRemoved: [],
    areas: [{ id: 1, blocked: null, reasons: [], counts: emptyCounts() }, { id: 2, blocked: "form", reasons: ["form"], counts: emptyCounts() }],
    rewrite: emptyRewrite(), whole: emptyWhole(), loaderFailed: false,
  };
  assert.equal(pageReportOk(good), true);
  assert.equal(pageReportOk({ ...good, pageBlocked: "content-unreadable" }), true);
  const area0 = good.areas[0]!;
  const bad: [string, unknown][] = [
    ["page 없음", { ...good, page: undefined }],
    ["page 숫자", { ...good, page: 1 }],
    ["pageBlocked 모름", { ...good, pageBlocked: "nope" }],
    ["pageBlocked 없음", { ...good, pageBlocked: undefined }],
    ["id 0", { ...good, areas: [{ ...area0, id: 0 }] }],
    ["id 정수 아님", { ...good, areas: [{ ...area0, id: 1.5 }] }],
    ["id 문자열", { ...good, areas: [{ ...area0, id: "1" }] }],
    ["blocked 모름", { ...good, areas: [{ ...area0, blocked: "nope" }] }],
    ["blocked 없음", { ...good, areas: [{ ...area0, blocked: undefined }] }],
    ["영역 null", { ...good, areas: [null] }],
    ["whole 열쇠 빠짐", { ...good, whole: { "decode-failed": 1 } }],
  ];
  for (const [what, b] of bad) assert.equal(pageReportOk(b), false, what);
});

test("progressOk(5단계 B3 과제 2 — D14): remnant 는 work 와 같은 규칙 — 2 ≤ total·next ≤ total - 1·풀 그림 ≤ total - 2, 0/0 은 거짓", () => {
  for (const ok of [{ next: 6, total: 12, phase: "remnant", images: 0 }, { next: 11, total: 12, phase: "remnant", images: 3 }]) assert.equal(progressOk(ok), true, JSON.stringify(ok));
  for (const bad of [
    { next: 0, total: 0, phase: "remnant", images: 0 }, { next: 12, total: 12, phase: "remnant", images: 0 }, { next: 1, total: 3, phase: "remnant", images: 2 },
    { next: 0, total: 0, phase: "find", images: 0 }, { next: 1, total: 3, phase: "find", images: 0 }, // 찾기 창의 단계는 계획 진행이 아니다
  ]) assert.equal(progressOk(bad), false, JSON.stringify(bad));
});

test("planResultOk(5단계 B3 과제 2): redact-plan 결과의 남은 곳 보고(remnants) 꼴이 틀리면 거짓 — 연결이 실패로 바꾼다", () => {
  const good = { pages: [], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.equal(planResultOk(good), true);
  const { remnants: _r, ...noRemnants } = good;
  const bad: [string, unknown][] = [
    ["remnants 없음", noRemnants],
    ["remnants null", { ...good, remnants: null }],
    ["셈 음수", { ...good, remnants: { ...EMPTY_REMNANTS, unreadPages: -1 } }],
    ["상자 정규형 아님", { ...good, remnants: { ...EMPTY_REMNANTS, images: [{ page: "p1", rects: [[5, 5, 1, 1]], hits: 1, capped: 0 }] } }],
    ["imageObjectsKept 음수", { ...good, imageObjectsKept: -1 }],
    ["pages 배열 아님", { ...good, pages: {} }],
  ];
  for (const [what, b] of bad) assert.equal(planResultOk(b), false, what);
});
