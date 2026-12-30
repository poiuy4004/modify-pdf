// 5단계 B1 과제 13: verify:redact 의 기준 함수(redact-criteria.mjs)·고르기(redact-pick.mjs)·종료 코드를 만든 값으로 본다 — 기준마다 PASS 와 FAIL 경우.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  blockedStats, checkBlockedPage, checkExtract, checkGlyphsGone, checkImageGone, checkOriginsKept, checkPaint, jitterGlyphs, occurrences, textRuns,
} from "./redact-criteria.mjs";
import { judgeRedactDoc, redactExitCode, summarizeRedact } from "./redact-report.mjs";
import { B1_AREAS_PER_PAGE, CENTER_SIZE, IMAGE_MARGIN, MAX_PAGES, pickAreas } from "./redact-pick.mjs";

test("① 뺀 글자: 걸친 글자 0·줄어든 수 = 따로 셈한 합집합·보고 셈 = 영역별 따로 셈이면 PASS", () => {
  const ok = { hits: 0, before: 120, after: 100, union: 20, reported: 22, perArea: 22 };
  assert.equal(checkGlyphsGone(ok).status, "PASS");
  // 뺄 글자가 남은 결과: 다시 읽어 판정 상자가 영역에 걸친 글자가 있다
  assert.equal(checkGlyphsGone({ ...ok, hits: 1, after: 101 }).status, "FAIL");
  // 줄어든 수가 보고와 다르다(하나 덜 뺐다 — 걸치지 않는 글자를 뺐거나 셈이 틀림)
  assert.equal(checkGlyphsGone({ ...ok, after: 101 }).status, "FAIL");
  assert.equal(checkGlyphsGone({ ...ok, reported: 21 }).status, "FAIL");
  // 원본도 읽지 못하면 SKIP, 원본은 읽히는데 가린 결과를 읽지 못하면 FAIL(수정 1차 — 검토 Important 2)
  assert.equal(checkGlyphsGone({ ...ok, before: null, after: null }).status, "SKIP");
  assert.equal(checkGlyphsGone({ ...ok, after: null }).status, "FAIL");
  // 양성 대조(수정 1차 — 검토 Minor 3): 열린 줄 영역에 걸친 글자를 따로 셈해 0 이면 판정할 수 없다
  assert.equal(checkGlyphsGone({ ...ok, lineCount: 0 }).status, "INVALID");
  assert.equal(checkGlyphsGone({ ...ok, lineCount: 13 }).status, "PASS");
});

test("② 추출: 원점이 영역 안인 글 0, 영역의 글이 그 쪽 추출에서 줄었으면 PASS — 그대로 남거나 추출하지 못하면 FAIL", () => {
  const ok = { inside: { pdftotext: 0, pdfjs: 0 }, control: { pdftotext: 4, pdfjs: 4 }, expected: { pdftotext: 4, pdfjs: 4 }, located: { glyphs: 4, found: 4 }, texts: [{ text: "비밀번호", inArea: 1, pdftotext: [1, 0], pdfjs: [2, 1] }] };
  assert.equal(checkExtract(ok).status, "PASS");
  assert.equal(checkExtract({ ...ok, inside: { pdftotext: 1, pdfjs: 0 } }).status, "FAIL");
  assert.equal(checkExtract({ ...ok, inside: { pdftotext: 0, pdfjs: 2 } }).status, "FAIL");
  assert.equal(checkExtract({ ...ok, texts: [{ text: "비밀번호", inArea: 1, pdftotext: [1, 1], pdfjs: [1, 0] }] }).status, "FAIL");
  // 영역 안에 같은 조각이 두 번 있으면 둘 다 줄어야 한다(수정 1차 — 검토 Minor 1)
  assert.equal(checkExtract({ ...ok, texts: [{ text: "비밀번호", inArea: 2, pdftotext: [3, 2], pdfjs: [2, 0] }] }).status, "FAIL");
  assert.equal(checkExtract({ ...ok, texts: [{ text: "비밀번호", inArea: 2, pdftotext: [3, 1], pdfjs: [2, 0] }] }).status, "PASS");
  assert.equal(checkExtract({ ...ok, inside: { pdftotext: null, pdfjs: 0 } }).status, "FAIL");
  // 원본 추출에서도 찾지 못한 글(차례가 섞임)은 판정하지 않고 셈만 한다
  const v = checkExtract({ ...ok, texts: [{ text: "abc", inArea: 1, pdftotext: [0, 0], pdfjs: [0, 0] }] });
  assert.equal(v.status, "PASS");
  assert.equal(v.unchecked, 2);
});

