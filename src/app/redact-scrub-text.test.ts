// 5단계 B3 과제 13: 지운 것의 내려받기 알림 줄(scrubLines·scrubLimitedLine) — 0 칸은 빼고, 셈과 수만 싣는다(GC29 — 글은 없다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SCRUB_COUNTS, type RemnantDocSource, type ScrubCounts } from "../core/remnant-report.ts";
import type { BuildDetail } from "../engine/protocol.ts";
import { redactDownloadLines } from "./download-text.ts";
import { scrubLimitedLine, scrubLines } from "./redact-scrub-text.ts";
import { baseState } from "./test-support/open-doc.ts";

const counts = (by: Partial<Record<RemnantDocSource, number>>, extra: Partial<Omit<ScrubCounts, "bySource">> = {}): ScrubCounts =>
  ({ ...EMPTY_SCRUB_COUNTS, ...extra, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, ...by } });

test("브리프의 네 줄: 문서 정보·XMP·대체 글 / 주석·양식 칸 / 목적지 이름 / 첨부", () => {
  assert.deepEqual(scrubLines({
    docInfo: counts({ info: 4, xmp: 1 }), altText: counts({ alt: 1, marked: 1 }),
    found: counts({ annot: 2, field: 3, dest: 2 }, { annotsRemoved: 1, fieldsEmptied: 1, destsRenamed: 1 }),
    attachments: counts({}, { attachments: 2 }),
  }), [
    "문서 정보 4개·XMP 1개·대체 글 2개를 지웠습니다.",
    "주석 1개를 뺐고 양식 칸 1개의 값을 지웠습니다(칸은 남고 비어 보입니다).",
    "목적지 이름 1개를 바꿨습니다.",
    "첨부 파일 2개를 뺐습니다.",
  ]);
});

test("0 칸은 뺀다: 아무것도 없으면 빈 배열, 깃발 하나의 한 칸만 있으면 그 칸만", () => {
  assert.deepEqual(scrubLines({}), []);
  assert.deepEqual(scrubLines({ docInfo: EMPTY_SCRUB_COUNTS, attachments: EMPTY_SCRUB_COUNTS }), []);
  assert.deepEqual(scrubLines({ docInfo: counts({ xmp: 1 }) }), ["XMP 1개를 지웠습니다."]);
  assert.deepEqual(scrubLines({ found: counts({ annot: 1 }, { annotsRemoved: 1 }) }), ["주석 1개를 뺐습니다."]);
  assert.deepEqual(scrubLines({ found: counts({ field: 2 }, { fieldsEmptied: 2 }) }), ["양식 칸 2개의 값을 지웠습니다(칸은 남고 비어 보입니다)."]);
});

test("찾은 것의 나머지: 주석·칸 이름 글, 책갈피, 쪽 레이블, 레이어 이름(천 단위 쉼표)", () => {
  assert.deepEqual(scrubLines({ found: counts({ annot: 1, field: 1, outline: 2, label: 1, layer: 1200 }) }), [
    "쪽 레이블 1개를 지웠습니다.",
    "주석·양식 칸의 이름·설명 글 2곳을 지웠습니다.",
    "책갈피 2개를 뺐습니다.",
    "레이어 이름 1,200개를 바꿨습니다.",
  ]);
});

test("한도에 걸려 지우지 못한 것: 0 이면 없음, 있으면 출처 수만", () => {
  assert.equal(scrubLimitedLine(0), null);
  assert.equal(scrubLimitedLine(2), "책갈피·목적지 이름·첨부 가운데 한도에 걸려 다 지우지 못한 것이 있습니다(출처 2개 — 그 글이나 내용이 파일에 남을 수 있습니다).");
});

test("redactDownloadLines 가 지운 것의 줄과 한도 줄을 잇는다(내려받기·추출·나누기가 같이 쓴다) — 칸이 없거나 null 이면 지금 그대로", () => {
  const d: BuildDetail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 };
  const memory = { appliedCounts: {}, appliedPages: {} };
  const s = baseState("a", 1);
  assert.deepEqual(redactDownloadLines(s, { ...d, scrubs: { attachments: counts({}, { attachments: 2 }) }, scrubsLimited: 1 }, memory), [
    "첨부 파일 2개를 뺐습니다.", scrubLimitedLine(1),
  ]);
  assert.deepEqual(redactDownloadLines(s, { ...d, scrubs: null }, memory), []);
  assert.deepEqual(redactDownloadLines(s, d, memory), []);
});
