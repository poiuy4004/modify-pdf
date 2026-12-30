import { test } from "node:test";
import assert from "node:assert/strict";
import type { Matrix } from "../core/coords.ts";
import { createDocState } from "../core/doc-state.ts";
import { putLineEdit, type LineEdit, type LineTag } from "../core/line-edits.ts";
import type { LineInfo } from "../core/line-info.ts";
import { LINE_TEXT, morePagesText } from "../app/line-text.ts";
import { editSummary, editedLines, editingRect, firstEditedLine, infoButtonRect, lineMarks, markPaths, markStrokes, overMarks, svgMark, svgRect, tipGeometry, tipLabel, tipLines } from "./line-marks.ts";
import { lineRect } from "./line-hit.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";
import { putParagraphEdit } from "../core/paragraph-edit-ops.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";

const line = (n: number, tags: readonly LineTag[] | null, erased = 0, overflow = false): LineInfo => lineInfoOf({
  line: n, print: "0".repeat(16), text: `줄${n}`, box: [10, 10 * n, 100, 10 * n + 11], order: n, block: null, size: 10, fontName: "F",
  verdict: tags === null ? null : { tags, erased, overflow }, overAnnots: false,
});

test("갈래가 있는 편집만 표시선이 있다", () => {
  const marks = lineMarks([line(0, null), line(1, []), line(2, ["erased"], 2), line(3, ["shifted"]), line(4, ["erased", "shifted"], 1, true)]);
  assert.deepEqual(marks.map((m) => [m.line, m.styles]), [[2, ["dotted"]], [3, ["dashed"]], [4, ["dashed", "dotted"]]]);
});

test("표시의 이름은 갈래 문구를 잇는다", () => {
  const [m] = lineMarks([line(4, ["erased", "shifted"], 1, true)]);
  assert.equal(m!.label, "1자를 지웠습니다. 글자 자리가 원래 조판과 조금 다를 수 있습니다. 줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요");
});

test("편집이 있는 줄은 갈래가 없어도 [원래대로] 의 대상이다", () => {
  assert.deepEqual(editedLines([line(0, null), line(1, []), line(2, ["erased"], 2)]).map((l) => l.line), [1, 2]);
});

test("표시선의 상자는 줄 정보의 상자 그대로다(줄 전부를 지운 줄은 원본 상자)", () => {
  const erasedAll: LineInfo = { ...line(5, ["erased"], 4), text: "" };
  assert.deepEqual(lineMarks([erasedAll])[0]!.box, erasedAll.box);
});

// 돌리지 않은 쪽: 높이 100 의 쪽, y 를 뒤집는다
const FLAT: Matrix = [1, 0, 0, -1, 0, 100];
// 90° 돌린 쪽(사용자 x → 화면 y, 사용자 y → 화면 x)
const TURNED: Matrix = [0, 1, 1, 0, 0, 0];

test("표시선은 줄 상자의 아래 변에서 바깥으로 — 둘이면 위 파선, 아래 점선(2px 간격)", () => {
  assert.deepEqual(markStrokes(FLAT, [10, 20, 50, 30], ["dashed", "dotted"]), [
    { axis: "h", style: "dashed", left: 10, top: 80, width: 40, height: 2 },
    { axis: "h", style: "dotted", left: 10, top: 84, width: 40, height: 2 },
  ]);
});

test("돌린 쪽에서는 아래 변이 놓인 쪽(세로)으로 긋는다", () => {
  // 아래 변 (x, 20) 은 화면 x = 20 — 상자의 왼쪽 변이다
  assert.deepEqual(markStrokes(TURNED, [10, 20, 50, 30], ["dotted"]), [{ axis: "v", style: "dotted", left: 18, top: 10, width: 2, height: 40 }]);
  // 180°: 아래 변이 화면 위쪽
  const upside: Matrix = [-1, 0, 0, 1, 100, 0];
  assert.deepEqual(markStrokes(upside, [10, 20, 50, 30], ["dashed"]), [{ axis: "h", style: "dashed", left: 50, top: 18, width: 40, height: 2 }]);
});

