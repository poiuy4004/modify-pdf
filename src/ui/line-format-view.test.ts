// 4단계 B 과제 10: 속성 패널 줄 서식 묶음의 표시 값·합치기·포커스 목적지(계획 D2·D21·D22, 스펙 5.4) — 순수 함수.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refusalText, LINE_BLOCK_TEXT } from "../app/line-text.ts";
import { LINE_SCALE_RANGE } from "../core/limits.ts";
import type { LineInfo } from "../core/line-info.ts";
import { fontSizeRangePt } from "../core/objects.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";
import type { LineDraft } from "./line-session.ts";
import { draftFormat, escapeTarget, formatGate, formatPatch, insideFormatGroup, layerFormatTarget, LINE_FORMAT_TEXT, lineFormatView, mergeFormat, pressKeepsInput, sizeRangeText } from "./line-format-view.ts";

const LINE: LineInfo = lineInfoOf({ line: 3, text: "가격: 12,000원", size: 10, fill: "#112233" });

test("지금 크기 = 원본 × 배율(쪽 단위 pt — UserUnit 을 곱한다), 지금 색 = 서식 색 ?? 원래 채움, 굵게", () => {
  const plain = lineFormatView(LINE, undefined, 1);
  assert.equal(plain.sizePt, 10);
  assert.equal(plain.color, "#112233");
  assert.equal(plain.bold, false);
  const f = lineFormatView(LINE, { scale: 1.5, color: "#ff0000", bold: true }, 1);
  assert.equal(f.sizePt, 15);
  assert.equal(f.color, "#ff0000");
  assert.equal(f.bold, true);
  assert.equal(lineFormatView(LINE, { scale: 1.5 }, 2).sizePt, 30, "UserUnit 2 쪽은 pt 가 두 배");
  assert.equal(lineFormatView(lineInfoOf({ text: "a", fill: null }), undefined, 1).color, null, "말할 수 없는 채움(무늬 등)은 null");
});

test("크기 범위는 쪽의 [4, 400]pt 와 배율 한도(LINE_SCALE_RANGE)의 겹침", () => {
  assert.deepEqual(lineFormatView(LINE, undefined, 1).sizeRange, fontSizeRangePt(1));
  const tiny = lineFormatView(lineInfoOf({ text: "a", size: 2 }), undefined, 1);
  assert.deepEqual(tiny.sizeRange, [4, 2 * LINE_SCALE_RANGE[1]], "2pt 줄은 200pt 까지(배율 100)");
  assert.match(sizeRangeText(tiny.sizeRange), /4.*200/);
});

test("배율은 LINE_SCALE_RANGE 로 죈다(칸 범위 밖 값이 들어와도 — 겹 방어)", () => {
  assert.deepEqual(mergeFormat(LINE, undefined, { sizePt: 10 * LINE_SCALE_RANGE[1] * 3 }, 1), { scale: LINE_SCALE_RANGE[1] });
  assert.deepEqual(mergeFormat(LINE, undefined, { sizePt: 10 * LINE_SCALE_RANGE[0] / 3 }, 1), { scale: LINE_SCALE_RANGE[0] });
});

test("원본이 너무 작아 100배로 키워도 가장 작은 크기에 못 미치면 크기 칸만 막고 까닭을 준다(범위는 뒤집지 않는다)", () => {
  const v = lineFormatView(lineInfoOf({ text: "a", size: 0.03 }), undefined, 1);
  assert.equal(v.sizeBlocked, LINE_FORMAT_TEXT.sizeTooSmall);
  assert.ok(v.sizeRange[0] <= v.sizeRange[1], "범위가 뒤집히지 않는다");
  assert.equal(v.blocked, null, "색·굵게는 그대로 바꿀 수 있다");
  assert.equal(lineFormatView(lineInfoOf({ text: "a", size: 0.04 }), undefined, 1).sizeBlocked, null, "경계(4pt 의 1/100)는 막지 않는다");
  assert.equal(lineFormatView(LINE, undefined, 1).sizeBlocked, null);
  assert.match(LINE_FORMAT_TEXT.sizeTooSmall, /100배/);
});

