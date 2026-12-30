// 5단계 B1 과제 9: 가리기 문구 한 곳(redact-text.ts)과 앱 기억 셈(redact-state.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, emptyRewrite, emptyWhole, REDACT_BLOCK_REASONS, redactAreaReport, redactTotals, type RedactPlanResult, type RedactTotals } from "../core/redact-report.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { appliableIds, areaReasons, blockedCount, changedPages, duplicatePageCount, pendingCandidates, sameCounts, samePageFacts } from "./redact-state.ts";
import { applyRestLabel, blockedAreaLine, missingAreasText, REDACT_APPLY_TEXT, redactStepProgress, reviewStatusText } from "./redact-text.ts";
import { blockReasonText, countsChangedText, countsLines, duplicateText, imagesKeptText, OUT_OF_PROMISE, pendingWarningText, REDACT_TEXT, REDACT_VIEW_TEXT, redactFindSkippedText, redactPreviewFailedStatus } from "./redact-text.ts";
import { formsKeptText, loaderChangedText, loaderFailedText, redactBlockedText, redactFactLines, redactSavedText, rewriteLines } from "./redact-text.ts";
import { baseState } from "./test-support/open-doc.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";

test("blockReasonText: 모든 까닭(D26·D29)에 서로 다른 문구, 마침표 없이", () => {
  const texts = REDACT_BLOCK_REASONS.map(blockReasonText);
  assert.equal(new Set(texts).size, REDACT_BLOCK_REASONS.length);
  for (const t of texts) assert.ok(t.length > 0 && !t.endsWith("."), t);
});

test("까닭 목록(D22 — 5단계 B2 과제 10): B2 가 더는 내지 않는 셋은 목록에 없고, form·form-limit 문구는 좁아진 뜻대로", () => {
  for (const old of ["image-partial", "inline-image", "glyph-in-form"]) assert.equal((REDACT_BLOCK_REASONS as readonly string[]).includes(old), false, old);
  assert.equal(blockReasonText("form"), "영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다");
  assert.equal(blockReasonText("form-limit"), "이 쪽에서 고쳐야 할 묶음 그림(폼)이 너무 많습니다");
});

test("countsLines: 0 인 갈래는 빼고(자릿점), 걸쳐 남는 도형은 끝에", () => {
  assert.deepEqual(countsLines(emptyCounts()), []);
  assert.deepEqual(countsLines({ ...emptyCounts(), glyphs: 1200, newImages: 1, altTexts: 2, shapesCrossing: 3, imagesKept: 9 }), [
    "글자 1,200자", "넣은 그림 1개", "읽기용 대체 글 2개", "영역에 걸쳐 남는 도형 3개",
  ]);
});

test("countsLines(5단계 B2 과제 10): 그림 일부 지움·통째로 지움 줄(0 이면 없음), 걸쳐 남는 도형은 여전히 끝", () => {
  assert.deepEqual(countsLines({ ...emptyCounts(), glyphs: 1, imagesPartial: 1200, imagesWhole: 2, shapesCrossing: 1 }), [
    "글자 1자",
    "그림 일부 지움 1,200개 — 그림을 풀어 영역 안 화소를 지우고 다시 씁니다",
    "그림 통째로 지움 2개 — 다시 쓸 수 없어 그 그리기를 통째로 지웁니다",
    "영역에 걸쳐 남는 도형 1개",
  ]);
  assert.deepEqual(countsLines({ ...emptyCounts(), imagesWhole: 1 }), ["그림 통째로 지움 1개 — 다시 쓸 수 없어 그 그리기를 통째로 지웁니다"]);
});

test("rewriteLines(5단계 B2 과제 10): 0 인 줄은 없고, 까닭은 0 이 아닌 것만, 바이트는 다시 쓴 데이터가 커질 때만 formatBytes 로(T10-2 — 파일 크기로 말하지 않는다)", () => {
  assert.deepEqual(rewriteLines(emptyRewrite(), emptyWhole(), 0), []);
  const rewrite = { ...emptyRewrite(), images: 5, lossy: 2, depthChanged: 1, bytesBefore: 1000, bytesAfter: 1000 + 3 * 1024, formCopies: 2 };
  assert.deepEqual(rewriteLines(rewrite, { "decode-failed": 1, unsupported: 0, "too-large": 3, "copy-limit": 1 }, 4), [
    "파일 전체에서 통째로 지운 그리기의 까닭: 풀지 못함 1개 · 너무 큼 3개 · 사본 한도 1개",
    "손실 압축 그림 2개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다",
    "그림 1개의 색 깊이가 8비트로 바뀝니다",
    "다시 쓴 그림 데이터가 원래보다 약 3KB 큽니다",
    "묶음 그림 4개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다",
  ]);
  assert.deepEqual(rewriteLines({ ...emptyRewrite(), images: 1, bytesBefore: 900, bytesAfter: 100 }, { ...emptyWhole(), unsupported: 1200 }, 0), [
    "파일 전체에서 통째로 지운 그리기의 까닭: 지원하지 않는 형식 1,200개",
  ], "줄어들면 바이트 줄이 없다");
  assert.ok(rewriteLines({ ...emptyRewrite(), bytesBefore: 1, bytesAfter: 2 }, emptyWhole(), 0).every((l) => !l.includes("파일이")));
});

