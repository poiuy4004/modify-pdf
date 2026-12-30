// 4단계 C 과제 14: 묶음 G 의 순수 판정·고르기(line-criteria-c.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { fixtureJudge, judgeTally, lineGroups, newSubsetSize, outsideOrigins, pickGlyphLines, pickGlyphPlaces, replacedUnitK } from "./line-criteria-c.mjs";
import { fontBytes } from "../../src/engine/test-support/fonts.ts";

const g = (k, text, x, y) => ({ k, text, x, y });
/** 두 줄: 위 "가나다"(y 700), 아래 "ab c"(y 680) */
const A = [g(0, "가", 50, 700), g(1, "나", 70, 700), g(2, "다", 90, 700), g(3, "a", 50, 680), g(4, "b", 56, 680), g(5, "c", 62, 680)];

test("lineGroups: 기준선으로 묶고 위 → 아래, 줄 안은 색인 차례", () => {
  assert.deepEqual(lineGroups([A[3], A[0], A[4], A[1]]), [[0, 1], [3, 4]]);
});

test("fixtureJudge: 원점 유지 줄의 새 글자(정답과 같은 자리)와 다시 놓기 줄(뒤 글자 0.1pt 안) — 통과", () => {
  const b = A.map((x) => ({ ...x })); b[1].text = "훈"; b[4].text = "w"; b[5].x = 64;
  const saved = b.map((x) => ({ ...x })); saved[5].x = 64.05;
  const r = fixtureJudge(A, b, saved, [["imported"], ["shifted", "imported"]]);
  assert.equal(r.pass, true, r.reasons.join());
  assert.equal(r.newCount, 2);
  assert.ok(r.pushMax > 0.04 && r.pushMax < 0.06);
});

test("fixtureJudge: 새 글자가 정답과 0.1pt 넘게 · 고치지 않은 글자가 움직임 · 원점 유지 줄인데 뒤 글자가 밀림 · 글자 수 다름 — 실패", () => {
  const b = A.map((x) => ({ ...x })); b[1].text = "훈";
  const far = b.map((x) => ({ ...x })); far[1].x += 0.2;
  assert.match(fixtureJudge(A, b, far, [["imported"], null]).reasons.join(), /새 글자 원점/);
  const moved = b.map((x) => ({ ...x })); moved[4].x += 0.01;
  assert.match(fixtureJudge(A, b, moved, [["imported"], null]).reasons.join(), /다른 글자 원점/);
  const pushedOnKeep = b.map((x) => ({ ...x })); pushedOnKeep[2].x += 0.05;
  assert.equal(fixtureJudge(A, b, pushedOnKeep, [["imported"], null]).pass, false, "shifted 가 아니면 뒤 글자는 원본과 0pt");
  assert.equal(fixtureJudge(A, b, b.slice(1), [["imported"], null]).pass, false);
  assert.match(fixtureJudge(A, A, A, [null, null]).reasons.join(), /새 글자가 없음/);
});

test("judgeTally: 모두 reject 일 때만 통과(unknown 은 통과가 아니다), 빈 목록은 실패", () => {
  assert.deepEqual(judgeTally([{ verdict: "reject" }, { verdict: "reject" }]), { total: 2, reject: 2, accept: 0, unknown: 0, pass: true });
  assert.equal(judgeTally([{ verdict: "reject" }, { verdict: "unknown" }]).pass, false);
  assert.equal(judgeTally([]).pass, false);
});

const miss = (line, start, slot = "a:1 0") => ({ line, start, end: start + 2, outcome: { ok: false, reason: "glyph-missing", needs: [{ slot: { key: slot }, chars: ["Ж"] }] } });