// 배율 s 의 돌리지 않은 쪽
const flatAt = (s: number): Matrix => [s, 0, 0, -s, 0, 100 * s];

test("고친 줄 단추의 누름 띠는 자기 줄 원래 상자 안 아래쪽 — 높이 min(8px, 상자 높이의 1/3)(수정 1 I3)", () => {
  const g = tipGeometry(FLAT, [10, 20, 50, 30]);
  // 단추는 줄 상자(높이 10px)를 가운데 기준 최소 12px 로 넓힌 것(lineRect) — 포커스 테두리 자리
  assert.deepEqual(g.button, { left: 10, top: 69, width: 40, height: 12 });
  // 원래 상자 [70, 80] 의 아래 10/3px: 단추 기준 top = 80 − 10/3 − 69
  assert.equal(g.strip.left, 0);
  assert.equal(g.strip.width, 40);
  assert.ok(Math.abs(g.strip.height - 10 / 3) < 1e-9);
  assert.ok(Math.abs(g.strip.top - (11 - 10 / 3)) < 1e-9);
  // 큰 줄은 8px 로 그친다
  assert.equal(tipGeometry(FLAT, [10, 20, 50, 60]).strip.height, 8);
});

test("배율 1·0.5·0.25 에서 띠가 이웃 줄(12pt 간격, 높이 11pt)을 덮지 않는다", () => {
  for (const s of [1, 0.5, 0.25]) {
    const m = flatAt(s);
    const upper: LineInfo["box"] = [10, 32, 100, 43], lower: LineInfo["box"] = [10, 20, 100, 31];
    const g = tipGeometry(m, upper);
    const top = g.button.top + g.strip.top, bottom = top + g.strip.height;
    const own = { top: (100 - 43) * s, bottom: (100 - 32) * s };
    const below = { top: (100 - 31) * s };
    assert.ok(top >= own.top - 1e-9 && bottom <= own.bottom + 1e-9, `배율 ${s}: 띠가 자기 상자 안`);
    assert.ok(bottom <= below.top + 1e-9, `배율 ${s}: 아래 줄 위로 넘지 않음`);
    assert.ok(g.strip.height > 0);
    void lower;
  }
});

test("돌린 쪽의 띠는 아래 변이 놓인 쪽(세로) 안쪽", () => {
  // TURNED: 상자 [10,20,50,30] → 화면 x 20..30, y 10..50. 아래 변은 x = 20(왼쪽)
  const g = tipGeometry(TURNED, [10, 20, 50, 30]);
  const left = g.button.left + g.strip.left;
  assert.ok(Math.abs(left - 20) < 1e-9);
  assert.ok(Math.abs(g.strip.width - 10 / 3) < 1e-9);
  assert.equal(g.button.top + g.strip.top, 10);
  assert.equal(g.strip.height, 40);
});

test("형광펜·밑줄 개체의 사각 영역이 줄 상자와 겹치는가(쪽 공간 = PDF 좌표 − 보이는 상자 원점)", () => {
  // 원점 (5, 5): 줄 상자 [10,20,50,30] 은 쪽 공간 [5,15,45,25]
  const quad = (x0: number, y0: number, x1: number, y1: number) => [x0, y1, x1, y1, x0, y0, x1, y0];
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], [quad(40, 20, 60, 24)]), true);
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], [quad(46, 20, 60, 24)]), false);
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], [[...quad(0, 0, 1, 1), ...quad(10, 24, 12, 40)]]), true);
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], []), false);
  // 변만 닿으면 겹침이 아니다(줄 상자 쪽 공간 x 5..45 — 사각 영역이 x 45 에서 시작)
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], [quad(45, 20, 60, 24)]), false);
  assert.equal(overMarks([10, 20, 50, 30], [5, 5], [quad(0, 25, 60, 40)]), false);
});