test("② 양성 대조(수정 2차): 기대 = 걸친 글자 가운데 그 도구의 원점 규칙으로 영역 안인 것 — 기대 > 0 인데 원본 추출 0 이면 INVALID, 기대 0 이면 해당 없음(기록)", () => {
  const ok = { inside: { pdftotext: 0, pdfjs: 0 }, control: { pdftotext: 3, pdfjs: 2 }, expected: { pdftotext: 2, pdfjs: 1 }, located: { glyphs: 5, found: 5 }, texts: [] };
  assert.equal(checkExtract(ok).status, "PASS");
  assert.equal(checkExtract({ ...ok, control: { pdftotext: 0, pdfjs: 2 } }).status, "INVALID");
  assert.equal(checkExtract({ ...ok, control: { pdftotext: 3, pdfjs: 0 } }).status, "INVALID");
  // 전체 코퍼스 INVALID 3건의 꼴: 걸친 글자는 있으나 원점 규칙으로 영역 안인 것이 없다(samsung-sr: 판정 상자만 0.15pt 걸침, ko-chrome: 낱말 상자 가운데가 줄 상자 밖)
  const na = checkExtract({ ...ok, control: { pdftotext: 0, pdfjs: 0 }, expected: { pdftotext: 0, pdfjs: 0 }, located: { glyphs: 0, found: 0 } });
  assert.equal(na.status, "PASS");
  assert.deepEqual(na.notApplicable, ["pdftotext", "pdfjs"]);
  // 원점이 영역 안인 글자를 pdftotext 낱말 어디에서도 찾지 못하면 좌표 변환이 어긋난 것(UserUnit·회전)
  assert.equal(checkExtract({ ...ok, located: { glyphs: 5, found: 0 } }).status, "INVALID");
  // 원본을 추출하지 못하면 대조할 수 없다
  assert.equal(checkExtract({ ...ok, expected: { pdftotext: null, pdfjs: 1 } }).status, "INVALID");
  // FAIL 이 INVALID 보다 앞선다
  assert.equal(checkExtract({ ...ok, inside: { pdftotext: 1, pdfjs: 0 }, control: { pdftotext: 0, pdfjs: 2 } }).status, "FAIL");
});

test("② 글 조각과 겹치지 않는 셈: 차례가 이어진 글자끼리 한 조각, 공백·붙임표 무시, 짧은 조각은 뺀다", () => {
  const g = (k, text) => ({ k, text });
  assert.deepEqual(textRuns([g(3, "a"), g(4, " b"), g(5, "c"), g(9, "x"), g(10, "y"), g(11, "z"), g(20, null)], 3), ["abc", "xyz"]);
  assert.deepEqual(textRuns([g(1, "ab")], 3), []);
  assert.equal(occurrences("abcabcab", "abc"), 2);
  assert.equal(occurrences("aaaa", "aa"), 2);
  assert.equal(occurrences("abc", ""), 0);
});

test("③ 남은 글자 원점: 1e-6 안이면 PASS, 0.01pt 움직이거나 수가 다르면 FAIL, 읽지 못하면 SKIP", () => {
  const a = [{ x: 10, y: 20 }, { x: 15.5, y: 20 }];
  assert.equal(checkOriginsKept(a, a.map((p) => ({ x: p.x + 1e-9, y: p.y }))).status, "PASS");
  assert.equal(checkOriginsKept(a, [a[0], { x: 15.51, y: 20 }]).status, "FAIL");
  assert.equal(checkOriginsKept(a, [a[0]]).status, "FAIL");
  assert.equal(checkOriginsKept(null, null).status, "SKIP");
  // 원본은 읽히는데 결과를 읽지 못하면 FAIL(수정 1차 — 검토 Important 2)
  assert.equal(checkOriginsKept(a, null).status, "FAIL");
});

