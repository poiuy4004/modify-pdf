import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError } from "../engine/errors.ts";
import { previewKey } from "../core/view-pages.ts";
import type { PreviewEntry } from "./preview-store.ts";
import type { DrawSource, PageRenderView } from "./render-slots.ts";
import { blockedReasonsOn, pictureWaiting, redactFaultOf, redactSafe, shownPicture } from "./redact-view.ts";

const R1 = "__i_r1.2.3.4.5";
const R2 = "__i_r1.2.3.4.5.2.6.7.8.9";

test("redactSafe: 가린 쪽이 아니면 무엇을 그렸든 참(지금 동작 그대로)", () => {
  assert.equal(redactSafe("", ""), true);
  assert.equal(redactSafe("1.2", ""), true);
  assert.equal(redactSafe("1.2", null), true);
});

test("redactSafe: 가린 쪽은 같은 적용 영역을 담은 판(가리기 구간이 같은 미리보기)을 그렸을 때만 참 — 원본(\"\")·가리기 없는 판·다른 영역의 판·그림 없음은 거짓", () => {
  assert.equal(redactSafe(R1, R1), true);
  assert.equal(redactSafe(R1, `7${R1}`), true, "개체만 다르고 영역이 같은 앞 판");
  assert.equal(redactSafe(R1, ""), false, "원본 쪽");
  assert.equal(redactSafe(R1, "7"), false, "가리기 없는 앞 판");
  assert.equal(redactSafe(R2, R1), false, "영역이 하나 적은 앞 판");
  assert.equal(redactSafe(R1, null), false);
});

test("redactFaultOf: redact-blocked 엔진 오류의 막힌 영역(없으면 빈 목록), 그 밖의 오류는 null", () => {
  const fault = { pages: [{ page: "a:0", areas: [{ id: 1, reason: "form" as const }] }] };
  assert.deepEqual(redactFaultOf(new EngineError("redact-blocked", "x", { redact: fault })), fault);
  assert.deepEqual(redactFaultOf(new EngineError("redact-blocked", "x")), { pages: [] });
  assert.equal(redactFaultOf(new EngineError("internal", "x")), null);
  assert.equal(redactFaultOf(new Error("x")), null);
  assert.equal(redactFaultOf(undefined), null);
});

test("blockedReasonsOn: 그 쪽의 막힘 까닭(겹치지 않게, 처음 나온 차례). 그 쪽이 없으면 문서 전체의 까닭", () => {
  const fault = {
    pages: [
      { page: "a:0", areas: [{ id: 1, reason: "form" as const }, { id: 2, reason: "pattern" as const }, { id: 3, reason: "form" as const }] },
      { page: "a:1", areas: [{ id: 1, reason: "glyph-width" as const }] },
    ],
  };
  assert.deepEqual(blockedReasonsOn(fault, "a:0"), ["form", "pattern"]);
  assert.deepEqual(blockedReasonsOn(fault, "a:1"), ["glyph-width"]);
  assert.deepEqual(blockedReasonsOn(fault, "b:9"), ["form", "pattern", "glyph-width"]);
  assert.deepEqual(blockedReasonsOn({ pages: [] }, "a:0"), []);
});

const CANVAS = { label: "캔버스" } as unknown as HTMLCanvasElement;
const viewOf = (content: string, rotation: 0 | 90 = 0): PageRenderView => ({ canvas: CANVAS, failed: false, rotation, src: { content } as unknown as DrawSource });
const store = (entries: [string, PreviewEntry][]) => ({ get: (k: string) => new Map(entries).get(k) });
const input = (content: string) => ({ id: "p", rotation: 0 as const, content, drawRotation: 0 as const, unusable: false });

test("shownPicture: 가린 쪽이 아니면 지금 규칙 그대로(회전이 같고 쓸 수 있으면 캔버스)", () => {
  assert.equal(shownPicture(viewOf(""), input(""), null).canvas, CANVAS);
  assert.equal(shownPicture(viewOf("1"), input("2"), null).canvas, CANVAS, "앞 판도 보인다");
  assert.equal(shownPicture(viewOf("", 90), input(""), null).canvas, null, "다른 회전");
  assert.equal(shownPicture(viewOf(""), { ...input(""), unusable: true }, null).canvas, null);
  assert.deepEqual({ ...shownPicture(viewOf(""), input(""), null), canvas: null }, { canvas: null, redacted: false, previewFailed: false });
});

test("shownPicture(⑩): 가린 쪽은 칸에 남은 원본·가리기 없는 앞 판의 캔버스를 보이지 않고, 같은 적용 영역의 판이면 보인다", () => {
  assert.equal(shownPicture(viewOf(""), input(R1), null).canvas, null, "원본 캔버스");
  assert.equal(shownPicture(viewOf("7"), input(R1), null).canvas, null, "가리기 없는 앞 판");
  assert.equal(shownPicture(viewOf(R1), input(R2), null).canvas, null, "영역이 하나 적은 앞 판");
  assert.equal(shownPicture(viewOf(`7${R1}`), input(R1), null).canvas, CANVAS);
  assert.equal(shownPicture({ canvas: null, failed: false, rotation: null, src: null }, input(R1), null).canvas, null);
  assert.equal(shownPicture(viewOf(R1), input(R1), null).redacted, true);
});

test("shownPicture: previewFailed 는 가린 쪽의 지금 판(그 회전) 미리보기가 실패했을 때만", () => {
  const failed: PreviewEntry = { status: "failed", pdf: null, error: new Error("x") };
  assert.equal(shownPicture(viewOf(""), input(R1), store([[previewKey("p", 0, R1), failed]])).previewFailed, true);
  assert.equal(shownPicture(viewOf(""), input(R1), store([[previewKey("p", 90, R1), failed]])).previewFailed, false);
  assert.equal(shownPicture(viewOf(""), input("1"), store([[previewKey("p", 0, "1"), failed]])).previewFailed, false, "가리지 않은 쪽은 지금 규칙(덧씌우는 안내)");
  assert.equal(shownPicture(viewOf(""), input(R1), null).previewFailed, false);
});

test("pictureWaiting(과제 10 수정 1): 가린 쪽은 칸에 원본·가리기 없는 앞 판 캔버스가 남아 있어도 기다림, 실패면 아니다. 가리지 않은 쪽은 지금 식", () => {
  const failed: PreviewEntry = { status: "failed", pdf: null, error: new Error("x") };
  assert.equal(pictureWaiting(viewOf(""), input(R1), null), true, "원본 캔버스가 남음");
  assert.equal(pictureWaiting(viewOf(R1), input(R1), null), false);
  assert.equal(pictureWaiting(viewOf(""), input(R1), store([[previewKey("p", 0, R1), failed]])), false, "미리보기 실패");
  assert.equal(pictureWaiting({ canvas: null, failed: true, rotation: null, src: null }, input(R1), null), false, "그리기 실패");
  assert.equal(pictureWaiting(viewOf(""), input(""), null), false);
  assert.equal(pictureWaiting(viewOf("", 90), input(""), null), true, "다른 회전");
  assert.equal(pictureWaiting({ canvas: null, failed: false, rotation: null, src: null }, input("1"), store([[previewKey("p", 0, "1"), failed]])), true, "가리지 않은 쪽은 미리보기 실패를 보지 않는다(지금 식)");
});