test("상자의 문구: 갈래 문구(없으면 그대로 안내), 자리가 달라진 줄에 주석·표시가 겹치면 그 안내", () => {
  assert.deepEqual(tipLines(line(1, []), false), [LINE_TEXT.keptNote]);
  assert.deepEqual(tipLines({ ...line(1, []), overAnnots: true }, true), [LINE_TEXT.keptNote]);
  assert.deepEqual(tipLines(line(2, ["erased"], 2), false), ["2자를 지웠습니다"]);
  assert.deepEqual(tipLines({ ...line(2, ["erased"], 2), overAnnots: true }, false), ["2자를 지웠습니다", LINE_TEXT.annotNote]);
  assert.deepEqual(tipLines(line(3, ["shifted"]), true), ["글자 자리가 원래 조판과 조금 다를 수 있습니다", LINE_TEXT.annotNote]);
  // 갈래가 없으면(그대로) 넘침 문구만 있어도 안내를 붙이지 않는다 — 글자 자리가 원본과 같다
  assert.deepEqual(tipLines({ ...line(4, [], 0, true), overAnnots: true }, true), ["줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요"]);
});

test("고친 줄 단추의 이름", () => {
  assert.equal(tipLabel(line(1, [])), "고친 줄: 줄1");
  assert.equal(tipLabel(line(2, ["erased"], 2)), "고친 줄: 줄2. 2자를 지웠습니다");
  assert.equal(tipLabel({ ...line(3, ["erased"], 3), text: "" }), `고친 줄: ${LINE_TEXT.emptyLine}. 3자를 지웠습니다`);
});

const doc = (pageCount: number) => createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount });
const lineEdit = (line: number, tags: LineEdit["verdict"]["tags"]): LineEdit =>
  ({ line, print: line.toString(16).padStart(16, "0"), text: "x", verdict: { tags, erased: tags.includes("erased") ? 1 : 0, overflow: false } });

test("속성 패널의 글 편집 요약: 문서 상태에서 바로 센다(갈래 수의 합이 총수를 넘을 수 있다), 쪽은 지금 차례로", () => {
  let s = doc(3);
  assert.equal(editSummary(s), null);
  s = putLineEdit(s, "a:2", lineEdit(1, ["erased", "shifted"]));
  s = putLineEdit(s, "a:0", lineEdit(4, []));
  s = putLineEdit(s, "a:0", lineEdit(6, ["shifted"]));
  const sum = editSummary(s)!;
  assert.deepEqual(sum.lines, ["글 3곳을 고쳤습니다", "그 가운데 자리 달라짐 2곳, 지움 1곳"]);
  assert.deepEqual(sum.pages, [{ page: "a:0", index: 0, count: 2 }, { page: "a:2", index: 2, count: 1 }]);
  assert.equal(sum.more, 0);
  // 쪽을 옮기면 목록도 새 차례를 따른다
  const moved = { ...s, order: ["a:2", "a:1", "a:0"] };
  assert.deepEqual(editSummary(moved)!.pages.map((p) => [p.page, p.index]), [["a:2", 0], ["a:0", 2]]);
});

test("쪽이 20개를 넘으면 앞 20개와 나머지 쪽 수", () => {
  let s = doc(25);
  for (let i = 0; i < 25; i++) s = putLineEdit(s, `a:${i}`, lineEdit(0, []));
  const sum = editSummary(s)!;
  assert.equal(sum.pages.length, 20);
  assert.equal(sum.pages[19]!.index, 19);
  assert.equal(sum.more, 5);
  assert.equal(morePagesText(sum.more), "외 5쪽");
});

