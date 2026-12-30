import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import type { DocState, PageState } from "./doc-state.ts";
import { FALLBACK_GEOMETRY } from "./page-layout.ts";
import { contentKey } from "./content-key.ts";
import { NO_FIELD_VALUES } from "./form-values.ts";
import { mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS } from "./scrubs.ts";
import { addRedaction, markApplied } from "./redactions.ts";
import { addObject } from "./object-ops.ts";
import type { ShapeObject } from "./objects.ts";
import { isPreviewTextKey, previewKey, previewKeyOfText, previewKeyParts, previewTextKey, redactedView, sameViewPage, sourceTextKey, textKey, viewPages, visibleSizePt, type ViewPage } from "./view-pages.ts";

const A: readonly PageGeometry[] = [
  { box: [0, 0, 300, 400], rotation: 0, userUnit: 1 },
  { box: [0, 0, 400, 300], rotation: 90, userUnit: 1 },
];
const geometryOf = (source: string, index: number) => (source === "a" ? A[index] : undefined);

function state(order: string[], pages: PageState[]): DocState {
  return {
    base: "a",
    sources: { a: { id: "a", name: "a.pdf", byteLength: 1, pageCount: 2 } },
    pages: Object.fromEntries(pages.map((p) => [p.id, p])),
    order,
    objects: {},
    layers: {},
    lineEdits: {},
    paragraphEdits: {},
    imageEdits: {},
    redactions: {},
    scrubs: NO_SCRUBS,
    fieldValues: NO_FIELD_VALUES,
  };
}
const src = (i: number, rotation: 0 | 90 | 180 | 270 = 0): PageState => ({ kind: "source", id: `a:${i}`, source: "a", sourceIndex: i, rotation });

test("viewPages: 편집 순서대로, 그리는 회전 = 원본 회전 + 더한 회전, 크기는 원본의 box·userUnit 에 그 회전", () => {
  const out = viewPages(state(["a:1", "a:0"], [src(0, 90), src(1)]), geometryOf);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    id: "a:1",
    kind: "source",
    source: "a",
    sourceIndex: 1,
    drawRotation: 90,
    rotation: 0,
    geometry: { box: [0, 0, 400, 300], userUnit: 1, rotation: 90 },
    content: "",
  });
  assert.equal(out[1]?.id, "a:0");
  assert.equal(out[1]?.drawRotation, 90);
  assert.equal(out[1]?.geometry.rotation, 90);
  assert.deepEqual(out[1]?.geometry.box, [0, 0, 300, 400]);
});

test("viewPages: 원본 회전 90 에 270 을 더하면 그리는 회전은 0", () => {
  const out = viewPages(state(["a:1"], [src(1, 270)]), geometryOf);
  assert.equal(out[0]?.drawRotation, 0);
  assert.equal(out[0]?.geometry.rotation, 0);
});

test("viewPages: 빈 쪽은 kind blank·원본 없음·box [0,0,w,h]·userUnit 1·회전 = 더한 회전", () => {
  const blank: PageState = { kind: "blank", id: "blank-1", width: 300, height: 400, rotation: 90 };
  const [b] = viewPages(state(["blank-1"], [blank]), geometryOf);
  assert.deepEqual(b, {
    id: "blank-1",
    kind: "blank",
    source: null,
    sourceIndex: -1,
    drawRotation: 90,
    rotation: 90,
    geometry: { box: [0, 0, 300, 400], userUnit: 1, rotation: 90 },
    content: "",
  });
});

test("viewPages: 크기를 모르면 FALLBACK_GEOMETRY 의 box 에 그리는 회전 = 더한 회전", () => {
  const [p] = viewPages(state(["a:5"], [{ kind: "source", id: "a:5", source: "a", sourceIndex: 5, rotation: 180 }]), geometryOf);
  assert.equal(p?.drawRotation, 180);
  assert.deepEqual(p?.geometry, { box: FALLBACK_GEOMETRY.box, userUnit: FALLBACK_GEOMETRY.userUnit, rotation: 180 });
});

test("viewPages: order 에 있는데 pages 에 없는 쪽은 건너뛴다(깨진 상태가 화면을 내리지 않게)", () => {
  assert.deepEqual(viewPages(state(["a:0", "없음"], [src(0)]), geometryOf).map((p) => p.id), ["a:0"]);
});