test("pickGlyphPlaces: glyph-missing(needs 있음)만, 문서마다 5곳, 고르게 띄운 쪽에서 한 바퀴에 하나씩, 결정적", () => {
  const results = Array.from({ length: 12 }, (_, p) => ({ page: p, places: [miss(1, 0), miss(2, 4), { line: 3, start: 0, end: 2, outcome: { ok: true } }, { line: 4, start: 0, end: 2, outcome: { ok: false, reason: "glyph-missing" } }] }));
  const one = pickGlyphPlaces(results, 42), two = pickGlyphPlaces(results, 42);
  assert.deepEqual(one, two);
  assert.equal(one.length, 5);
  assert.deepEqual(one.map((p) => p.page), [0, 2, 4, 7, 9]);
  assert.ok(one.every((p) => p.line === 1 || p.line === 2));
  const few = pickGlyphPlaces([{ page: 3, places: [miss(1, 0), miss(2, 0), miss(5, 0)] }], 7);
  assert.equal(few.length, 3, "쪽이 하나면 그 쪽에서 모두(5곳까지)");
  assert.deepEqual(pickGlyphPlaces([], 1), []);
  assert.deepEqual(pickGlyphPlaces(null, 1), []);
});

test("outsideOrigins: 편집 줄 범위 밖만 0pt 로 견주고, 글자 수가 다르면 실패", () => {
  const after = A.map((x) => ({ ...x })); after[4].x += 3; after[5].x += 3;
  assert.equal(outsideOrigins(A, after, [{ a: 3, b: 5 }]).pass, true);
  assert.equal(outsideOrigins(A, after, [{ a: 0, b: 2 }]).pass, false);
  assert.match(outsideOrigins(A, after.slice(1), []).reason, /글자 수/);
});

test("replacedUnitK: 곳의 마지막 글자가 든 단위(가상 공백은 한 칸), 범위 밖이면 null", () => {
  const units = [{ kind: "glyph", k: 10, text: "a" }, { kind: "glyph", k: 11, text: "b" }, { kind: "gap" }, { kind: "glyph", k: 12, text: "c" }, { kind: "glyph", k: 13, text: "d" }];
  assert.equal(replacedUnitK(units, 0, 2), 11);
  assert.equal(replacedUnitK(units, 3, 5), 13);
  assert.equal(replacedUnitK(units, 3, 9), null);
});

test("newSubsetSize: 쪽 /Font 의 MPFg 이름이 가리키는 객체들의 바이트만, 쪽마다", async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes("sans-400"), { subset: true });
  font.encodeText("가");
  const [p1, p2] = [pdf.addPage(), pdf.addPage()];
  p1.node.setFontDictionary(PDFName.of("MPFg1"), font.ref);
  p2.node.setFontDictionary(PDFName.of("F1"), font.ref);
  await pdf.flush();
  const r = newSubsetSize(await PDFDocument.load(await pdf.save()));
  assert.equal(r.pages, 1);
  assert.equal(r.fonts, 1);
  assert.ok(r.bytes > 1000, `바이트 ${r.bytes}`);
  assert.equal(r.perPage[0].page, 0);
});


test("pickGlyphLines(수정 2 — I2): 찾을 말이 없는 문서 — 고칠 수 있는 줄(glyph-edit.mjs editableLine)을 쪽 차례로 고르게 띄워 5줄까지. 글자 바꾸기는 glyph-edit.mjs 가 판정하며 한다", () => {
  const L = (line, text, block = null) => ({ line, print: `p${line}`, text, block });
  const pages = [{ index: 0, lines: [L(0, "가나다라"), L(1, "ab", null), L(2, "막힌 줄 입니다", "form")] }, { index: 1, lines: [L(0, "한 글 자 바 꿈")] }];
  assert.deepEqual(pickGlyphLines(pages), [
    { page: 0, line: 0, print: "p0", text: "가나다라", block: null },
    { page: 1, line: 0, print: "p0", text: "한 글 자 바 꿈", block: null },
  ]);
  const many = [{ index: 0, lines: Array.from({ length: 11 }, (_, i) => L(i, "가나다")) }];
  assert.deepEqual(pickGlyphLines(many).map((p) => p.line), [0, 2, 4, 6, 8]);
  assert.deepEqual(pickGlyphLines(null), []);
});