test("④ 화소: 영역 안이 두 그리개 모두 검정이고 밖이 하나도 바뀌지 않았으면 PASS", () => {
  const black = { pdfjs: { total: 400, light: 0 }, poppler: { total: 300, light: 0 } };
  const same = { strict: 0, loose: 0, recheck: null };
  const outside = { pdfjs: same, poppler: same };
  assert.equal(checkPaint({ black, outside, originsExact: true }).status, "PASS");
  // 영역 밖(흔들림 구역 밖 포함) 화소 하나 바뀐 결과
  assert.equal(checkPaint({ black, outside: { pdfjs: { strict: 1, loose: 1, recheck: null }, poppler: same }, originsExact: true }).status, "FAIL");
  assert.equal(checkPaint({ black, outside: { pdfjs: same, poppler: null }, originsExact: true }).status, "FAIL");
  // 영역 안에 검정이 아닌 화소
  assert.equal(checkPaint({ black: { ...black, poppler: { total: 300, light: 1 } }, outside, originsExact: true }).status, "FAIL");
  // 견줄 영역 안 화소가 없으면(쪽 밖) 공허한 통과가 아니라 FAIL
  assert.equal(checkPaint({ black: { ...black, pdfjs: { total: 0, light: 0 } }, outside, originsExact: true }).status, "FAIL");
});

test("④ 흔들림 구역(수정 1차 — 조사 Class B): 다시 쓴 찍기의 남은 글자 안에서만 다르면 다른 해상도로 다시 그려 0 일 때만 PASS(원점이 정확히 같을 때)", () => {
  const black = { pdfjs: { total: 400, light: 0 }, poppler: { total: 300, light: 0 } };
  const same = { strict: 0, loose: 0, recheck: null };
  const jitter = (recheck) => ({ pdfjs: same, poppler: { strict: 0, loose: 16, recheck } });
  const v = checkPaint({ black, outside: jitter(0), originsExact: true });
  assert.equal(v.status, "PASS");
  assert.equal(v.jitter.poppler, 16); // 기록한다
  assert.equal(checkPaint({ black, outside: jitter(3), originsExact: true }).status, "FAIL"); // 두 해상도 모두 다르면 실제로 바뀐 것
  assert.equal(checkPaint({ black, outside: jitter(null), originsExact: true }).status, "FAIL"); // 다시 그리지 못함
  assert.equal(checkPaint({ black, outside: jitter(0), originsExact: false }).status, "FAIL"); // ③ 이 PASS 가 아니면 구역을 봐주지 않는다
});

test("흔들림 구역: 뺀 글자가 든 찍기의 같은 글자 묶음(BT)에서 첫 뺀 글자 뒤에 남은 글자만", () => {
  const g = (k, show, block) => ({ k, show, block, judge: { box: [k, 0, k + 1, 1], segment: [] } });
  const glyphs = [g(0, 0, 0), g(1, 0, 0), g(2, 0, 0), g(3, 1, 0), g(4, 2, 1), g(5, 3, 1)];
  assert.deepEqual(jitterGlyphs(glyphs, new Set([1])).map((x) => x.k), [2, 3]);
  assert.deepEqual(jitterGlyphs(glyphs, new Set([1, 4])).map((x) => x.k), [2, 3, 5]);
  assert.deepEqual(jitterGlyphs(glyphs, new Set()), []);
});