const vp = (box: readonly [number, number, number, number], userUnit: number, rotation: 0 | 90 | 180 | 270): ViewPage => ({
  id: "x",
  kind: "source",
  source: "a",
  sourceIndex: 0,
  drawRotation: rotation,
  rotation: 0,
  geometry: { box, userUnit, rotation },
  content: "",
});

test("visibleSizePt: userUnit 과 회전을 반영한 보이는 크기", () => {
  assert.deepEqual(visibleSizePt(vp([0, 0, 300, 400], 2, 90)), { width: 800, height: 600 });
  assert.deepEqual(visibleSizePt(vp([0, 0, 300, 400], 2, 0)), { width: 600, height: 800 });
  assert.deepEqual(visibleSizePt(vp([10, 20, 310, 420], 1, 270)), { width: 400, height: 300 });
});

test("textKey: 원본 쪽은 원본 + 원본 쪽 번호(회전이 달라도 같다), 빈 쪽은 null", () => {
  const [p0, p1] = viewPages(state(["a:1", "a:0"], [src(0), src(1, 90)]), geometryOf);
  assert.equal(textKey(p0!), "a:1");
  assert.equal(textKey(p1!), "a:0");
  const [rotated] = viewPages(state(["a:1"], [src(1, 180)]), geometryOf);
  assert.equal(textKey(rotated!), "a:1");
  const [b] = viewPages(state(["blank-1"], [{ kind: "blank", id: "blank-1", width: 1, height: 1, rotation: 0 }]), geometryOf);
  assert.equal(textKey(b!), null);
});

test("sourceTextKey: 글자 캐시(page-text-cache)와 textKey 가 함께 쓰는 키 규칙 하나 — 원본 쪽의 textKey 와 같다", () => {
  const [p0, p1] = viewPages(state(["a:1", "a:0"], [src(0), src(1, 90)]), geometryOf);
  assert.equal(sourceTextKey("a", 1), textKey(p0!));
  assert.equal(sourceTextKey("a", 0), textKey(p1!));
  assert.notEqual(sourceTextKey("a", 10), sourceTextKey("a1", 0), "원본 번호와 쪽 번호가 붙어 겹치지 않는다");
});

