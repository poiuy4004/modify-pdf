// 과제 15: 나누기 결과 안내 줄·실패 문구(split-text.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BuildDetail, BuildNotice } from "../engine/protocol.ts";
import { EngineError } from "../engine/errors.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, redactTotals } from "../core/redact-report.ts";
import { mergeNotices, SPLIT_PROGRESS_LABEL, SPLIT_TOO_LARGE_TEXT, splitFailureText, splitNoticeLines, splitSaveFailureText } from "./split-text.ts";

const D: BuildDetail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 };
const piece = (notices: BuildNotice[], detail: Partial<BuildDetail> = {}) => ({ notices, detail: { ...D, ...detail } });
const noName = () => "";

test("진행 이름표(과제 15 검토 B-5): 「파일 12개를 만드는 중 (5/12)」 — 시작할 때 (0/N)", () => {
  assert.equal(SPLIT_PROGRESS_LABEL(5, 12), "파일 12개를 만드는 중 (5/12)");
  assert.equal(SPLIT_PROGRESS_LABEL(0, 1200), "파일 1,200개를 만드는 중 (0/1,200)");
});

test("4GB 초과 문구(과제 15 검토 B-6): 다시 시도가 아니라 조각 수를 줄이라는 안내", () => {
  assert.equal(
    SPLIT_TOO_LARGE_TEXT,
    "결과가 4GB 를 넘어 ZIP 하나로 묶을 수 없습니다. 이 편집기는 4GB 를 넘는 ZIP 을 만들지 않습니다. 조각 수를 줄이면(한 파일에 더 많은 쪽을 묶으면) 크기가 줄 수 있습니다.",
  );
});

test("책갈피·링크(과제 15 검토 B-4): 파일마다 센 수의 합을 말하지 않고, 파일마다 그 파일의 쪽을 가리키는 것만 남는다고 알린다", () => {
  const lines = splitNoticeLines(
    [piece(["bookmarks-removed", "links-removed"], { removedBookmarks: 300, removedLinks: 4 }), piece(["bookmarks-removed"], { removedBookmarks: 342 })],
    noName,
  );
  assert.deepEqual(lines, [
    "파일 2개에서 대상 쪽이 그 파일에 없는 책갈피를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 책갈피만 남습니다.",
    "파일 1개에서 대상 쪽이 그 파일에 없거나 찾을 수 없는 링크를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 링크만 남습니다.",
  ]);
  for (const line of lines) assert.ok(!/더하면|\d{3}/u.test(line), line);
});

test("접근성 태그: 모두 뺀 파일·일부만 뺀 파일을 나눠 말한다", () => {
  assert.deepEqual(splitNoticeLines([piece(["tags-removed"]), piece(["tags-removed"])], noName), [
    "파일 2개에서 그 파일에 없는 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 파일에 든 쪽의 태그는 그대로입니다.",
  ]);
  assert.deepEqual(splitNoticeLines([piece(["tags-removed"], { tagsRemovedWhole: true })], noName), [
    "파일 1개에서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.",
  ]);
  assert.deepEqual(splitNoticeLines([piece(["tags-removed"], { tagsRemovedWhole: true }), piece(["tags-removed"]), piece([])], noName), [
    "파일 1개에서는 접근성 태그(문서 구조 정보)를 모두 뺐고, 파일 1개에서는 그 파일에 없는 쪽의 태그만 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.",
  ]);
});

test("링크·동작: 파일 수만 말한다(합은 말하지 않는다). 그 밖은 「결과에 없는 쪽」 문구", () => {
  const lines = splitNoticeLines(
    [piece(["links-removed", "actions-removed", "xfa-removed"], { removedLinks: 4, removedActions: 3 }), piece(["links-removed"], { removedLinks: 1 })],
    noName,
  );
  assert.deepEqual(lines, [
    "파일 2개에서 대상 쪽이 그 파일에 없거나 찾을 수 없는 링크를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 링크만 남습니다.",
    "파일 1개에서 그 파일에 맞지 않는 동작을 뺐습니다. 그 파일에 없는 쪽·칸을 가리키던 동작, 끼워 넣은 문서의 스크립트·양식 동작 등이고, 링크·버튼 자체는 남습니다.",
    "결과에 없는 쪽의 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.",
  ]);
  for (const line of lines) assert.ok(!line.includes("지운 쪽"), line);
});

