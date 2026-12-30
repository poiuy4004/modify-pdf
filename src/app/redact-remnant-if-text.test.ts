// 5단계 B3 과제 15 고침 1(검토 I2·M1·M8·M9): 토글 아래 "켜면/적용하면" 줄 — 그 토글의 scrubsIf 셈만, 저장이 하는 일을 빠짐없이.
// 깃발·출처마다 서로 다른 수를 넣어 셈을 맞바꾸거나 빼면 잡히게 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SCRUB_COUNTS, type ScrubCounts } from "../core/remnant-report.ts";
import { ifText } from "./redact-remnant-if-text.ts";

const counts = (by: Partial<ScrubCounts["bySource"]>, rest: Partial<Omit<ScrubCounts, "bySource">> = {}): ScrubCounts =>
  ({ ...EMPTY_SCRUB_COUNTS, ...rest, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, ...by } });

test("문서 정보: 항목 수와 XMP 수를 따로(늘 지우는 네 항목·XMP 는 통째로), 하나만 있으면 그것만", () => {
  assert.equal(ifText("docInfo", counts({ info: 6, xmp: 1 }), false, false), "켜면: 문서 정보 항목 6개(제목·지은이·주제·키워드는 늘 지움)와 XMP 1개를 통째로 지웁니다(PDF/UA 표시가 있으면 함께 빠집니다)");
  assert.equal(ifText("docInfo", counts({ info: 4 }), false, false), "켜면: 문서 정보 항목 4개를 지웁니다(제목·지은이·주제·키워드는 늘 지움)");
  assert.equal(ifText("docInfo", counts({ xmp: 2 }), false, false), "켜면: XMP 2개를 통째로 지웁니다(PDF/UA 표시가 있으면 함께 빠집니다)");
  assert.equal(ifText("docInfo", counts({ annot: 3 }), false, false), null, "다른 출처의 셈은 쓰지 않는다");
});

test("대체 글: 구조 대체 글 + 표시된 내용 대체 글, 켜졌으면 '적용하면'", () => {
  assert.equal(ifText("altText", counts({ alt: 2, marked: 5 }), false, false), "켜면: 대체 글 7곳을 지웁니다");
  assert.equal(ifText("altText", counts({ alt: 2, marked: 5 }), true, false), "적용하면: 대체 글 7곳을 지웁니다");
  assert.equal(ifText("altText", EMPTY_SCRUB_COUNTS, false, false), null);
});

test("첨부: 아이콘 주석도 빠짐, 하한이면 남을 수 있다고", () => {
  assert.equal(ifText("attachments", counts({}, { attachments: 3 }), false, false), "켜면: 첨부 파일 3개를 뺍니다(첨부 아이콘 주석도 빠집니다)");
  assert.equal(ifText("attachments", counts({}, { attachments: 3 }), false, true), "켜면: 첨부 파일 3개를 뺍니다(첨부 아이콘 주석도 빠집니다. 다 찾지 못한 것은 남을 수 있습니다)");
});

test("찾은 것: 주석·칸 걸린 곳 전체 + 큰 동작, 책갈피·쪽 레이블·목적지 이름·레이어 이름 바꿈까지", () => {
  const c = counts({ annot: 4, field: 3, outline: 2, dest: 9, label: 5, layer: 6 }, { annotsRemoved: 1, fieldsEmptied: 2, destsRenamed: 7 });
  assert.equal(ifText("found", c, false, false), [
    "켜면: 주석·양식 칸에서 걸린 곳 7곳을 지웁니다 — 그 가운데 주석 1개는 통째로 빼고, 양식 칸 2개는 값을 비웁니다(칸은 남고 비어 보입니다)",
    "책갈피 2개를 뺍니다(아래 항목은 남습니다)", "쪽 레이블 5개를 지웁니다", "목적지 이름 7개·레이어 이름 6개를 바꿉니다",
  ].join(". "));
});

test("찾은 것: 이름·설명 글만 걸리면 걸린 곳만, 주석만 빼면 '뺍니다'로 끝난다", () => {
  assert.equal(ifText("found", counts({ annot: 1, field: 2 }), false, false), "켜면: 주석·양식 칸에서 걸린 곳 3곳을 지웁니다");
  assert.equal(ifText("found", counts({ annot: 3 }, { annotsRemoved: 2 }), false, false), "켜면: 주석·양식 칸에서 걸린 곳 3곳을 지웁니다 — 그 가운데 주석 2개는 통째로 뺍니다");
  assert.equal(ifText("found", counts({ field: 1 }, { fieldsEmptied: 1 }), false, false), "켜면: 주석·양식 칸에서 걸린 곳 1곳을 지웁니다 — 그 가운데 양식 칸 1개는 값을 비웁니다(칸은 남고 비어 보입니다)");
  assert.equal(ifText("found", counts({ layer: 1 }), false, false), "켜면: 레이어 이름 1개를 바꿉니다");
});
