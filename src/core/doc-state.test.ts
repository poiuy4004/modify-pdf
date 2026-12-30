import { test } from "node:test";
import assert from "node:assert/strict";
import { DOC_STATE_KEYS, createDocState, hasObjects, isPristine, objectsOn, sameSequenceAsBase } from "./doc-state.ts";
import type { DocState, PageState, SourceInfo } from "./doc-state.ts";
import { NO_FIELD_VALUES } from "./form-values.ts";
import { mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS } from "./scrubs.ts";
import { putParagraphEdit } from "./paragraph-edit-ops.ts";

const src: SourceInfo = { id: "src", name: "a.pdf", byteLength: 1000, pageCount: 3 };

/** 원본 쪽 하나(시험용) */
function sourcePage(id: string, source: string, sourceIndex: number): PageState {
  return { kind: "source", id, source, sourceIndex, rotation: 0 };
}

test("createDocState: 3쪽이면 order 길이 3, id 는 src:0..2, 변경 없음", () => {
  const s = createDocState(src);
  assert.equal(s.order.length, 3);
  assert.deepEqual(s.order, ["src:0", "src:1", "src:2"]);
  assert.deepEqual(s.pages["src:1"], { kind: "source", id: "src:1", source: "src", sourceIndex: 1, rotation: 0 });
  assert.equal(isPristine(s), true);
});

test("createDocState: base 는 원본 번호, 모든 쪽이 kind source·rotation 0, 차례도 바탕 그대로", () => {
  const s = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });
  assert.equal(s.base, "a");
  assert.deepEqual(Object.keys(s.sources), ["a"]);
  for (const id of s.order) {
    const page = s.pages[id];
    assert.equal(page?.kind, "source");
    assert.equal(page?.rotation, 0);
  }
  assert.equal(isPristine(s), true);
  assert.equal(sameSequenceAsBase(s), true);
});

test("isPristine: 순서를 바꾸면 거짓", () => {
  const s = createDocState(src);
  const swapped: DocState = { ...s, order: ["src:1", "src:0", "src:2"] };
  assert.equal(isPristine(swapped), false);
  assert.equal(sameSequenceAsBase(swapped), false);
});

test("isPristine: 쪽을 빼면 거짓", () => {
  const s = createDocState(src);
  const removed: DocState = { ...s, order: ["src:0", "src:2"] };
  assert.equal(isPristine(removed), false);
  assert.equal(sameSequenceAsBase(removed), false);
});

test("isPristine: 같은 내용을 새 객체로 만들어도 참(구조 판정)", () => {
  const s = createDocState(src);
  const copy: DocState = JSON.parse(JSON.stringify(s));
  assert.notEqual(copy, s);
  assert.equal(isPristine(copy), true);
  assert.equal(sameSequenceAsBase(copy), true);
});

test("isPristine: 원본이 둘이면 거짓", () => {
  const s = createDocState(src);
  const two: DocState = { ...s, sources: { ...s.sources, other: { ...src, id: "other" } } };
  assert.equal(isPristine(two), false);
  assert.equal(sameSequenceAsBase(two), false);
});

test("isPristine: 쪽의 sourceIndex·source 가 어긋나면 거짓", () => {
  const s = createDocState(src);
  const badIndex: DocState = { ...s, pages: { ...s.pages, "src:1": sourcePage("src:1", "src", 2) } };
  const badSource: DocState = { ...s, pages: { ...s.pages, "src:1": sourcePage("src:1", "x", 1) } };
  assert.equal(isPristine(badIndex), false);
  assert.equal(isPristine(badSource), false);
});

test("isPristine: 모르는 필드가 붙은 쪽은 변경 없음으로 보지 않는다", () => {
  const s = createDocState(src);
  const extra = { ...s.pages["src:0"], crop: [0, 0, 1, 1] } as unknown as PageState;
  const withExtra: DocState = { ...s, pages: { ...s.pages, "src:0": extra } };
  assert.equal(isPristine(withExtra), false);
});

test("isPristine: 회전이 0 이 아니면 거짓, 차례는 바탕 그대로", () => {
  const s = createDocState(src);
  const rotated: DocState = { ...s, pages: { ...s.pages, "src:2": { ...sourcePage("src:2", "src", 2), rotation: 180 } } };
  assert.equal(isPristine(rotated), false);
  assert.equal(sameSequenceAsBase(rotated), true);
});

test("isPristine: rotation 필드가 빠진 쪽(외부 데이터)은 거짓", () => {
  const s = createDocState(src);
  const noRotation = { kind: "source", id: "src:0", source: "src", sourceIndex: 0 } as unknown as PageState;
  assert.equal(isPristine({ ...s, pages: { ...s.pages, "src:0": noRotation } }), false);
});