test("실패 문구: 몇 번째 파일인지와 이유. 저장 실패", () => {
  assert.equal(
    splitFailureText(3, new EngineError("source-unreadable", "x", { sourceId: "a" }), { a: { name: "보고서.pdf" } }),
    "나누기에 실패했습니다. 3번째 파일을 만들지 못했습니다. (원본 파일 보고서.pdf를 다시 읽지 못했습니다. 파일이 옮겨지거나 바뀌지 않았는지 확인한 뒤 다시 시도해 주세요)",
  );
  assert.equal(splitSaveFailureText(), "나누기에 실패했습니다. (브라우저가 파일을 저장하지 못했습니다)");
});

// ── 5단계 B1 과제 9(과제 6b 넘김): 파일마다의 가리기 셈을 모은다 ──

/** 모두 0 인 가리기 합계(5단계 B2 과제 9 — 쪽 rewrite·whole·loaderFailed 칸 포함) */
const TOTALS0 = redactTotals({ pages: [], imageObjectsKept: 0, formObjectsKept: 0 });

test("mergeNotices: 가리기 셈은 갈래별로 더하고, 쪽별 셈은 잇고, 바탕 쪽 지움은 하나라도 참이면 참. 가리기가 없는 조각만이면 칸이 없다", () => {
  const zero = emptyCounts();
  const report = (page: string, glyphs: number) => ({ page, pageBlocked: null, extrasRemoved: [], areas: [redactAreaReport(1, null, { ...zero, glyphs })], ...emptyPageFacts() });
  const merged = mergeNotices([
    piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 2, annots: 1, imageObjectsKept: 1, formObjectsKept: 0 }, redactionReports: [report("a:0", 2)], basePagesRemoved: true }),
    piece([]),
    piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 3, imageObjectsKept: 0, formObjectsKept: 0 }, redactionReports: [report("a:3", 3)], basePagesRemoved: false }),
  ]);
  assert.deepEqual(merged.detail.redactions, { ...TOTALS0, glyphs: 5, annots: 1, imageObjectsKept: 1, formObjectsKept: 0 });
  assert.deepEqual(merged.detail.redactionReports?.map((r) => r.page), ["a:0", "a:3"]);
  assert.equal(merged.detail.basePagesRemoved, true);
  assert.equal(splitNoticeLines([piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 2, imageObjectsKept: 0, formObjectsKept: 0 } })], noName)[0], "가린 영역의 내용을 파일에서 지웠습니다(글자 2자).");
  const plain = mergeNotices([piece([]), piece(["restrictions-removed"])]);
  assert.equal(plain.detail.redactions, undefined);
  assert.equal(plain.detail.redactionReports, undefined);
  assert.equal(plain.detail.basePagesRemoved, undefined);
});

test("나누기 가리기 줄: 지운 셈은 더하고, 남는 그림은 합하지 않고 그런 파일 수로(B-4)", () => {
  const zero = emptyCounts();
  const lines = splitNoticeLines([
    piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 2, imageObjectsKept: 3, formObjectsKept: 0 } }),
    piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 1, imageObjectsKept: 0, formObjectsKept: 0 } }),
    piece(["redactions"], { redactions: { ...TOTALS0, images: 1, imageObjectsKept: 3, formObjectsKept: 0 } }),
  ], noName);
  assert.deepEqual(lines, ["가린 영역의 내용을 파일에서 지웠습니다(글자 3자, 그림 그리기 1개). 파일 2개에 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 남는 그림이 있습니다."]);
});

test("나누기 가리기 줄(T10-1 — 5단계 B2 과제 10): 남는 폼도 합하지 않고 그런 파일 수로, 다시 쓰기 사실은 합계로", () => {
  const rewrite = { ...TOTALS0.rewrite, images: 2, lossy: 2 };
  const lines = splitNoticeLines([
    piece(["redactions"], { redactions: { ...TOTALS0, imagesPartial: 1, imageObjectsKept: 0, formObjectsKept: 5, rewrite: { ...rewrite, images: 1, lossy: 1 } } }),
    piece(["redactions"], { redactions: { ...TOTALS0, imagesPartial: 1, imageObjectsKept: 0, formObjectsKept: 0, rewrite: { ...rewrite, images: 1, lossy: 1 } } }),
    piece(["redactions"], { redactions: { ...TOTALS0, glyphs: 1, imageObjectsKept: 0, formObjectsKept: 7 } }),
  ], noName);
  assert.deepEqual(lines, [
    "가린 영역의 내용을 파일에서 지웠습니다(글자 1자, 그림 일부 지움 2개). 손실 압축 그림 2개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다." +
      " 파일 2개에 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 남는 묶음 그림이 있습니다.",
  ]);
  assert.ok(!lines[0]!.includes("12"), "파일마다 수의 합(5 + 7)을 말하지 않는다");
});