test("크기 pt → 원본 기준 배율로 합침, 원본과 같은 pt 면 scale 이 빠진다", () => {
  assert.deepEqual(mergeFormat(LINE, undefined, { sizePt: 15 }, 1), { scale: 1.5 });
  assert.deepEqual(mergeFormat(LINE, { scale: 1.5, bold: true }, { sizePt: 20 }, 1), { scale: 2, bold: true }, "앞선 배율에 곱하지 않는다(D2)");
  assert.deepEqual(mergeFormat(LINE, { scale: 1.5, bold: true }, { sizePt: 10 }, 1), { bold: true });
  assert.equal(mergeFormat(LINE, { scale: 1.5 }, { sizePt: 10 }, 1), undefined, "남는 것이 없으면 undefined(정규형)");
  assert.deepEqual(mergeFormat(LINE, undefined, { sizePt: 30 }, 2), { scale: 1.5 }, "UserUnit 2 쪽의 30pt = 원본(20pt)의 1.5배");
  assert.equal(mergeFormat(lineInfoOf({ text: "a", size: 11.96 }), { scale: 2 }, { sizePt: 12 }, 1), undefined, "보이는 자리(소수 한 자리)에서 원본과 같으면 원본");
});

test("색을 원래 채움과 같은 색으로 고르면 color 가 빠진다(정규형), 다른 색이면 들어간다", () => {
  assert.deepEqual(mergeFormat(LINE, undefined, { color: "#ff0000" }, 1), { color: "#ff0000" });
  assert.equal(mergeFormat(LINE, { color: "#ff0000" }, { color: "#112233" }, 1), undefined);
  assert.deepEqual(mergeFormat(LINE, { color: "#ff0000", scale: 2 }, { color: null }, 1), { scale: 2 }, "null 은 색 서식을 걷는다");
});

test("굵게 켜고 끄기, 다른 필드는 그대로", () => {
  assert.deepEqual(mergeFormat(LINE, { color: "#ff0000" }, { bold: true }, 1), { color: "#ff0000", bold: true });
  assert.deepEqual(mergeFormat(LINE, { color: "#ff0000", bold: true }, { bold: false }, 1), { color: "#ff0000" });
});

test("줄 전부 지움·고칠 수 없는 줄은 blocked 문구(지운 줄은 서식 표시도 걷는다 — D1)", () => {
  assert.equal(lineFormatView(LINE, undefined, 1).blocked, null);
  assert.equal(lineFormatView(lineInfoOf({ text: "a", block: "vertical" }), undefined, 1).blocked, LINE_BLOCK_TEXT.vertical);
  const erased = lineFormatView(LINE, { bold: true, color: "#ff0000" }, 1, "");
  assert.equal(erased.blocked, refusalText({ ok: false, reason: "format-empty" }));
  assert.equal(erased.bold, false, "빈 글에는 서식이 실리지 않으므로 보이지 않는다");
  assert.equal(erased.color, "#112233");
});

const draft = (over: Partial<LineDraft>): LineDraft => ({ page: "p", line: LINE, text: LINE.text, status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });

test("draftFormat: 초안의 서식 — 글이 비면 없다(D1, 흐름도 싣지 않는다)", () => {
  assert.deepEqual(draftFormat(draft({ format: { bold: true } })), { bold: true });
  assert.equal(draftFormat(draft({ format: { bold: true }, text: "" })), undefined);
  assert.equal(draftFormat(draft({})), undefined);
});

test("formatPatch: 입력 중 서식 바꿈 — 바뀌었을 때만, 끝내는 중·빈 글이면 넣지 않는다. 거절·실패에서 바꾸면 쓰는 중으로(다시 판정)", () => {
  assert.deepEqual(formatPatch(draft({}), { bold: true }), { format: { bold: true }, status: "editing" });
  assert.deepEqual(formatPatch(draft({ status: "refused", format: { bold: true } }), undefined), { format: undefined, status: "editing" });
  assert.equal(formatPatch(draft({ format: { bold: true } }), { bold: true }), null, "같은 서식");
  assert.equal(formatPatch(draft({ status: "settling" }), { bold: true }), null);
  assert.equal(formatPatch(draft({ text: "" }), { bold: true }), null);
  assert.equal(formatPatch(null, { bold: true }), null);
});

