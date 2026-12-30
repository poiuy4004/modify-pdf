// 5단계 B3 과제 17 고침 1: r4 의 합친 구간·쪽 단위 면제(I2) 시험(합성 r1 은 redact-b3-synthetic-r1.test.mjs, 자식 출력의 말 찾기는 redact-b3-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphRuns, matchSpans, pageSpans } from "./redact-b3-cover.mjs";
import { coverRows } from "./redact-b3-cover-rows.mjs";
import { judgeR4 } from "./redact-b3-checks.mjs";
import { gateOff } from "./redact-b3-save.mjs";
import { isEncrypted } from "./redact-b3-canon.mjs";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { encryptFixture } from "../../src/engine/test-support/fixtures.ts";
import { termsGapInvalid, wordHasTerm } from "./redact-b3-corpus-r1.mjs";
import { B3_TERMS as TERMS } from "./redact-synthetic-b3.mjs";

/** 손으로 만든 글자(한 줄, 크기 10, 폭 5) */
const glyph = (k, text, x) => ({ k, text, x, y: 100, ax: 5, ay: 0, sizePt: 10, inForm: false, block: "b", judge: { box: [x, 98, x + 5, 108] } });
const line = (s, x0 = 0) => [...s].map((ch, i) => glyph(i, ch === " " ? " " : ch, x0 + i * 5));

test("r4 합친 구간: 일치들을 엔진처럼 합쳐 구간마다 셈하고, 쪽 면제는 못 품은 구간 수 ≤ 그 쪽 허용 수일 때만(고침 1 I2)", async () => {
  const glyphs = line("kim7731 x kim");
  const spans = matchSpans(glyphRuns(glyphs), TERMS, (t) => t.toLowerCase());
  assert.equal(spans.length, 2, "kim7731 하나(겹친 셋을 합침)와 kim 하나");
  // 공백으로만 떨어진 이웃 일치는 엔진의 건초 더미(공백을 지운 쪽 글 — remnant-hay.ts)에서 닿으므로 하나로 합친다(고침 1 실행 — 검증기 구간이 엔진보다 잘게 셌다)
  const strip = (t) => t.replace(/\s/gu, "");
  assert.equal(pageSpans(line("for all x"), ["for", "all"], strip).length, 1);
  assert.equal(pageSpans(line("for z all"), ["for", "all"], strip).length, 2, "사이에 글자가 있으면 합치지 않는다");
  assert.equal(pageSpans(line("for all"), ["for", "all"], (t) => t).length, 2, "공백을 버리지 않는 접기(찾기 창)는 합치지 않는다");
  // 남은 곳 접기는 엔진 건초 더미처럼 줄을 건너 잇고 줄 끝 하이픈을 뺀다(찍힌 차례가 이어질 때만 — 엔진이 줄 넘김 일치를 놓고 검증기는 못 보던 상한 어긋남)
  const two = (a, b) => [...line(a), ...[...b].map((ch, i) => ({ ...glyph(a.length + i, ch, i * 5), y: 80 }))];
  assert.equal(pageSpans(two("xx con-", "volution"), ["convolution"], strip).length, 1, "줄 끝 하이픈을 빼고 잇는다");
  assert.equal(pageSpans(two("xx for", "all"), ["forall"], strip).length, 1, "줄을 건너 잇는다");
  assert.equal(pageSpans(two("a-", "b"), ["a-b"], strip).length, 0, "줄 끝 하이픈은 빈다");
  assert.equal(pageSpans(two("xx for", "all"), ["forall"], (t) => t).length, 0, "찾기 창 접기는 줄을 잇지 않는다");
  const box = [0, 0, 612, 792];
  const none = await coverRows(async () => glyphs, TERMS, (t) => t.toLowerCase(), [{ index: 0, rects: [], allow: 1, why: "capped" }], () => box);
  assert.deepEqual(none.uncovered, [{ page: 1, n: 2 }], "허용 1 보다 많은 못 품은 구간은 FAIL 몫");
  const allowed = await coverRows(async () => glyphs, TERMS, (t) => t.toLowerCase(), [{ index: 0, rects: [], allow: 2, why: "capped" }], () => box);
  assert.deepEqual([allowed.uncovered, allowed.explained], [[], { capped: 2 }]);
  const covered = await coverRows(async () => glyphs, TERMS, (t) => t.toLowerCase(), [{ index: 0, rects: [[0, 90, 36, 120]], allow: 0 }], () => box);
  assert.deepEqual(covered.uncovered, [{ page: 1, n: 1 }], "앞 구간만 품고 뒤 kim 은 못 품음");
  const doc = await coverRows(async () => glyphs, TERMS, (t) => t.toLowerCase(), [{ index: 0, rects: [], allow: 0 }], () => box, { docAllow: 2, why: "capped", docMatches: 2, docSpans: async () => 2 });
  assert.deepEqual([doc.uncovered, doc.explained], [[], { capped: 2 }], "찾기 창은 문서 합계로 묶는다");
});