test("줄 층의 [i] 단추는 줄 단추 안 오른쪽 끝(밖으로 넘치지 않게), 최대 16px(수정 1)", () => {
  assert.deepEqual(infoButtonRect({ left: 10, top: 69, width: 40, height: 12 }), { left: 38, top: 69, width: 12, height: 12 });
  assert.deepEqual(infoButtonRect({ left: 10, top: 60, width: 100, height: 30 }), { left: 94, top: 67, width: 16, height: 16 });
  assert.deepEqual(infoButtonRect({ left: 10, top: 60, width: 12, height: 30 }), { left: 10, top: 69, width: 12, height: 12 });
});

test("속성 패널에서 누르면 갈 줄: 그 쪽의 첫 고친 줄(읽는 차례)", () => {
  const a = { ...line(1, []), order: 5 }, b = { ...line(7, ["erased"], 1), order: 2 };
  assert.equal(firstEditedLine([line(0, null), a, b])?.line, 7);
  assert.equal(firstEditedLine([line(0, null)]), null);
});

test("bold 는 solid, 셋 다면 dashed·dotted·solid 차례 — 이름은 판정 문구 그대로(굵게 문구가 들어간다) (4단계 B 과제 10, D23)", () => {
  const marks = lineMarks([line(1, ["bold"]), line(2, ["erased", "shifted", "bold"], 1)]);
  assert.deepEqual(marks.map((m) => m.styles), [["solid"], ["dashed", "dotted", "solid"]]);
  assert.equal(marks[0]!.label, "굵게는 획을 더해 표현했습니다");
});

test("표시선·고치는 줄 강조는 잉크 상자(결합 점 등 전진폭 밖 잉크까지)를 따른다 — 4단계 B 과제 12b", () => {
  const l = lineInfoOf({ line: 1, box: [10, 10, 100, 21], ink: [5, 8, 100, 25], verdict: { tags: ["erased"], erased: 1, overflow: false } });
  assert.deepEqual(lineMarks([l])[0]!.box, [5, 8, 100, 25]);
  const m: Matrix = [1, 0, 0, -1, 0, 100];
  assert.deepEqual(editingRect(m, l), lineRect(m, [5, 8, 100, 25]));
});

// ---- 4단계 C 과제 12: 새 글자의 표시선(D13 — 이중선·점-파선·물결) ----
const fontLine = (n: number, tags: readonly LineTag[], added = 3, fontName = "본고딕 보통"): LineInfo => lineInfoOf({
  line: n, text: `줄${n}`, box: [10, 10 * n, 100, 10 * n + 11], order: n, verdict: { tags, erased: 0, overflow: false, added, fontName },
});

test("새 글자 갈래: imported = 이중선, same-name = 점-파선, fallback = 물결 — 줄 상자 쪽에서 바깥으로 D13 차례(기존 셋 다음)", () => {
  const marks = lineMarks([fontLine(1, ["shifted", "imported"]), fontLine(2, ["same-name"]), fontLine(3, ["fallback", "erased", "bold"])]);
  assert.deepEqual(marks.map((m) => m.styles), [["dashed", "double"], ["dash-dot"], ["dotted", "solid", "wavy"]]);
});

test("새 글자 갈래만 있는 줄도 표시선과 단추 이름(D12 문구)을 갖는다", () => {
  const [m] = lineMarks([fontLine(1, ["imported"], 2, "나눔명조")]);
  assert.equal(m!.label, "2자를 ‘나눔명조’ 글꼴 파일에서 넣었습니다");
  assert.deepEqual(tipLines(fontLine(2, ["same-name"]), false), ["3자를 같은 이름의 글꼴 파일(‘본고딕 보통’)로 넣었습니다"]);
  assert.deepEqual(tipLines(fontLine(3, ["fallback"], 1), false), ["1자를 다른 글꼴(‘본고딕 보통’)로 넣었습니다"]);
  assert.equal(tipLabel(fontLine(4, ["shifted", "imported"], 1)), "고친 줄: 줄4. 글자 자리가 원래 조판과 조금 다를 수 있습니다. 1자를 ‘본고딕 보통’ 글꼴 파일에서 넣었습니다");
});