/** closest 만 흉내 낸 누른 자리: sel 가운데 하나라도 matches 에 있으면 자기를 돌려준다 */
const at = (...matches: string[]) => ({ closest: (sel: string) => (sel.split(",").some((s) => matches.includes(s.trim())) ? {} : null) });

test("입력 중 단추·고르기 창 누르기는 포커스를 입력 칸에 둔다(mousedown 기본 동작을 막는다) — 글 칸(크기·16진)과 줄 층에서 온 누르기는 막지 않는다", () => {
  assert.equal(pressKeepsInput(true, at("button")), true, "견본·굵게·[다시 시도]");
  assert.equal(pressKeepsInput(true, at("input[type=color]")), true, "고르기 창 — 창은 열리고 포커스는 입력 칸에");
  assert.equal(pressKeepsInput(true, at("input")), false, "글 칸은 포커스를 받아야 쓸 수 있다");
  assert.equal(pressKeepsInput(false, at("button")), false, "줄 층에서는 누른 칸이 포커스를 받는다");
  assert.equal(pressKeepsInput(true, null), false);
});

test("insideFormatGroup: 묶음([data-line-format]) 안의 자리는 입력 칸의 안쪽(바깥 누르기·포커스 이탈로 끝내지 않는다 — D22)", () => {
  assert.equal(insideFormatGroup(at("[data-line-format]")), true);
  assert.equal(insideFormatGroup(at("button")), false);
  assert.equal(insideFormatGroup(null), false);
});

test("formatGate: 바쁘거나 끝내는 중에 들어온 바꿈은 넣지 않고 그 사실을 알린다(조용히 버리지 않는다), 막힌 묶음은 막힌 까닭", () => {
  assert.equal(formatGate(null, false, false), null);
  assert.equal(formatGate(null, true, false), LINE_FORMAT_TEXT.waitRefused);
  assert.equal(formatGate(null, false, true), LINE_FORMAT_TEXT.waitRefused);
  assert.equal(formatGate("막힌 까닭", true, false), "막힌 까닭", "막힌 까닭이 먼저(기다려도 풀리지 않는다)");
  assert.match(LINE_FORMAT_TEXT.waitRefused, /넣지 않았습니다/);
  assert.match(LINE_FORMAT_TEXT.waitRefused, /끝난 뒤 다시/);
});

test("Esc 의 목적지: 입력 중 = 입력 칸(초안 그대로), 줄 층에서 왔으면 그 줄 단추", () => {
  assert.equal(escapeTarget(true), "input");
  assert.equal(escapeTarget(false), "line");
});

test("layerFormatTarget(D21 ①): 줄 층의 포커스 줄이 고칠 수 있고 글이 남았을 때만 — 서식·글은 문서 상태의 편집에서(줄 정보를 다시 읽는 동안에도 맞다)", () => {
  assert.equal(layerFormatTarget(undefined, undefined), null, "줄 정보가 없다");
  assert.equal(layerFormatTarget(lineInfoOf({ text: "a", block: "rotated" }), undefined), null, "고칠 수 없는 줄");
  assert.equal(layerFormatTarget(lineInfoOf({ text: "" }), undefined), null, "글을 모두 지운 줄(줄 정보)");
  assert.equal(layerFormatTarget(LINE, { line: 3, print: LINE.print, text: "", verdict: { tags: ["erased"], erased: 9, overflow: false } }), null, "글을 모두 지운 줄(편집)");
  assert.deepEqual(layerFormatTarget(LINE, undefined), { format: undefined, text: LINE.text });
  const edit = { line: 3, print: LINE.print, text: "새 글", verdict: { tags: ["bold"], erased: 0, overflow: false }, format: { bold: true } } as const;
  assert.deepEqual(layerFormatTarget({ ...LINE, format: null }, edit), { format: { bold: true }, text: "새 글" }, "옛 판 줄 정보여도 편집 값이 이긴다");
});