// 3단계 과제 9: 쪽의 내용 판과 미리보기 열쇠
const rect = (cx: number): ShapeObject => ({ kind: "shape", shape: "rect", frame: { cx, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null });

test("viewPages: 개체 있는 쪽의 content 는 그 쪽 contentKey, 없는 쪽(빈 쪽 포함)은 \"\"", () => {
  const blank: PageState = { kind: "blank", id: "blank-1", width: 300, height: 400, rotation: 0 };
  let s = state(["a:0", "a:1", "blank-1"], [src(0), src(1), blank]);
  s = addObject(addObject(s, "a:0", "o1", rect(1)), "a:0", "o2", rect(2));
  s = addObject(s, "blank-1", "o3", rect(3));
  const [p0, p1, b] = viewPages(s, geometryOf);
  assert.equal(p0?.content, contentKey(s, "a:0"));
  assert.match(p0?.content ?? "", /^[0-9a-z]+\.[0-9a-z]+$/);
  assert.equal(p1?.content, "");
  assert.equal(b?.content, contentKey(s, "blank-1"));
  assert.notEqual(b?.content, "");
});

test("previewKey·previewTextKey: 쪽#더한 회전#내용 판, 글자 열쇠는 preview: 를 붙인다(과제 9 수정 1회차 C1)", () => {
  assert.equal(previewKey("p1", 90, "1.2"), "p1#90#1.2");
  assert.equal(previewTextKey("p1", 90, "1.2"), "preview:p1#90#1.2");
  assert.notEqual(previewKey("p1", 0, "1.2"), previewKey("p1", 90, "1.2"), "회전이 다르면 열쇠가 다르다");
});

test("previewKeyParts: 열쇠를 되읽는다(쪽 번호에 # 가 있어도), 꼴이 아니면 null", () => {
  assert.deepEqual(previewKeyParts(previewKey("doc-1:0", 270, "a.b")), { page: "doc-1:0", rotation: 270, content: "a.b" });
  assert.deepEqual(previewKeyParts(previewKey("x#y", 0, "1")), { page: "x#y", rotation: 0, content: "1" });
  assert.equal(previewKeyParts("p1#1.2"), null);
  assert.equal(previewKeyParts("p1#45#1"), null);
  assert.equal(previewKeyParts("#0#1"), null);
});

test("isPreviewTextKey·previewKeyOfText: 머리 글자를 한 곳에서", () => {
  assert.equal(isPreviewTextKey(previewTextKey("p", 0, "1")), true);
  assert.equal(isPreviewTextKey(sourceTextKey("a", 0)), false);
  assert.equal(previewKeyOfText(previewTextKey("p", 180, "1")), previewKey("p", 180, "1"));
  assert.equal(previewKeyOfText("a:0"), null);
});

test("viewPages: rotation 은 더한 회전(원본 회전은 빼고)", () => {
  const [p] = viewPages(state(["a:1"], [src(1, 180)]), geometryOf);
  assert.equal(p?.rotation, 180);
  assert.equal(p?.drawRotation, 270);
});

test("sameViewPage: 내용 판·더한 회전이 다르면 같지 않다(useViewPages 가 앞 객체를 다시 쓰지 않게 — 검토 M5)", () => {
  const a: ViewPage = { ...vp([0, 0, 1, 1], 1, 0), content: "1" };
  assert.equal(sameViewPage(a, { ...a }), true);
  assert.equal(sameViewPage(a, { ...a, content: "1.2" }), false);
  assert.equal(sameViewPage(a, { ...a, content: "" }), false);
  assert.equal(sameViewPage(a, { ...a, rotation: 90 }), false);
  assert.equal(sameViewPage(a, { ...a, drawRotation: 90 }), false);
});

test("textKey: content 가 있으면 미리보기 글자 열쇠(preview:p1#회전#1.2 꼴), 빈 쪽이라도", () => {
  const page: ViewPage = { ...vp([0, 0, 1, 1], 1, 0), id: "p1", rotation: 90, content: "1.2" };
  assert.equal(textKey(page), "preview:p1#90#1.2");
  const blank: ViewPage = { ...page, kind: "blank", source: null, sourceIndex: -1 };
  assert.equal(textKey(blank), "preview:p1#90#1.2");
  assert.equal(textKey({ ...page, content: "" }), "a:0", "개체가 없으면 원래 규칙");
});

test("redactedView·textKey(5단계 B1 과제 10): 적용된 가리기 영역이 있는 쪽(판에 \"_r\" 구간)은 가린 쪽이고, 글자 열쇠는 늘 그 판의 미리보기 글(원본 글이 아니다)", () => {
  const v: ViewPage = { id: "a:0", kind: "source", source: "a", sourceIndex: 0, drawRotation: 0, rotation: 0, geometry: { box: [0, 0, 1, 1], userUnit: 1, rotation: 0 }, content: "__i_r1.2.3.4.5" };
  assert.equal(redactedView(v), true);
  assert.equal(textKey(v), previewTextKey("a:0", 0, "__i_r1.2.3.4.5"));
  assert.equal(redactedView({ ...v, content: "1.2" }), false);
  assert.equal(redactedView({ ...v, content: "" }), false);
  assert.equal(redactedView({ ...v, content: "1_2_i3" }), false);
});

test("redactedView(5단계 B3 D25 ③): 지우기만 걸린 쪽(다섯째 꼴)도 가린 쪽이다", () => {
  const base = state(["a:0", "a:1"], [src(0), src(1)]);
  const added = addRedaction(base, "a:0", [10, 10, 50, 30])!;
  const applied = markApplied(added.state, { "a:0": [added.id] });
  const on: DocState = { ...applied, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true }, ["kim"], { found: ["a:1"], attachments: [] }, applied.order) };
  const pages = viewPages(on, geometryOf);
  const p1 = pages.find((p) => p.id === "a:1")!;
  assert.match(p1.content, /^__i_r_sf[0-9a-f]{16}$/);
  assert.equal(redactedView(p1), true);
  assert.equal(redactedView(viewPages({ ...on, scrubs: NO_SCRUBS }, geometryOf).find((p) => p.id === "a:1")!), false);
});
