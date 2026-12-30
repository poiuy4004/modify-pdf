import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FONT_KEYS,
  INK_DEFAULTS,
  MARK_COLORS,
  NOTE_DEFAULT_COLOR,
  SHAPE_DEFAULTS,
  TEXT_DEFAULTS,
  isBoxed,
  isColor,
  isFrame,
  isPageObject,
  objectLabel,
} from "./objects.ts";
import type {
  ImageObject,
  InkObject,
  LineObject,
  MarkObject,
  NoteObject,
  PageObject,
  ShapeObject,
  TextObject,
} from "./objects.ts";

const FRAME = { cx: 100, cy: 200, w: 50, h: 30, angle: 0 };
const IMAGE: ImageObject = { kind: "image", frame: FRAME, opacity: 1, asset: "img-1" };
const TEXT: TextObject = {
  kind: "text",
  frame: FRAME,
  opacity: 1,
  text: "안녕",
  font: "sans-400",
  size: 12,
  color: "#000000",
  align: "left",
  lineHeight: 1.4,
};
const RECT: ShapeObject = { kind: "shape", shape: "rect", frame: FRAME, opacity: 0.5, stroke: "#000000", strokeWidth: 1.5, fill: null };
const ELLIPSE: ShapeObject = { ...RECT, shape: "ellipse", stroke: null, fill: "#ff0000" };
const LINE: LineObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 10, y: 10 }, opacity: 1, stroke: "#000000", strokeWidth: 2 };
const ARROW: LineObject = { ...LINE, arrow: true };
const INK: InkObject = { kind: "ink", frame: FRAME, opacity: 1, strokes: [[0, 0, 0.5, 0.5, 1, 1], [0.2, 0.8]], color: "#000000", width: 2 };
const HIGHLIGHT: MarkObject = { kind: "mark", style: "highlight", quads: [0, 10, 10, 10, 0, 0, 10, 0], color: "#ffeb3b" };
const NOTE: NoteObject = { kind: "note", at: { x: 5, y: 5 }, text: "메모 내용", color: "#ffd54f" };

const ALL: readonly PageObject[] = [IMAGE, TEXT, RECT, ELLIPSE, LINE, ARROW, INK, HIGHLIGHT, NOTE];

// ── 상수 ─────────────────────────────────────────────────

test("상수: FONT_KEYS 순서와 기본값", () => {
  assert.deepEqual(FONT_KEYS, ["sans-400", "sans-700", "serif-400", "serif-700", "pen-400"]);
  assert.equal(TEXT_DEFAULTS.size, 12);
  assert.equal(TEXT_DEFAULTS.color, "#000000");
  assert.equal(TEXT_DEFAULTS.align, "left");
  assert.equal(TEXT_DEFAULTS.lineHeight, 1.4);
  assert.ok(FONT_KEYS.includes(TEXT_DEFAULTS.font));
  assert.deepEqual(SHAPE_DEFAULTS, { stroke: "#000000", strokeWidth: 1.5, fill: null, opacity: 1 });
  assert.deepEqual(INK_DEFAULTS, { color: "#000000", width: 2, opacity: 1 });
  assert.deepEqual(MARK_COLORS, { highlight: "#ffeb3b", underline: "#e53935", strike: "#e53935" });
  assert.equal(NOTE_DEFAULT_COLOR, "#ffd54f");
});

// ── isColor·isFrame ──────────────────────────────────────

test("isColor: 소문자 #rrggbb 만 참", () => {
  assert.equal(isColor("#00ff7a"), true);
  for (const bad of ["#FFF", "#FFFFFF", "#fff", "00ff7a", "#00ff7", "#00ff7aa", "#gg0000", 0, null, undefined]) {
    assert.equal(isColor(bad), false, String(bad));
  }
});

