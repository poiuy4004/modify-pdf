// 5단계 B3 과제 13(개정 3 m11): 나누기 ZIP 의 내려받기 글 — mergeNotices 가 조각마다의 detail.scrubs 를 깃발마다·칸마다 더하고 scrubsLimited 를 더한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SCRUB_COUNTS, type RemnantDocSource, type ScrubCounts } from "../core/remnant-report.ts";
import type { BuildDetail } from "../engine/protocol.ts";
import { mergeNotices } from "./split-text.ts";

const D: BuildDetail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 };
const piece = (detail: Partial<BuildDetail> = {}) => ({ notices: [], detail: { ...D, ...detail } });
const counts = (by: Partial<Record<RemnantDocSource, number>>, extra: Partial<Omit<ScrubCounts, "bySource">> = {}): ScrubCounts =>
  ({ ...EMPTY_SCRUB_COUNTS, ...extra, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, ...by } });

test("깃발마다·칸마다 더한다 — 어느 조각에도 없는 깃발은 없다", () => {
  const docInfo = counts({ info: 4, xmp: 1 });
  const merged = mergeNotices([
    piece({ scrubs: { found: counts({ annot: 1 }, { annotsRemoved: 1 }) }, scrubsLimited: 1 }),
    piece({ scrubs: { found: counts({ annot: 2, field: 1 }, { annotsRemoved: 2, fieldsEmptied: 1 }), docInfo } }),
    piece(),
  ]);
  assert.deepEqual(merged.detail.scrubs, { found: counts({ annot: 3, field: 1 }, { annotsRemoved: 3, fieldsEmptied: 1 }), docInfo });
  assert.equal(merged.detail.scrubsLimited, 1);
});

test("모든 조각이 null 이면 null, 칸이 없는 조각만이면 칸이 없다(지우기 없는 나누기는 지금 detail 그대로)", () => {
  assert.equal(mergeNotices([piece({ scrubs: null }), piece({ scrubs: null })]).detail.scrubs, null);
  const plain = mergeNotices([piece(), piece()]).detail;
  assert.deepEqual(["scrubs" in plain, "scrubsLimited" in plain], [false, false]);
});
