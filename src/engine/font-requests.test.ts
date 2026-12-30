// 4단계 C 과제 9: 요청이 가리키는 글꼴 열쇠(세션이 요청 동안 고정한다 — D5)에 line-replace 의 fonts 지도 값이 든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { referencedFontKeys } from "./font-requests.ts";
import type { EngineRequest } from "./protocol.ts";

test("line-replace: 편집의 font.key 와 fonts 지도 값의 열쇠를 모두 모은다(꼴이 틀린 값은 뺀다)", () => {
  const font = (key: string) => ({ key, tag: "imported", name: "이름" });
  const req = {
    id: 1, type: "line-replace", sourceId: "a", index: 0, rotation: 0, query: "가", replacement: "나", judge: true,
    edits: [{ line: 0, print: "p", text: "t", font: font("owned:sans-400") }],
    fonts: { "a:1 0": font("owned:serif-400"), "a:2 0": font("owned:sans-400"), "a:3 0": "owned:pen-400", "a:4 0": font("모름") },
  } as unknown as EngineRequest;
  assert.deepEqual(new Set(referencedFontKeys(req)), new Set(["owned:sans-400", "owned:serif-400"]));
  assert.deepEqual(referencedFontKeys({ ...req, fonts: [font("owned:serif-400")] } as unknown as EngineRequest), ["owned:sans-400"]);
});

test("image-judge(5단계 A 과제 3): 그 쪽 글 편집(lines)의 font.key 를 모은다", () => {
  const req = { id: 1, type: "image-judge", sourceId: "a", index: 0, rotation: 0, lines: [{ line: 0, print: "p", text: "t", font: { key: "owned:sans-400", tag: "fallback", name: "이름" } }], images: [], target: 0, others: [], order: [0] } as unknown as EngineRequest;
  assert.deepEqual(referencedFontKeys(req), ["owned:sans-400"]);
});

test("build·preview(5단계 D 과제 9 — 과제 4 판정 I2): 상태의 문단 편집 font.key 도 모은다(저장·미리보기가 문단의 새 글자를 계산하는 동안 고정)", () => {
  const font = (key: string) => ({ key, tag: "fallback", name: "이름" });
  const state = {
    lineEdits: { "a:0": [{ line: 0, print: "p", text: "t", font: font("owned:sans-400") }] },
    paragraphEdits: { "a:0": [{ lines: [1, 2], prints: ["p", "q"], text: "t", verdict: {}, font: font("owned:serif-400") }], "a:1": "깨진 값" },
  };
  for (const type of ["build", "preview", "redact-plan", "redact-find"]) {
    assert.deepEqual(new Set(referencedFontKeys({ id: 1, type, state } as unknown as EngineRequest)), new Set(["owned:sans-400", "owned:serif-400"]), type);
  }
});

test("문단을 싣는 요청(5단계 D 과제 10): 줄 요청 넷의 paragraphs 와 paragraph-judge 의 edit·others·lines 의 font.key 를 모은다", () => {
  const f = (key: string) => ({ key, tag: "fallback", name: "이름" });
  const p = (key: string) => ({ lines: [0, 1], prints: ["p", "p"], text: "t", font: f(key) });
  const line = { line: 5, print: "p", text: "t", font: f("owned:serif-400") };
  const keys = (r: Record<string, unknown>) => new Set(referencedFontKeys({ id: 1, sourceId: "a", index: 0, ...r } as unknown as EngineRequest));
  assert.deepEqual(keys({ type: "line-info", edits: [line], paragraphs: [p("owned:sans-400")] }), new Set(["owned:serif-400", "owned:sans-400"]));
  assert.deepEqual(keys({ type: "line-judge", edit: line, others: [], paragraphs: [p("owned:sans-400")] }), new Set(["owned:serif-400", "owned:sans-400"]));
  assert.deepEqual(keys({ type: "line-replace", edits: [], paragraphs: [p("owned:sans-400")] }), new Set(["owned:sans-400"]));
  assert.deepEqual(keys({ type: "image-judge", lines: [], paragraphs: [p("owned:sans-400")] }), new Set(["owned:sans-400"]));
  assert.deepEqual(keys({ type: "paragraph-judge", edit: p("owned:sans-400"), others: [p("owned:sans-700")], lines: [line] }), new Set(["owned:sans-400", "owned:sans-700", "owned:serif-400"]));
  assert.deepEqual(keys({ type: "paragraph-candidate", line: 0 }), new Set());
});