test("isFrame: 유한수, w·h > 0, 0 ≤ angle < 360, 모르는 필드 없음", () => {
  assert.equal(isFrame(FRAME), true);
  assert.equal(isFrame({ ...FRAME, angle: 359.5 }), true);
  assert.equal(isFrame({ ...FRAME, w: 0 }), false);
  assert.equal(isFrame({ ...FRAME, h: -1 }), false);
  assert.equal(isFrame({ ...FRAME, angle: 360 }), false);
  assert.equal(isFrame({ ...FRAME, angle: -1 }), false);
  assert.equal(isFrame({ ...FRAME, cx: Number.NaN }), false);
  assert.equal(isFrame({ ...FRAME, cy: Infinity }), false);
  assert.equal(isFrame({ ...FRAME, extra: 1 }), false);
  assert.equal(isFrame({ cx: 1, cy: 1, w: 1, h: 1 }), false);
  assert.equal(isFrame(null), false);
  assert.equal(isFrame("frame"), false);
});

// ── isPageObject ─────────────────────────────────────────

test("isPageObject: 각 종류 정상 값은 참", () => {
  for (const o of ALL) assert.equal(isPageObject(o), true, JSON.stringify(o));
  // JSON 으로 오간 값도 참(구조 판정)
  for (const o of ALL) assert.equal(isPageObject(JSON.parse(JSON.stringify(o))), true);
});

test("isPageObject: frame.w = 0 은 거짓", () => {
  assert.equal(isPageObject({ ...IMAGE, frame: { ...FRAME, w: 0 } }), false);
  assert.equal(isPageObject({ ...TEXT, frame: { ...FRAME, w: 0 } }), false);
  assert.equal(isPageObject({ ...RECT, frame: { ...FRAME, w: 0 } }), false);
  assert.equal(isPageObject({ ...INK, frame: { ...FRAME, w: 0 } }), false);
});

test("isPageObject: 색 \"#FFF\" 는 거짓", () => {
  assert.equal(isPageObject({ ...TEXT, color: "#FFF" }), false);
  assert.equal(isPageObject({ ...RECT, stroke: "#FFF" }), false);
  assert.equal(isPageObject({ ...RECT, fill: "#FFF" }), false);
  assert.equal(isPageObject({ ...LINE, stroke: "#FFF" }), false);
  assert.equal(isPageObject({ ...INK, color: "#FFF" }), false);
  assert.equal(isPageObject({ ...HIGHLIGHT, color: "#FFF" }), false);
  assert.equal(isPageObject({ ...NOTE, color: "#FFF" }), false);
});

test("isPageObject: 모르는 필드가 있으면 거짓(종류마다)", () => {
  for (const o of ALL) assert.equal(isPageObject({ ...o, extra: 1 }), false, o.kind);
  // 다른 종류의 필드도 모르는 필드다
  assert.equal(isPageObject({ ...IMAGE, text: "x" }), false);
  // 안쪽 점에 모르는 필드
  assert.equal(isPageObject({ ...LINE, from: { x: 0, y: 0, z: 1 } }), false);
  assert.equal(isPageObject({ ...NOTE, at: { x: 0, y: 0, z: 1 } }), false);
});

test("isPageObject: 필드가 빠지면 거짓", () => {
  for (const o of ALL) {
    for (const key of Object.keys(o)) {
      if (key === "kind") continue;
      const copy: Record<string, unknown> = { ...o };
      delete copy[key];
      assert.equal(isPageObject(copy), false, `${o.kind} 에서 ${key} 를 뺌`);
    }
  }
});

test("isPageObject: quads.length % 8 !== 0 이면 거짓", () => {
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: [0, 1, 2, 3, 4, 5, 6] }), false);
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: [...HIGHLIGHT.quads, 1] }), false);
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: [] }), false);
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: [...HIGHLIGHT.quads, ...HIGHLIGHT.quads] }), true);
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: [0, 1, 2, 3, 4, 5, 6, Number.NaN] }), false);
});