test("새 셋의 두께(이중선 3px = 1px 두 줄 + 1px 틈, 점-파선 2px, 물결 4px)를 2px 간격으로 바깥에 쌓는다", () => {
  assert.deepEqual(markStrokes(FLAT, [10, 20, 50, 30], ["dashed", "double", "wavy"]), [
    { axis: "h", style: "dashed", left: 10, top: 80, width: 40, height: 2 },
    { axis: "h", style: "double", left: 10, top: 84, width: 40, height: 3 },
    { axis: "h", style: "wavy", left: 10, top: 89, width: 40, height: 4 },
  ]);
  assert.deepEqual(markStrokes(FLAT, [10, 20, 50, 30], ["solid", "dash-dot"]), [
    { axis: "h", style: "solid", left: 10, top: 80, width: 40, height: 2 },
    { axis: "h", style: "dash-dot", left: 10, top: 84, width: 40, height: 2 },
  ]);
});

test("돌린 쪽에서도 새 셋은 아래 변이 놓인 쪽에서 바깥으로 두께만큼 쌓인다(90°: 왼쪽으로, 180°: 위로)", () => {
  assert.deepEqual(markStrokes(TURNED, [10, 20, 50, 30], ["dotted", "wavy"]), [
    { axis: "v", style: "dotted", left: 18, top: 10, width: 2, height: 40 },
    { axis: "v", style: "wavy", left: 12, top: 10, width: 4, height: 40 },
  ]);
  const upside: Matrix = [-1, 0, 0, 1, 100, 0];
  assert.deepEqual(markStrokes(upside, [10, 20, 50, 30], ["double", "dash-dot"]), [
    { axis: "h", style: "double", left: 50, top: 17, width: 40, height: 3 },
    { axis: "h", style: "dash-dot", left: 50, top: 13, width: 40, height: 2 },
  ]);
  // 270°: 아래 변이 화면 오른쪽 — 오른쪽으로 쌓는다
  const right: Matrix = [0, -1, -1, 0, 100, 100];
  assert.deepEqual(markStrokes(right, [10, 20, 50, 30], ["dashed", "double"]), [
    { axis: "v", style: "dashed", left: 80, top: 50, width: 2, height: 40 },
    { axis: "v", style: "double", left: 84, top: 50, width: 3, height: 40 },
  ]);
});

test("SVG 선의 경로: 이중선 = 1px 두 줄(가운데 0.5·2.5), 점-파선 = 2px 한 줄과 점-파 간격, 물결 = 1px 곡선이 4px 안에서 길이 끝까지", () => {
  // 곧은 선(이중선·점-파선)은 화소 경계에 맞춰 그린다(crisp — 수정 1 m2), 물결은 매끄럽게
  assert.deepEqual(markPaths("double", 40), [{ d: "M0 0.5H40", width: 1, crisp: true }, { d: "M0 2.5H40", width: 1, crisp: true }]);
  assert.deepEqual(markPaths("dash-dot", 40), [{ d: "M0 1H40", width: 2, dash: "6 3 2 3", crisp: true }]);
  const [wave] = markPaths("wavy", 10);
  assert.equal(wave!.width, 1);
  assert.equal(wave!.crisp, false);
  assert.equal(wave!.d, "M0 2Q1.5 -1 3 2T6 2T9 2T12 2");
  assert.deepEqual(markPaths("wavy", 0), [{ d: "M0 2", width: 1, crisp: false }]);
  assert.deepEqual(markPaths("dashed", 40), [], "기존 셋은 CSS 테두리라 경로가 없다");
  assert.deepEqual((["dashed", "dotted", "solid", "double", "dash-dot", "wavy"] as const).map(svgMark), [false, false, false, true, true, true]);
});