test("남는 객체·풀개 실패·풀개 결과가 달라진 쪽 문구(5단계 B2 과제 10 — C1·M8, 조정 판정 3·4)", () => {
  assert.equal(imagesKeptText(0), null);
  assert.equal(imagesKeptText(3), "그림 3개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다");
  assert.equal(formsKeptText(0), null);
  assert.equal(formsKeptText(2), "묶음 그림 2개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다");
  assert.equal(loaderFailedText(false), null);
  assert.equal(loaderFailedText(true), "그림을 여는 기능을 불러오지 못해 일부 그림을 통째로 지웁니다. 다시 시도하면 달라질 수 있습니다");
  assert.equal(loaderChangedText([]), null);
  // 고침 1(M1·M2): 단정하지 않고("…수 있습니다") 편집 안내도 남기며, 내부 말 "풀개"를 쓰지 않는다
  assert.equal(loaderChangedText([3, 1200]), "그림을 여는 기능을 불러오는 결과가 달라져 지운 것이 달라졌을 수 있습니다(쪽 3, 1,200). 적용 뒤 편집했다면 그것도 까닭일 수 있습니다.");
  for (const t of [loaderChangedText([1])!, loaderFailedText(true)!, ...rewriteLines(emptyRewrite(), { ...emptyWhole(), "decode-failed": 1 }, 1)]) assert.ok(!t.includes("풀개"), t);
});

/** 계획 결과 하나(쪽 둘) — 확인 창·저장 알림이 같은 합계(redactTotals)로 같은 줄을 낸다(T10-5) */
function factResult(): RedactPlanResult {
  const rewrite = { ...emptyRewrite(), images: 1, lossy: 1, bytesBefore: 10, bytesAfter: 2058 };
  return {
    pages: [
      { page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), rewrite, areas: [redactAreaReport(1, null, { ...emptyCounts(), glyphs: 2, imagesPartial: 1 })] },
      { page: "a:1", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), whole: { ...emptyWhole(), "decode-failed": 1 }, loaderFailed: true, areas: [redactAreaReport(1, null, { ...emptyCounts(), imagesWhole: 1 })] },
    ],
    imageObjectsKept: 1,
    formObjectsKept: 2, remnants: EMPTY_REMNANTS,
  };
}

test("redactFactLines·redactSavedText(T10-5): 확인 창의 사실 줄과 저장 알림이 같은 합계에서 같은 문구를 낸다", () => {
  const totals = redactTotals(factResult());
  const facts = redactFactLines(totals);
  assert.deepEqual(facts, [
    "파일 전체에서 통째로 지운 그리기의 까닭: 풀지 못함 1개",
    "손실 압축 그림 1개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다",
    "다시 쓴 그림 데이터가 원래보다 약 2KB 큽니다",
    "묶음 그림 2개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다",
    "그림 1개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다",
    "그림을 여는 기능을 불러오지 못해 일부 그림을 통째로 지웁니다. 다시 시도하면 달라질 수 있습니다",
  ]);
  const saved = redactSavedText(totals);
  assert.ok(saved.startsWith("가린 영역의 내용을 파일에서 지웠습니다(글자 2자, 그림 일부 지움 1개, 그림 통째로 지움 1개)."), saved);
  for (const line of facts) assert.ok(saved.includes(` ${line}.`), line);
});