test("isPageObject: 값의 범위·종류를 본다", () => {
  assert.equal(isPageObject({ ...IMAGE, opacity: 0 }), false);
  assert.equal(isPageObject({ ...IMAGE, opacity: 0.05 }), true);
  assert.equal(isPageObject({ ...IMAGE, opacity: 1.01 }), false);
  assert.equal(isPageObject({ ...IMAGE, asset: "" }), false);
  assert.equal(isPageObject({ ...TEXT, font: "comic-400" }), false);
  assert.equal(isPageObject({ ...TEXT, align: "justify" }), false);
  assert.equal(isPageObject({ ...TEXT, size: 3 }), false);
  assert.equal(isPageObject({ ...TEXT, size: 401 }), false);
  assert.equal(isPageObject({ ...TEXT, lineHeight: 0.7 }), false);
  assert.equal(isPageObject({ ...TEXT, lineHeight: 3.1 }), false);
  assert.equal(isPageObject({ ...TEXT, text: "" }), true);
  assert.equal(isPageObject({ ...TEXT, text: 1 }), false);
  assert.equal(isPageObject({ ...RECT, shape: "triangle" }), false);
  assert.equal(isPageObject({ ...RECT, strokeWidth: 0.1 }), false);
  assert.equal(isPageObject({ ...RECT, strokeWidth: 73 }), false);
  assert.equal(isPageObject({ ...LINE, arrow: "yes" }), false);
  assert.equal(isPageObject({ ...LINE, stroke: null }), false);
  assert.equal(isPageObject({ ...LINE, to: { x: Infinity, y: 0 } }), false);
  assert.equal(isPageObject({ ...INK, strokes: [] }), false);
  assert.equal(isPageObject({ ...INK, strokes: [[0, 0, 1]] }), false);
  assert.equal(isPageObject({ ...INK, strokes: [[]] }), false);
  assert.equal(isPageObject({ ...INK, strokes: [[0, 1.5]] }), false);
  assert.equal(isPageObject({ ...INK, width: 0 }), false);
  assert.equal(isPageObject({ ...HIGHLIGHT, style: "squiggly" }), false);
  assert.equal(isPageObject({ ...NOTE, at: { x: 1 } }), false);
  assert.equal(isPageObject({ ...NOTE, kind: "sticker" }), false);
  assert.equal(isPageObject(null), false);
  assert.equal(isPageObject([]), false);
  assert.equal(isPageObject("image"), false);
});

// ── objectLabel ──────────────────────────────────────────

test("objectLabel: 종류별 이름", () => {
  assert.equal(objectLabel(IMAGE), "이미지");
  assert.equal(objectLabel(RECT), "사각형");
  assert.equal(objectLabel(ELLIPSE), "타원");
  assert.equal(objectLabel(LINE), "선");
  assert.equal(objectLabel(ARROW), "화살표");
  assert.equal(objectLabel(INK), "그린 선");
  assert.equal(objectLabel(HIGHLIGHT), "형광펜");
  assert.equal(objectLabel({ ...HIGHLIGHT, style: "underline" }), "밑줄");
  assert.equal(objectLabel({ ...HIGHLIGHT, style: "strike" }), "취소선");
  assert.equal(objectLabel(TEXT), "텍스트 상자: 안녕");
  assert.equal(objectLabel(NOTE), "메모: 메모 내용");
});

test("서명 표시(과제 17 수정 1회차): image·text·ink 는 signature: true 를 선택 필드로 받고, 다른 값·다른 종류·모르는 필드는 거절", () => {
  for (const o of [IMAGE, TEXT, INK]) {
    assert.equal(isPageObject({ ...o, signature: true }), true, `${o.kind} 서명`);
    assert.equal(isPageObject(JSON.parse(JSON.stringify({ ...o, signature: true }))), true, "클립보드·postMessage 를 거친 값");
    assert.equal(isPageObject({ ...o, signature: false }), false, "true 뿐");
    assert.equal(isPageObject({ ...o, signature: undefined }), false, "undefined 인 자기 필드도 거절");
    assert.equal(isPageObject({ ...o, signed: true }), false, "모르는 필드");
  }
  assert.equal(isPageObject({ ...RECT, signature: true }), false, "도형은 서명 표시가 없다");
  assert.equal(isPageObject({ ...NOTE, signature: true }), false);
  const { asset: _asset, ...noAsset } = IMAGE;
  assert.equal(isPageObject({ ...noAsset, signature: true }), false, "선택 필드가 있어도 꼭 있어야 할 필드는 있어야 한다");
});

test("objectLabel: 서명 표시가 있으면 그린 서명·글자 서명·그림 서명", () => {
  assert.equal(objectLabel({ ...INK, signature: true }), "그린 서명");
  assert.equal(objectLabel({ ...TEXT, signature: true }), "글자 서명: 안녕");
  assert.equal(objectLabel({ ...IMAGE, signature: true }), "그림 서명");
});