test("⑤ 다 덮은 그림: 그 그리기뿐이면 해시 수가 지운 만큼 줄고 남은 수 0, 다른 곳에서도 그리면 그대로 + 남은 수 ≥ 1", () => {
  const h = (o) => checkImageGone({ before: 1, after: 0, removed: 1, expectGone: true, kept: 0, allGone: true, ...o }).status;
  assert.equal(h({}), "PASS");
  // 해시 스트림 수가 그대로인 결과
  assert.equal(h({ after: 1 }), "FAIL");
  assert.equal(h({ before: 12, after: 10 }), "FAIL");
  assert.equal(h({ kept: 1 }), "FAIL");
  // 다른 지운 그림이 남으면 남은 수는 묻지 않는다
  assert.equal(h({ kept: 1, allGone: false }), "PASS");
  // 다른 곳에서도 그림(그 그림 객체는 지울 것에 들지 않으므로 removed 0)
  assert.equal(h({ after: 1, removed: 0, expectGone: false, kept: 1 }), "PASS");
  assert.equal(h({ after: 1, removed: 0, expectGone: false, kept: 0 }), "FAIL");
  assert.equal(h({ after: 0, removed: 0, expectGone: false, kept: 1 }), "FAIL");
  // 같은 바이트의 다른 객체(그 쪽만 쓰던 사본)를 정당하게 지운 경우(수정 1차 — 조사 Class C, ecma-404 12 → 10)
  assert.equal(h({ before: 12, after: 10, removed: 2, expectGone: false, kept: 2 }), "PASS");
  assert.equal(h({ before: 12, after: 9, removed: 2, expectGone: false, kept: 2 }), "FAIL"); // 다른 곳에서 쓰는 그림까지 사라짐
  assert.equal(h({ before: 1, after: 0, removed: 0, expectGone: false, kept: 1 }), "FAIL");
  // 객체 단위(수정 2차 — 상쇄 오류): 다른 곳에서 그 그림을 그리는 쪽마다 결과에서도 같은 바이트의 그림을 그려야 한다
  const shared = { before: 12, after: 10, removed: 2, expectGone: false, kept: 2 };
  assert.equal(h({ ...shared, elsewhere: { pages: 2, kept: 2 } }), "PASS");
  assert.equal(h({ ...shared, elsewhere: { pages: 2, kept: 1 } }), "FAIL"); // 수는 맞지만 다른 쪽의 그림이 바뀌거나 사라짐
  assert.equal(h({ ...shared, elsewhere: { pages: 0, kept: 0 } }), "PASS"); // 폼 안에서만 그림 — 쪽 단위로 볼 것이 없음(기록)
  // 양성 대조(가리기 없는 저장)에서 찾지 못하면 INVALID
  assert.equal(h({ before: 0, after: 0 }), "INVALID");
});

test("⑧ 막힌 영역의 쪽: 다 막혔으면 내용이 가리기 없는 저장과 같고, 일부만 막혔으면 줄어든 글자 = 안 막힌 영역의 합집합", () => {
  assert.equal(checkBlockedPage({ allBlocked: true, sameContent: true }).status, "PASS");
  assert.equal(checkBlockedPage({ allBlocked: true, sameContent: false }).status, "FAIL");
  assert.equal(checkBlockedPage({ allBlocked: false, before: 100, after: 95, union: 5 }).status, "PASS");
  assert.equal(checkBlockedPage({ allBlocked: false, before: 100, after: 93, union: 5 }).status, "FAIL");
  assert.equal(checkBlockedPage({ allBlocked: false, before: null, after: null, union: 0 }).status, "SKIP");
  // 원본은 읽히는데 report 결과를 읽지 못하면 FAIL(수정 1차 — 검토 Important 2)
  assert.equal(checkBlockedPage({ allBlocked: false, before: 100, after: null, union: 5 }).status, "FAIL");
});

test("⑧ 막힘 셈: 영역 수·막힌 수·까닭별(쪽 전체 까닭이 먼저)", () => {
  const area = (id, blocked) => ({ id, blocked, counts: {} });
  const s = blockedStats([
    { page: "base:0", pageBlocked: null, areas: [area(1, null), area(2, "pattern")] },
    { page: "base:3", pageBlocked: "glyph-width", areas: [area(1, null), area(2, null)] },
  ]);
  assert.deepEqual(s, { areas: 4, blocked: 3, byReason: { pattern: 1, "glyph-width": 2 }, byReasonAll: { pattern: 1, "glyph-width": 2 } });
});

const line = (text, box) => ({ text, box });
const image = (draw, quad, ref = "5 0") => ({ draw, quad, ref });
const sq = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

