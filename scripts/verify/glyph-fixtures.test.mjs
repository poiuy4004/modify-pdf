// 4단계 C 과제 14: 기준 8 시험 문서(glyph-fixtures.mjs)의 문장 조건·결정성·되읽기.
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphChanges, SENTENCE_A, SENTENCE_B, sentencesOk, textBoxPdf } from "./glyph-fixtures.mjs";
import { engineSession } from "./object-session.mjs";

test("glyphChanges: 줄마다 바뀐 코드 포인트 자리 — 한글 둘(같은 폭)과 라틴 하나(다른 폭)", () => {
  assert.deepEqual(glyphChanges(), [
    { line: 0, at: 3, from: "문", to: "훈" },
    { line: 1, at: 8, from: "c", to: "w" },
    { line: 2, at: 10, from: "섞", to: "휘" },
  ]);
  assert.throws(() => glyphChanges(["가"], ["가", "나"]), RangeError);
  assert.throws(() => glyphChanges(["가나"], ["가"]), RangeError);
});

test("sentencesOk: 바뀐 글자 2~4개 · A 에 찍힌 적 없음 · 서로 붙어 있지 않음 · 공백 아님", () => {
  assert.equal(sentencesOk(), true);
  assert.equal(sentencesOk(["가나다"], ["라나다"]), false, "하나뿐");
  assert.equal(sentencesOk(["가나다라"], ["마바다라"]), false, "붙어 있음");
  assert.equal(sentencesOk(["가나다라"], ["나나라라"]), false, "A 에 찍힌 글자");
  assert.equal(sentencesOk(["가나다라마"], ["바나 라사"]), false, "공백");
  assert.equal(sentencesOk(["가나다라마"], ["바나사라자"]), true);
});

test("textBoxPdf: 같은 입력이면 같은 바이트, 엔진이 다시 읽은 줄 글은 문장 그대로(sans-400)", async () => {
  const one = await textBoxPdf("sans-400", SENTENCE_A);
  const two = await textBoxPdf("sans-400", SENTENCE_A);
  assert.deepEqual(Buffer.compare(Buffer.from(one), Buffer.from(two)), 0, "결정적");
  for (const [lines, bytes] of [[SENTENCE_A, one], [SENTENCE_B, await textBoxPdf("sans-400", SENTENCE_B)]]) {
    const s = engineSession();
    await s.open("x", bytes);
    const info = await s.lineInfo("x", 0);
    assert.deepEqual(info.lines.filter((l) => l.block === null).map((l) => l.text), [...lines]);
  }
});