test("isPristine: kind 가 source 가 아닌 쪽이 있으면 거짓", () => {
  const s = createDocState(src);
  const blank: PageState = { kind: "blank", id: "src:1", width: 100, height: 100, rotation: 0 };
  const withBlank: DocState = { ...s, pages: { ...s.pages, "src:1": blank } };
  assert.equal(isPristine(withBlank), false);
  assert.equal(sameSequenceAsBase(withBlank), false);
});

test("isPristine: base 가 sources 에 없으면 거짓", () => {
  const s = createDocState(src);
  assert.equal(isPristine({ ...s, base: "zz" }), false);
  assert.equal(sameSequenceAsBase({ ...s, base: "zz" }), false);
});

test("isPristine: order 에 없는 쪽이 pages 에 남아 있으면 거짓", () => {
  const s = createDocState(src);
  const stray: DocState = { ...s, pages: { ...s.pages, "src:9": sourcePage("src:9", "src", 9) } };
  assert.equal(isPristine(stray), false);
});

test("createDocState: 0쪽 원본도 변경 없음", () => {
  assert.equal(isPristine(createDocState({ ...src, pageCount: 0 })), true);
});

test("createDocState: 호출자가 인자를 나중에 고쳐도 상태가 오염되지 않는다", () => {
  const input = { ...src };
  const s = createDocState(input);
  (input as { name: string }).name = "changed.pdf";
  assert.equal(s.sources["src"]?.name, "a.pdf");
  assert.notEqual(s.sources["src"], input);
});

test("isPristine: sources 의 키와 SourceInfo.id 가 다르면 거짓", () => {
  const s = createDocState(src);
  const bad: DocState = { ...s, sources: { src: { ...src, id: "other" } } };
  assert.equal(isPristine(bad), false);
});

test("isPristine: page.id 가 order 의 id 와 다르면 거짓", () => {
  const s = createDocState(src);
  const bad: DocState = { ...s, pages: { ...s.pages, "src:1": sourcePage("src:9", "src", 1) } };
  assert.equal(isPristine(bad), false);
});

test("isPristine: order 에 중복 id 가 있으면 거짓", () => {
  const s = createDocState(src);
  const bad: DocState = { ...s, order: ["src:0", "src:1", "src:1"] };
  assert.equal(isPristine(bad), false);
  assert.equal(sameSequenceAsBase(bad), false);
});

test("isPristine: 모르는 최상위 필드가 붙은 상태는 변경 없음으로 보지 않는다", () => {
  const s = createDocState(src);
  const withExtra = { ...s, annotations: [] } as unknown as DocState;
  assert.equal(isPristine(withExtra), false);
});

test("DOC_STATE_KEYS: 키 12개(objects·layers·lineEdits·paragraphEdits·imageEdits·redactions·scrubs·fieldValues 포함), createDocState 는 빈 objects·layers·lineEdits·paragraphEdits·imageEdits·redactions, scrubs 는 NO_SCRUBS, fieldValues 는 NO_FIELD_VALUES", () => {
  assert.equal(Object.keys(DOC_STATE_KEYS).length, 12);
  assert.deepEqual(Object.keys(DOC_STATE_KEYS).sort(), ["base", "fieldValues", "imageEdits", "layers", "lineEdits", "objects", "order", "pages", "paragraphEdits", "redactions", "scrubs", "sources"]);
  // 내보낸 상수이고 isPristine 이 런타임에 읽으므로 얼려 둔다
  assert.equal(Object.isFrozen(DOC_STATE_KEYS), true);
  const s = createDocState(src);
  assert.deepEqual(s.objects, {});
  assert.deepEqual(s.layers, {});
  assert.deepEqual(s.lineEdits, {});
  assert.deepEqual(s.paragraphEdits, {});
  assert.deepEqual(s.imageEdits, {});
  assert.deepEqual(s.redactions, {});
  assert.equal(s.scrubs, NO_SCRUBS);
  assert.equal(s.fieldValues, NO_FIELD_VALUES);
  assert.equal(hasObjects(s), false);
  assert.deepEqual(objectsOn(s, "src:0"), []);
});