test("어떤 문구에도 영역의 글·이름·객체 번호가 없다 — 입력은 수·참거짓·까닭 열쇠뿐이고(타입), 출력은 수만 바뀐다(정규식)", () => {
  type Leaves<T> = T extends object ? { [K in keyof T]: Leaves<T[K]> }[keyof T] : T;
  const onlyNumbers: [Leaves<RedactTotals>] extends [number | boolean] ? true : false = true;
  assert.equal(onlyNumbers, true);
  const shape = (s: string): string => s.replace(/\d[\d,]*(\.\d+)?/g, "#");
  const totalsOf = (n: number): RedactTotals => ({
    ...emptyCounts(), glyphs: n, images: n, newImages: n, shapes: n, shapesCrossing: n, shadings: n, annots: n, altTexts: n, imagesPartial: n, imagesWhole: n,
    imageObjectsKept: n, formObjectsKept: n, loaderFailed: true,
    rewrite: { images: n, lossy: n, depthChanged: n, bytesBefore: 1, bytesAfter: 2049 + n, formCopies: n },
    whole: { "decode-failed": n, unsupported: n, "too-large": n, "copy-limit": n },
  });
  const pairs: [string, string][] = [
    [redactSavedText(totalsOf(7)), redactSavedText(totalsOf(1234))],
    [countsLines(totalsOf(7)).join("|"), countsLines(totalsOf(1234)).join("|")],
    [redactFactLines(totalsOf(7)).join("|"), redactFactLines(totalsOf(1234)).join("|")],
    [blockedAreaLine(7, 7, ["form", "pattern"]), blockedAreaLine(1234, 1234, ["form", "pattern"])],
    [loaderChangedText([7])!, loaderChangedText([1234])!],
  ];
  for (const [a, b] of pairs) {
    assert.equal(shape(a), shape(b));
    assert.match(a, /^[가-힣0-9,.·:;()\- —#KBMB%/|]+$/u, a);
  }
});

test("고정 문구·수 문구(스펙 5.2·6.4, D3·D15, I10, M16)", () => {
  assert.equal(REDACT_TEXT.confirmNote, "적용한 뒤 내려받은 파일에서만 지워집니다. 이미 내려받은 파일에는 그대로 있습니다");
  assert.equal(OUT_OF_PROMISE.length, 4);
  assert.equal(duplicateText(0), null);
  assert.equal(duplicateText(2), "같은 쪽을 복제한 쪽 2개에는 적용되지 않습니다");
  assert.equal(pendingWarningText(0), null);
  assert.equal(pendingWarningText(1), "적용하지 않은 가리기 영역 1개 — 내려받은 파일에서 지워지지 않았습니다.");
  assert.equal(countsChangedText([]), null);
  assert.equal(countsChangedText([2, 5]), "적용 뒤 편집으로 지운 것이 달라졌습니다(쪽 2, 5).");
});

const area = (id: number, glyphs: number, blocked: "form" | null = null) => redactAreaReport(id, blocked, { ...emptyCounts(), glyphs });

test("pendingCandidates·appliableIds·blockedCount: 쪽 차례대로 적용 전 영역, 쪽 전체 막힘은 그 쪽을 빼고 막힘으로 센다", () => {
  let s: DocState = baseState("a", 3);
  for (const page of ["a:2", "a:0", "a:0"]) s = addRedaction(s, page, [0, 0, 10, 10])!.state;
  s = markApplied(s, { "a:0": [1] });
  assert.deepEqual(Object.entries(pendingCandidates(s)), [["a:0", [2]], ["a:2", [1]]]);
  const result: RedactPlanResult = {
    pages: [
      { page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 1), area(2, 0, "form")] },
      { page: "a:2", pageBlocked: "glyph-width", extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 0)] },
    ],
    imageObjectsKept: 0,
    formObjectsKept: 0, remnants: EMPTY_REMNANTS,
  };
  assert.deepEqual(appliableIds(result), { "a:0": [1] });
  assert.equal(blockedCount(result), 2);
});

test("appliableIds(후보): 후보가 아닌 영역(전에 적용한 것·모르는 id)은 거른다 — 확인 창의 셈과 같은 규칙(과제 12 수정 1차)", () => {
  const result: RedactPlanResult = {
    pages: [
      { page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 1), area(2, 3), area(7, 1)] },
      { page: "a:1", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 1)] },
    ],
    imageObjectsKept: 0,
    formObjectsKept: 0, remnants: EMPTY_REMNANTS,
  };
  assert.deepEqual(appliableIds(result, { "a:0": [2] }), { "a:0": [2] });
  assert.deepEqual(appliableIds(result, {}), {});
});