// 과제 12 수정 1 m2: SVG 상자는 화소에 맞춘다 — 소수 px 이면 DPR 1 에서 이중선의 1px 두 줄이 번져 한 띠가 된다
test("m2 svgRect: 왼쪽·위를 반올림하고 오른쪽·아래 끝도 반올림해 폭·높이를 정한다. 쌓인 선 사이 간격(정수)은 그대로", () => {
  assert.deepEqual(svgRect({ axis: "h", style: "double", left: 10.4, top: 80.5, width: 40.3, height: 3 }), { left: 10, top: 81, width: 41, height: 3 });
  assert.deepEqual(svgRect({ axis: "v", style: "wavy", left: 12.6, top: 9.2, width: 4, height: 39.9 }), { left: 13, top: 9, width: 4, height: 40 });
  const m: Matrix = [1.37, 0, 0, -1.37, 0.3, 137.2];
  const [a, b] = markStrokes(m, [10, 20, 50, 30], ["double", "dash-dot"]).map(svgRect);
  assert.equal(b!.top - (a!.top + a!.height), 2, "이중선과 점-파선 사이 2px");
  assert.ok(Number.isInteger(a!.top) && Number.isInteger(a!.left));
});

test("tipLabel: 가린 고친 줄(5단계 B1 D25′)은 '고친 줄: 가린 줄' — 갈래 문구도 싣지 않는다", () => {
  assert.equal(tipLabel({ ...line(2, ["erased"], 2), text: "", block: "redacted" }), "고친 줄: 가린 줄");
});

test("tipLines: 가린 고친 줄(5단계 B1 D25′)은 갈래 문구·링크 안내 없이 '가린 줄' 한 줄 — tipLabel 과 같은 말", () => {
  const hidden = { ...line(2, ["erased"], 2), text: "", block: "redacted" as const, overAnnots: true };
  assert.deepEqual(tipLines(hidden, true), [LINE_TEXT.redactedLine]);
});

// 5단계 D 과제 15 — 문단 편집에 든 줄은 줄 표시 대신 문단 표시(조각의 ParagraphMarks), 속성 패널 요약에 문단 한 줄(D24)
test("lineMarks 는 paragraph 가 있는 줄을 내지 않는다(문단 표시가 대신한다)", () => {
  const marks = lineMarks([{ ...line(2, ["erased"], 2), paragraph: 2 }, line(3, ["shifted"]), { ...line(4, ["shifted"]), paragraph: 2 }]);
  assert.deepEqual(marks.map((m) => m.line), [3]);
});

const paragraphEdit = (lines: number[], over = false, fallback = false): ParagraphEdit => ({
  lines, prints: lines.map((n) => n.toString(16).padStart(16, "0")), text: "문단 글", verdict: { lines: lines.length, grown: 0, overlap: over },
  ...(fallback ? { font: { tag: "fallback", name: "대체" } as unknown as NonNullable<ParagraphEdit["font"]> } : {}),
});

test("editSummary: 문단 편집이 있으면 paragraphs 에 요약 한 줄, 문단 편집만 있어도 null 이 아니다, 없으면 paragraphs === \"\"", () => {
  let s = doc(3);
  s = putLineEdit(s, "a:0", lineEdit(4, ["shifted"]));
  assert.equal(editSummary(s)!.paragraphs, "");
  const only = putParagraphEdit(doc(3), "a:1", paragraphEdit([0, 1]));
  const sum = editSummary(only)!;
  assert.notEqual(sum, null);
  assert.equal(sum.paragraphs, "다시 흘린 문단 1개");
  assert.deepEqual(sum.lines, []);
  assert.deepEqual(sum.pages, []);
  const both = putParagraphEdit(putParagraphEdit(s, "a:1", paragraphEdit([0, 1], true)), "a:2", paragraphEdit([3, 4], false, true));
  assert.equal(editSummary(both)!.paragraphs, "다시 흘린 문단 2개 · 대체 글꼴로 찍은 문단 1개 · 겹침을 알고 적용한 문단 1개");
  assert.deepEqual(editSummary(both)!.lines, ["글 1곳을 고쳤습니다", "그 가운데 자리 달라짐 1곳"]);
});