test("isPristine(5단계 B1): redactions 가 빠졌거나 표가 아니면 거짓(외부 데이터), 꼴이 깨진 영역은 적용된 것으로 본다", () => {
  const s = createDocState(src);
  const { redactions: _r, ...noRedactions } = s;
  assert.equal(isPristine(noRedactions as unknown as DocState), false);
  assert.equal(isPristine({ ...s, redactions: [] } as unknown as DocState), false);
  assert.equal(isPristine({ ...s, redactions: { "src:0": [{ id: 1 }] } } as unknown as DocState), false);
  assert.equal(isPristine({ ...s, redactions: { "src:0": "x" } } as unknown as DocState), false);
  const pending = { id: 1, rect: [0, 0, 10, 10], applied: false, origin: "drawn" } as const;
  assert.equal(isPristine({ ...s, redactions: { "src:0": [pending] } }), true, "적용 전 영역만이면 원본 그대로");
  assert.equal(isPristine({ ...s, redactions: { "src:0": [{ ...pending, applied: true }] } }), false);
});

test("isPristine: 모르는 키({ ...state, extra: 1 })가 있으면 거짓", () => {
  const s = createDocState(src);
  assert.equal(isPristine({ ...s, extra: 1 } as unknown as DocState), false);
});

test("isPristine: objects·layers 가 비어 있지 않거나 없으면 거짓", () => {
  const s = createDocState(src);
  const shape = { kind: "shape", shape: "rect", frame: { cx: 1, cy: 1, w: 1, h: 1, angle: 0 }, opacity: 1, stroke: null, strokeWidth: 1, fill: "#000000" } as const;
  assert.equal(isPristine({ ...s, objects: { o: shape }, layers: { "src:0": ["o"] } }), false);
  assert.equal(isPristine({ ...s, layers: { "src:0": [] } }), false);
  const { objects: _o, ...noObjects } = s;
  assert.equal(isPristine(noObjects as unknown as DocState), false);
});

test("isPristine(4단계 A): lineEdits 가 비어 있지 않거나 없으면 거짓", () => {
  const s = createDocState(src);
  const edit = { line: 0, print: "0000000000000000", text: "", verdict: { tags: ["erased"], erased: 3, overflow: false } } as const;
  assert.equal(isPristine({ ...s, lineEdits: { "src:0": [edit] } }), false);
  assert.equal(isPristine({ ...s, lineEdits: { "src:0": [] } }), false);
  const { lineEdits: _l, ...noLineEdits } = s;
  assert.equal(isPristine(noLineEdits as unknown as DocState), false);
  assert.equal(isPristine({ ...s, lineEdits: {} }), true);
});

test("isPristine: 바탕 원본 정보에 모르는 필드가 있으면 거짓", () => {
  const s = createDocState(src);
  const info = { ...s.sources["src"], password: "x" } as unknown as SourceInfo;
  const withExtra: DocState = { ...s, sources: { src: info } };
  assert.equal(isPristine(withExtra), false);
});

test("isPristine(5단계 B3 D13): scrubs 는 보지 않는다 — 적용 영역이 없으면 지우기를 켜도 원본 그대로, 적용 영역이 있으면 거짓 그대로", () => {
  const s = createDocState(src);
  const on = { ...s, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true, docInfo: true }, ["kim"], { found: ["src:0"], attachments: [] }, s.order) };
  assert.equal(isPristine(on), true);
  const pending = { id: 1, rect: [0, 0, 10, 10], applied: false, origin: "found" } as const;
  assert.equal(isPristine({ ...on, redactions: { "src:0": [pending] } }), true);
  assert.equal(isPristine({ ...on, redactions: { "src:0": [{ ...pending, applied: true }] } }), false);
});

test("isPristine(5단계 C): 채운 양식 칸 값이 있으면 거짓, 표가 빠진 외부 데이터도 거짓", () => {
  const s = createDocState(src);
  const entry = { value: { kind: "text", text: "x" }, pages: [0], sans: false } as const;
  assert.equal(isPristine({ ...s, fieldValues: { a: entry } }), false);
  assert.equal(isPristine({ ...s, fieldValues: NO_FIELD_VALUES }), true);
  const { fieldValues: _omit, ...without } = s;
  assert.equal(isPristine(without as unknown as DocState), false);
});

test("isPristine(5단계 D): 문단 편집이 있으면 거짓, 표가 빠진 외부 데이터도 거짓", () => {
  const base = createDocState(src);
  assert.equal(isPristine(base), true);
  const P = "0123456789abcdef";
  assert.equal(isPristine(putParagraphEdit(base, "src:0", { lines: [0, 1], prints: [P, P], text: "가", verdict: { lines: 1, grown: 0, overlap: false } })), false);
  const { paragraphEdits: _gone, ...rest } = base;
  assert.equal(isPristine(rest as unknown as DocState), false);
});