test("objectLabel: 21자 글은 앞 20자 + …", () => {
  const t = { ...TEXT, text: "가나다라마바사아자차카타파하가나다라마바사" };
  assert.equal(objectLabel(t), "텍스트 상자: 가나다라마바사아자차카타파하가나다라마바…");
  // 정확히 20자면 그대로
  assert.equal(objectLabel({ ...TEXT, text: "가나다라마바사아자차카타파하가나다라마바" }), "텍스트 상자: 가나다라마바사아자차카타파하가나다라마바");
});

test("objectLabel: 결합 문자 \"é\"(e + U+0301)는 한 글자로 센다", () => {
  const e = "é";
  const text = e.repeat(20);
  assert.equal(objectLabel({ ...TEXT, text }), `텍스트 상자: ${text}`);
  assert.equal(objectLabel({ ...TEXT, text: e.repeat(21) }), `텍스트 상자: ${text}…`);
});

test("objectLabel: 줄바꿈은 공백, 앞뒤 공백은 뺀다, 빈 글은 (빈 글)", () => {
  assert.equal(objectLabel({ ...TEXT, text: "  첫 줄\n둘째 줄\r\n셋  " }), "텍스트 상자: 첫 줄 둘째 줄 셋");
  assert.equal(objectLabel({ ...TEXT, text: "" }), "텍스트 상자: (빈 글)");
  assert.equal(objectLabel({ ...TEXT, text: " \n " }), "텍스트 상자: (빈 글)");
  assert.equal(objectLabel({ ...NOTE, text: "" }), "메모: (빈 글)");
});

// ── isBoxed ──────────────────────────────────────────────

test("isPageObject: 구멍 난 배열(빈 칸)은 거짓", () => {
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: new Array(8) }), false);
  const holeyQuads = [0, 1, 2, 3, 4, 5, 6, 7];
  delete holeyQuads[3];
  assert.equal(isPageObject({ ...HIGHLIGHT, quads: holeyQuads }), false);
  assert.equal(isPageObject({ ...INK, strokes: [new Array(4)] }), false);
  const holeyStroke = [0, 0, 1, 1];
  delete holeyStroke[2];
  assert.equal(isPageObject({ ...INK, strokes: [holeyStroke] }), false);
  // 획 목록 자체에 빈 칸
  const holeyStrokes: number[][] = [[0, 0], [1, 1]];
  delete holeyStrokes[1];
  assert.equal(isPageObject({ ...INK, strokes: holeyStrokes }), false);
  assert.equal(isPageObject({ ...INK, strokes: new Array(2) }), false);
  // structuredClone 은 빈 칸을 보존한다 — 그래도 거짓
  assert.equal(isPageObject(structuredClone({ ...HIGHLIGHT, quads: new Array(8) })), false);
});

test("isPageObject: 선·채움이 모두 없는 도형은 거짓(보이지 않는 개체)", () => {
  assert.equal(isPageObject({ ...RECT, stroke: null, fill: null }), false);
  assert.equal(isPageObject({ ...ELLIPSE, stroke: null, fill: null }), false);
  assert.equal(isPageObject({ ...RECT, stroke: null, fill: "#00ff00" }), true);
  assert.equal(isPageObject({ ...RECT, stroke: "#00ff00", fill: null }), true);
});

test("isPageObject: 두 끝점이 같은 선·화살표(길이 0)는 거짓", () => {
  assert.equal(isPageObject({ ...LINE, to: { x: 0, y: 0 } }), false);
  assert.equal(isPageObject({ ...ARROW, from: { x: 3, y: 4 }, to: { x: 3, y: 4 } }), false);
  assert.equal(isPageObject({ ...LINE, to: { x: 0, y: 0.001 } }), true);
});

test("isBoxed: 이미지·텍스트·도형·그리기만 상자가 있다", () => {
  assert.deepEqual(
    ALL.map((o) => isBoxed(o)),
    [true, true, true, true, false, false, true, false, false],
  );
});

test("M4: 텍스트 상자 이름(화면 읽기)에서도 제어·방향 문자를 지우고 탭은 공백", () => {
  assert.equal(objectLabel({ ...TEXT, text: "보고서‮fdp.exe\u0000\t끝" }), "텍스트 상자: 보고서fdp.exe 끝");
});