test("r1 M2: 영역 안 낱말에 엔진 말이 겹치지 않는 경우만 센다(말이 낱말을 품는 경우도 겹침 — 낱말 경계 차이), 대응표 없는 글자·상한이 있으면 INVALID 아님(고침 1 전체 실행)", () => {
  assert.equal(wordHasTerm("대한", ["’에대한이해"]), true, "엔진 낱말이 poppler 낱말보다 크다");
  assert.equal(wordHasTerm("kim7731x", ["kim7731"]), true);
  assert.equal(wordHasTerm("zqxw", ["kim7731"]), false);
  assert.equal(termsGapInvalid({ noTerm: 2, termsDropped: 0, unmapped: 0 }), true);
  assert.equal(termsGapInvalid({ noTerm: 2, termsDropped: 0, unmapped: 166 }), false, "뺀 글자의 글을 몰라 말을 못 만든 것은 셈(unmapped)으로 보인다");
  assert.equal(termsGapInvalid({ noTerm: 5, termsDropped: 0, unmapped: 3 }), true, "unmapped 수를 넘는 noTerm 은 설명되지 않는다(고침 2 N4)");
  assert.equal(termsGapInvalid({ noTerm: 3, termsDropped: 0, unmapped: 3 }), false);
  assert.equal(termsGapInvalid({ noTerm: 2, termsDropped: 3, unmapped: 0 }), false);
  assert.equal(termsGapInvalid({ noTerm: 0, termsDropped: 0, unmapped: 0 }), false);
});

test("r4 N3: 허용(capped·unplaced) 면제는 그 쪽 검증기 구간 수 = 엔진 hits 일 때만, 찾기 창은 문서 전체 검증기 구간 ≤ 엔진 matches 일 때만(고침 2)", async () => {
  const glyphs = line("kim7731 x kim"), box = [0, 0, 612, 792], fold = (t) => t.toLowerCase();
  const row = (hits) => [{ index: 0, rects: [], allow: 2, why: "capped", hits }];
  const same = await coverRows(async () => glyphs, TERMS, fold, row(2), () => box);
  assert.deepEqual([same.uncovered, same.explained], [[], { capped: 2 }]);
  const missed = await coverRows(async () => glyphs, TERMS, fold, row(1), () => box);
  assert.deepEqual([missed.uncovered, missed.mismatch], [[{ page: 1, n: 2 }], [{ page: 1, spans: 2, hits: 1, side: "engine-fewer" }]], "엔진이 일치 하나를 놓쳤으면 상한 허용으로 덮지 않는다");
  const find = (matches) => coverRows(async () => glyphs, TERMS, fold, [{ index: 0, rects: [] }], () => box, { docAllow: 2, why: "capped", docMatches: matches, docSpans: async () => 2 });
  assert.deepEqual((await find(2)).uncovered, []);
  const over = await find(1);
  assert.deepEqual([over.uncovered, over.mismatch], [[{ page: 1, n: 2 }], [{ page: null, spans: 2, hits: 1, side: "engine-fewer" }]]);
  // 최종 고침(T17 m4): 갈래 — 검증기가 더 찾으면 엔진이 놓쳤을 수 있음(engine-fewer), 덜 찾으면 검증기 규칙 차이(verifier-fewer — 줄 잇기 등)
  const fewer = await coverRows(async () => glyphs, TERMS, fold, row(3), () => box);
  assert.deepEqual(fewer.mismatch, [{ page: 1, spans: 2, hits: 3, side: "verifier-fewer" }]);
  assert.match(judgeR4({ glyphs: 3, uncovered: fewer.uncovered, mismatch: fewer.mismatch, expect: false }).reason, /엔진이 덜 찾음 0 · 검증기가 덜 찾음 1/);
});

test("16-② 문 시험 상태(고침 2 N5): 깃발은 모두 거짓이되 말·쪽은 실은 상태 — 앱의 NO_SCRUBS 합침과 달리 걸이 문(scrubsInEffect)을 직접 지난다", () => {
  const on = { scrubs: { docInfo: true, altText: true, found: true, attachments: true, terms: ["kim7731"], pages: ["p1"], known: ["p1", "p2"], scope: "doc" }, redactions: [1] };
  const off = gateOff(on);
  assert.deepEqual(off.scrubs, { docInfo: false, altText: false, found: false, attachments: false, terms: ["kim7731"], pages: ["p1"], known: ["p1", "p2"], scope: "doc" });
  assert.equal(off.redactions, on.redactions);
});

test("isEncrypted 는 엔진 암호 정보 읽기로 판단한다(고침 2 N8): 글 안에 '/Encrypt' 가 든 평문은 평문, 암호를 건 문서는 암호", async () => {
  const plain = await PDFDocument.create();
  plain.addPage();
  plain.getInfoDict().set(PDFName.of("Note"), PDFString.of("see /Encrypt here"));
  const bytes = await plain.save({ useObjectStreams: false });
  assert.ok(Buffer.from(bytes).includes("/Encrypt"), "대조 — 바이트에 글자가 있다");
  assert.equal(await isEncrypted(bytes), false);
  assert.equal(await isEncrypted(await encryptFixture("en-times.pdf", { userPassword: "u", ownerPassword: "o" })), true);
});
