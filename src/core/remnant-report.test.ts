// 5단계 B3 과제 2: 남은 곳 보고 꼴의 거르기(isRemnantReport — 워커 경계 GC18)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_REMNANTS, EMPTY_SCRUB_COUNTS, NO_SCRUBS_IF, isRemnantReport } from "./remnant-report.ts";

test("isRemnantReport: 빈 보고는 참, 열쇠·수·상자가 틀리면 거짓", () => {
  assert.equal(isRemnantReport(EMPTY_REMNANTS), true);
  assert.equal(EMPTY_REMNANTS.attachLimited, false);
  const { annot: _a, ...noAnnot } = EMPTY_REMNANTS.sources;
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, sources: noAnnot }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, unmapped: -1 }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, text: [{ page: "p1", rects: [[5, 5, 1, 1]], hits: 1, capped: 0, unplaced: 0 }] }), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, termList: [1] }), false);
  const { found: _f, ...noFound } = EMPTY_REMNANTS.scrubsIf;
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, scrubsIf: noFound }), false); // 깃발 넷이 다 있어야 한다
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, scrubPages: { found: [3], attachments: [] } }), false);
  // 바깥 목적지(GoToR·GoToE /D — 조정자 판정 5, 과제 13): 출처 셈과 같은 꼴이어야 한다
  assert.deepEqual(EMPTY_REMNANTS.externalDests, { hits: 0, limited: false, unreadable: 0 });
  const { externalDests: _x, ...noExternal } = EMPTY_REMNANTS;
  assert.equal(isRemnantReport(noExternal), false);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, externalDests: { hits: 2, limited: true, unreadable: 0 } }), true);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, externalDests: { hits: -1, limited: false, unreadable: 0 } }), false);
});

test("isRemnantReport: 채운 보고는 참, 셈·쪽 목록·지울 셈의 꼴이 틀리면 거짓", () => {
  const full = {
    ...EMPTY_REMNANTS,
    terms: 3, text: [{ page: "p1", rects: [[1, 1, 5, 5], [6, 1, 9, 5]], hits: 2, capped: 0, unplaced: 0 }], images: [{ page: "p2", rects: [], hits: 1, capped: 1, unplaced: 0 }],
    sources: { ...EMPTY_REMNANTS.sources, xmp: { hits: 1, limited: true, unreadable: 1 } },
    notes: { hits: 1, pages: ["p1"] },
    scrubsIf: { ...NO_SCRUBS_IF, found: { ...EMPTY_SCRUB_COUNTS, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, annot: 2 }, annotsRemoved: 1 } },
    scrubPages: { found: ["p1"], attachments: ["p2"] }, termList: ["홍길동"],
  };
  assert.equal(isRemnantReport(full), true);
  assert.equal(isRemnantReport({ ...full, attachments: 2, scripts: 1, attachLimited: true }), true); // 첨부·JS 셈이 하한("n개 이상" — 과제 9)
  const bad: [string, unknown][] = [
    ["null", null],
    ["배열", []],
    ["셈 소수", { ...full, terms: 1.5 }],
    ["셈 빠짐", { ...full, scripts: undefined }],
    ["쪽 숫자", { ...full, images: [{ page: 2, rects: [], hits: 1, capped: 0, unplaced: 0 }] }],
    ["출처 limited 숫자", { ...full, sources: { ...full.sources, xmp: { hits: 1, limited: 1, unreadable: 0 } } }],
    ["출처 열쇠 더함", { ...full, sources: { ...full.sources, info: { hits: 0, limited: false, unreadable: 0, extra: 0 } } }],
    ["메모 쪽 겹침", { ...full, notes: { hits: 1, pages: ["p1", "p1"] } }],
    ["지울 셈 bySource 빠짐", { ...full, scrubsIf: { ...NO_SCRUBS_IF, docInfo: { ...EMPTY_SCRUB_COUNTS, bySource: {} } } }],
    ["지울 셈 음수", { ...full, scrubsIf: { ...NO_SCRUBS_IF, attachments: { ...EMPTY_SCRUB_COUNTS, attachments: -1 } } }],
    ["scrubPages 빠짐", { ...full, scrubPages: { found: [] } }],
    ["말 목록 배열 아님", { ...full, termList: "홍길동" }],
    ["첨부 하한 표지 빠짐", { ...full, attachLimited: undefined }],
    ["첨부 하한 표지 숫자", { ...full, attachLimited: 1 }],
    // 미뤄 둔 T2 M1·M2·M3(최종 고침): 여분 열쇠, 말 길이, 걸린 곳과 사각형의 어긋남
    ["맨 위 여분 열쇠", { ...full, leaked: "kim" }],
    ["쪽 걸린 곳 여분 열쇠", { ...full, text: [{ ...full.text[0], term: "kim" }] }],
    ["메모 여분 열쇠", { ...full, notes: { ...full.notes, text: "x" } }],
    ["지울 셈 여분 열쇠", { ...full, scrubsIf: { ...NO_SCRUBS_IF, found: { ...EMPTY_SCRUB_COUNTS, extra: 1 } } }],
    ["지울 셈 출처 여분", { ...full, scrubsIf: { ...NO_SCRUBS_IF, found: { ...EMPTY_SCRUB_COUNTS, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, x: 0 } } } }],
    ["scrubPages 여분", { ...full, scrubPages: { ...full.scrubPages, more: [] } }],
    ["출처 여분", { ...full, sources: { ...full.sources, x: { hits: 0, limited: false, unreadable: 0 } } }],
    ["말 201 단위", { ...full, termList: ["a".repeat(201)] }],
    ["실은 곳이 있는데 사각형 없음", { ...full, text: [{ page: "p1", rects: [], hits: 2, capped: 1, unplaced: 0 }] }],
    ["걸린 곳 0", { ...full, text: [{ page: "p1", rects: [], hits: 0, capped: 0, unplaced: 0 }] }],
  ];
  assert.equal(isRemnantReport({ ...full, termList: ["a".repeat(200)] }), true);
  for (const [what, b] of bad) assert.equal(isRemnantReport(b), false, what);
});