test("고르기: 쪽마다 줄·그림·가운데 영역(셋까지), 문서당 여섯 쪽까지, 그림 쪽 먼저, 결정적", () => {
  const pages = Array.from({ length: 10 }, (_, i) => ({
    index: i,
    size: [600, 800],
    lines: i === 1 ? [] : [line("ab", [10, 10, 20, 20]), line("가나다라 마", [50, 700, 300, 712])],
    images: i === 7 || i === 8 ? [image(0, sq(0, 0, 0, 0)), image(1, sq(100, 100, 200, 150))] : [],
  }));
  const picks = pickAreas(pages);
  assert.equal(MAX_PAGES, 6);
  assert.equal(B1_AREAS_PER_PAGE, 3);
  assert.deepEqual(picks.map((p) => p.index), [0, 2, 3, 4, 7, 8]); // 그림 쪽 7·8 을 먼저 고르고 나머지를 쪽 차례로, 1 쪽(글·그림 없음)은 뺀다
  const p7 = picks.find((p) => p.index === 7);
  assert.deepEqual(p7.areas.map((a) => a.kind), ["line", "image", "center"]);
  assert.deepEqual(p7.areas[0].rect, [50, 700, 300, 712]); // 짧은 줄("ab")을 건너뛴 첫 줄
  assert.deepEqual(p7.areas[1].rect, [100 - IMAGE_MARGIN, 100 - IMAGE_MARGIN, 200 + IMAGE_MARGIN, 150 + IMAGE_MARGIN]); // 퇴화 그림은 건너뜀
  assert.deepEqual(p7.areas[2].rect, [300 - CENTER_SIZE / 2, 400 - CENTER_SIZE / 2, 300 + CENTER_SIZE / 2, 400 + CENTER_SIZE / 2]);
  assert.ok(picks.every((p) => p.areas.length <= B1_AREAS_PER_PAGE)); // B2 그리기·폼 글자가 없으면 B1 영역만
  assert.deepEqual(pickAreas(pages), picks);
  assert.deepEqual(pickAreas([{ index: 0, size: [100, 100], lines: [], images: [] }]), []);
});

test("--only 가 어느 문서와도 맞지 않으면 아무것도 재지 않고 종료 코드 2", () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "../verify-redact.mjs"), "--only=없는-문서-이름.pdf"], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /검증할 문서가 없습니다/);
});

test("문서 판정(수정 1차 — 검토 Important 3·Minor 8): 판정한 영역이 없으면 PASS 가 아니라 SKIP, 목록 읽기 오류는 FAIL, 실행 전체 판정 영역 0 이면 종료 1, 열지 못한 문서는 따로 센다", () => {
  const pass = { status: "PASS", reason: null };
  assert.equal(judgeRedactDoc({ judgedAreas: 2, criteria: { c1: pass, c8: pass } }).status, "PASS");
  const allBlocked = judgeRedactDoc({ judgedAreas: 0, criteria: { c8: pass } });
  assert.equal(allBlocked.status, "SKIP");
  assert.match(allBlocked.reason, /모든 영역이 막힘/);
  assert.equal(judgeRedactDoc({ judgedAreas: 0, criteria: { c8: { status: "FAIL", reason: "x" } } }).status, "FAIL");
  assert.equal(judgeRedactDoc({ judgedAreas: 2, listErrors: 3, criteria: { c1: pass } }).status, "FAIL");
  const docs = [{ status: "SKIP", judgedAreas: 0, openFailed: true }, { status: "SKIP", judgedAreas: 0 }];
  const s = summarizeRedact(docs);
  assert.equal(s.openFailed, 1);
  assert.equal(s.judgedAreas, 0);
  assert.equal(redactExitCode(s), 1);
  assert.equal(redactExitCode(summarizeRedact([{ status: "PASS", judgedAreas: 3 }])), 0);
});

test("5단계 B3 과제 17: CRITERIA 에 r1~r4 가 들고, 문서 판정이 B3 기준의 FAIL 도 합친다", async () => {
  const { CRITERIA } = await import("./redact-criteria.mjs");
  for (const k of ["r1", "r2", "r3", "r4"]) assert.ok(CRITERIA.includes(k), k);
  assert.equal(judgeRedactDoc({ judgedAreas: 2, criteria: { c1: { status: "PASS", reason: null }, r2: { status: "FAIL", reason: "남음: info.alias" } } }).status, "FAIL");
});