test("확인 창 문구(과제 12): 리터럴", () => {
  assert.equal(applyRestLabel(1234), "나머지 1,234개 적용");
  assert.equal(redactStepProgress(2, 1500), "가리기 계산 2/1,500"); // 고침 1(I1): 무엇을 센 수인지 화면 글에 보인다
  assert.equal(blockedAreaLine(3, 2, ["pattern"]), "3쪽 가리기 영역 2: 영역에 무늬(타일링 패턴)로 칠한 내용이 걸쳐 있습니다");
  assert.equal(blockedAreaLine(null, 1, ["form"]), "가리기 영역 1: 영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다");
  // D21: 까닭이 여럿이면 모두 "; " 로
  assert.equal(blockedAreaLine(2, 1, ["glyph-zero-size", "form"]), "2쪽 가리기 영역 1: 영역에 크기가 0 인 글자가 걸쳐 있습니다; 영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다");
  assert.equal(REDACT_APPLY_TEXT.phaseOpen, "문서를 여는 중");
  assert.equal(REDACT_APPLY_TEXT.phaseSurvey, "가리기 준비 중");
  assert.equal(REDACT_APPLY_TEXT.progressLabel, "가리기 계산");
  assert.equal(REDACT_TEXT.slowImages, "그림을 풀고 다시 쓰느라 시간이 걸립니다");
  assert.equal(missingAreasText(0), null);
  assert.equal(missingAreasText(2), "계산 결과에 없는 영역 2개는 적용하지 않습니다");
  assert.equal(reviewStatusText(1, 0, 0), "가리기 계산을 마쳤습니다. 적용할 수 있는 영역 1개");
  assert.equal(reviewStatusText(0, 2, 1), "가리기 계산을 마쳤습니다. 적용할 수 있는 영역 0개, 막힌 영역 2개, 결과에 없는 영역 1개");
  assert.equal(REDACT_APPLY_TEXT.apply, "적용");
  assert.equal(REDACT_APPLY_TEXT.noneAppliable, "적용할 수 있는 영역이 없습니다");
  assert.equal(REDACT_APPLY_TEXT.nothing, "영역 안에 지울 내용이 없습니다. 검은 상자만 그립니다");
});

test("duplicatePageCount: 후보 쪽과 같은 원본 쪽을 가리키는 다른 쪽 수(M16)", () => {
  const s0 = baseState("a", 2);
  const copy = { ...s0.pages["a:0"]!, id: "a:0#2" };
  const s: DocState = { ...s0, pages: { ...s0.pages, "a:0#2": copy }, order: [...s0.order, "a:0#2"] };
  assert.equal(duplicatePageCount(s, ["a:0"]), 1);
  assert.equal(duplicatePageCount(s, ["a:0", "a:0#2"]), 0);
  assert.equal(duplicatePageCount(s, ["a:1"]), 0);
});

test("areaReasons(D21): 쪽 전체 까닭이 있으면 그것 하나, 아니면 영역의 까닭 전부(목록이 비고 blocked 만 있으면 그것)", () => {
  const p = (pageBlocked: "glyph-width" | null) => ({ page: "a:0", pageBlocked, extrasRemoved: [], ...emptyPageFacts(), areas: [] });
  const a = { ...redactAreaReport(1, "glyph-zero-size", emptyCounts()), reasons: ["glyph-zero-size", "form"] as const };
  assert.deepEqual(areaReasons(p(null), a), ["glyph-zero-size", "form"]);
  assert.deepEqual(areaReasons(p("glyph-width"), a), ["glyph-width"]);
  assert.deepEqual(areaReasons(p(null), { ...a, reasons: [] }), ["glyph-zero-size"]);
  assert.deepEqual(areaReasons(p(null), redactAreaReport(2, null, emptyCounts())), []);
});

test("redactBlockedText: 고칠 길은 하나(그림 갈래가 없어졌다 — D22)", () => {
  const text = redactBlockedText({ pages: [{ page: "a:1", areas: [{ id: 1, reason: "form" }, { id: 2, reason: "pattern" }] }] }, ["a:0", "a:1"]);
  assert.equal(text, "가린 영역 2개를 다시 지울 수 없게 되었습니다 — 2쪽: 영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다; 2쪽: 영역에 무늬(타일링 패턴)로 칠한 내용이 걸쳐 있습니다. 그 영역을 실행 취소하거나 막는 편집을 되돌리세요");
});

test("changedPages: 기억한 셈과 다른 쪽만(지금 차례의 번호), 기억 없는 영역·막힌 영역은 견주지 않는다(I10)", () => {
  const reports = [
    { page: "a:1", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 5), area(2, 1)] },
    { page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 2)] },
    { page: "a:2", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [area(1, 9, "form")] },
  ] as const;
  const memory = { "a:1": { 1: { ...emptyCounts(), glyphs: 3 } }, "a:0": { 1: { ...emptyCounts(), glyphs: 2 } }, "a:2": { 1: emptyCounts() } };
  assert.deepEqual(changedPages(reports, memory, ["a:0", "a:2", "a:1"], {}), { edited: [3], loader: [] });
  assert.deepEqual(changedPages(reports, {}, ["a:0", "a:1"], {}), { edited: [], loader: [] });
});

test("changedPages(과제 9 — 과제 2 M4): 영역 셈이 같아도 쪽의 rewrite·whole 이 기억과 다르면 달라진 쪽 — 그때와 적용 영역이 같을 때만 견준다", () => {
  const rewrite = { ...emptyRewrite(), images: 1, bytesBefore: 10, bytesAfter: 8 };
  const whole = { ...emptyWhole(), "decode-failed": 1 };
  const page = (over: object) => ({ page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), rewrite, whole, areas: [area(1, 2)], ...over });
  const counts = { "a:0": { 1: { ...emptyCounts(), glyphs: 2 } } };
  const pages = { "a:0": { ids: [1], rewrite, whole, loaderFailed: false } };
  const none = { edited: [], loader: [] };
  const order = ["a:0"];
  assert.deepEqual(changedPages([page({})], counts, order, pages), none, "같으면 그대로");
  assert.deepEqual(changedPages([page({ rewrite: { ...rewrite, bytesAfter: 9 } })], counts, order, pages), { edited: [1], loader: [] }, "다시 쓴 바이트가 다름");
  assert.deepEqual(changedPages([page({ whole: emptyWhole() })], counts, order, pages), { edited: [1], loader: [] }, "통째로 지운 까닭이 다름");
  // 조정 판정 3: 풀개 불러오기 실패가 낀 다름(지금 또는 그때)은 편집 탓으로 말하지 않는다
  assert.deepEqual(changedPages([page({ whole: { ...whole, "decode-failed": 2 }, loaderFailed: true })], counts, order, pages), { edited: [], loader: [1] }, "지금 풀개 실패");
  assert.deepEqual(changedPages([page({ whole: emptyWhole() })], counts, order, { "a:0": { ...pages["a:0"], loaderFailed: true } }), { edited: [], loader: [1] }, "그때 풀개 실패");
  assert.deepEqual(changedPages([page({ rewrite: emptyRewrite(), areas: [area(1, 2), area(2, 0)] })], counts, order, pages), none, "적용 영역이 그때와 다르면 쪽 사실은 견주지 않는다");
  assert.deepEqual(changedPages([page({ rewrite: emptyRewrite(), pageBlocked: "form" })], counts, order, pages), none, "쪽 전체가 막히면 견주지 않는다");
  assert.deepEqual(changedPages([page({ rewrite: emptyRewrite() })], counts, order, {}), none, "쪽 기억이 없으면 견주지 않는다");
});

test("samePageFacts(과제 9): rewrite 의 여섯 칸·whole 의 네 까닭이 모두 같을 때만 참", () => {
  const base = { rewrite: emptyRewrite(), whole: emptyWhole() };
  assert.ok(samePageFacts(base, { rewrite: emptyRewrite(), whole: emptyWhole() }));
  for (const k of Object.keys(emptyRewrite())) assert.equal(samePageFacts(base, { ...base, rewrite: { ...emptyRewrite(), [k]: 1 } }), false, k);
  for (const k of Object.keys(emptyWhole())) assert.equal(samePageFacts(base, { ...base, whole: { ...emptyWhole(), [k]: 1 } }), false, k);
});

test("sameCounts(5단계 B2 — D20): 그림 일부 지움·통째로 지움 셈만 달라도 다르다고 본다", () => {
  const zero = emptyCounts();
  assert.ok(sameCounts(zero, { ...zero }));
  assert.equal(sameCounts(zero, { ...zero, imagesPartial: 1 }), false);
  assert.equal(sameCounts(zero, { ...zero, imagesWhole: 1 }), false);
});

test("가린 쪽 화면 문구(과제 10 — ⑩·M18): 막힘·그 밖의 실패 안내, 상태 알림 글, 찾기 건너뜀(0 이면 null). 가린 내용은 담지 않는다", () => {
  assert.equal(redactPreviewFailedStatus(true), `${REDACT_VIEW_TEXT.blocked}. ${REDACT_VIEW_TEXT.blockedHint}`);
  assert.equal(redactPreviewFailedStatus(false), REDACT_VIEW_TEXT.failed);
  assert.match(REDACT_VIEW_TEXT.blockedHint, /실행 취소하거나 막는 편집을 되돌리세요/);
  assert.equal(REDACT_VIEW_TEXT.reasons, "까닭 보기");
  assert.equal(redactFindSkippedText(0), null);
  assert.equal(redactFindSkippedText(1234), "가린 쪽 1,234개는 미리보기를 만들지 못해 찾지 못했습니다");
});
