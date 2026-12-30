import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey, objectPartOf } from "./content-key.ts";
import { DOC_STATE_KEYS, createDocState, isPristine, type DocState } from "./doc-state.ts";
import {
  LINE_TAGS, dropLineEdit, hasLineEdits, isLineEdit, isLineEditList, setLineEdits, lineEditablePage, lineEditSerial, lineEditsKept, lineEditsKey, lineEditsOn, putLineEdit, sameLineEdit, sameVerdict,
  tagCounts, toLineInput,
  type LineEdit,
} from "./line-edits.ts";
import { MAX_LINE_CHARS } from "./limits.ts";
import { sketchTargets } from "./object-drag.ts";
import { deletePages, insertBlank, subsetState } from "./page-ops.ts";
import { cleanLineText } from "./text-input.ts";

const base = (): DocState => createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
/** 줄 지문은 16진 16자(계획 D7) — 시험용으로 줄 번호를 채운 값 */
const printOf = (line: number): string => line.toString(16).padStart(16, "0");
const edit = (line: number, text: string, tags: LineEdit["verdict"]["tags"] = []): LineEdit =>
  ({ line, print: printOf(line), text, verdict: { tags, erased: tags.includes("erased") ? 1 : 0, overflow: false } });

test("새 상태는 글 편집이 없고 원본 그대로다", () => {
  const s = base();
  assert.deepEqual(s.lineEdits, {});
  assert.equal(hasLineEdits(s), false);
  assert.equal(isPristine(s), true);
  assert.equal(DOC_STATE_KEYS.lineEdits, true);
});

test("글 편집이 하나라도 있으면 원본 그대로가 아니다", () => {
  const s = putLineEdit(base(), "a:1", edit(4, "가나"));
  assert.equal(isPristine(s), false);
  assert.equal(hasLineEdits(s), true);
});

test("putLineEdit 은 줄 번호 차례로 두고 같은 줄은 바꾼다", () => {
  let s = putLineEdit(base(), "a:0", edit(7, "x"));
  s = putLineEdit(s, "a:0", edit(2, "y"));
  const again = edit(7, "z");
  s = putLineEdit(s, "a:0", again);
  assert.deepEqual(lineEditsOn(s, "a:0").map((e) => [e.line, e.text]), [[2, "y"], [7, "z"]]);
  assert.equal(lineEditsOn(s, "a:0")[1], again);
  assert.deepEqual(lineEditsOn(s, "a:1"), []);
});

test("putLineEdit 은 들어온 차례와 상관없이 줄 번호 오름차순으로 둔다", () => {
  let s = putLineEdit(base(), "a:0", edit(7, "x"));
  s = putLineEdit(s, "a:0", edit(2, "y"));
  s = putLineEdit(s, "a:0", edit(5, "z"));
  assert.deepEqual(lineEditsOn(s, "a:0").map((e) => e.line), [2, 5, 7]);
});

test("putLineEdit 은 입력 상태를 바꾸지 않는다", () => {
  const s0 = putLineEdit(base(), "a:0", edit(1, "x"));
  const json = JSON.stringify(s0);
  putLineEdit(s0, "a:0", edit(0, "y"));
  putLineEdit(s0, "a:1", edit(0, "y"));
  assert.equal(JSON.stringify(s0), json);
});

test("dropLineEdit 은 마지막 편집을 없애면 쪽 키도 없앤다", () => {
  const one = putLineEdit(base(), "a:0", edit(1, "x"));
  const none = dropLineEdit(one, "a:0", 1);
  assert.deepEqual(none.lineEdits, {});
  assert.equal(isPristine(none), true);
  assert.equal(dropLineEdit(none, "a:0", 1), none);
});

test("dropLineEdit 은 그 줄만 없애고 다른 줄·다른 쪽은 남긴다", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x"));
  s = putLineEdit(s, "a:0", edit(5, "y"));
  s = putLineEdit(s, "a:2", edit(0, "z"));
  const after = dropLineEdit(s, "a:0", 1);
  assert.deepEqual(lineEditsOn(after, "a:0").map((e) => e.line), [5]);
  assert.equal(after.lineEdits["a:2"], s.lineEdits["a:2"]);
  assert.equal(dropLineEdit(s, "a:0", 3), s);
});

test("없는 쪽·빈 쪽에는 넣지 않는다", () => {
  assert.throws(() => putLineEdit(base(), "zz:9", edit(0, "x")), RangeError);
  const withBlank = insertBlank(base(), "a:0", { width: 100, height: 100 }, "blank-1");
  assert.throws(() => putLineEdit(withBlank, "blank-1", edit(0, "x")), RangeError);
  // pages 에는 있으나 order 에 없는 쪽(불변식: 키는 order 에 있는 쪽)
  const notInOrder: DocState = { ...base(), order: ["a:1", "a:2"] };
  assert.throws(() => putLineEdit(notInOrder, "a:0", edit(0, "x")), RangeError);
});

test("내용 판: 글 편집만 있는 쪽은 _ 로 시작하고, 같은 객체는 같은 판이다", () => {
  const e = edit(3, "x");
  const s = putLineEdit(base(), "a:0", e);
  assert.equal(contentKey(base(), "a:0"), "");
  assert.equal(contentKey(s, "a:0"), `_${lineEditSerial(e)}`);
  assert.equal(contentKey(s, "a:1"), "");
  assert.equal(contentKey(putLineEdit(base(), "a:0", e), "a:0"), contentKey(s, "a:0"));
  assert.notEqual(contentKey(putLineEdit(base(), "a:0", edit(3, "x")), "a:0"), contentKey(s, "a:0"));
  assert.match(contentKey(s, "a:0"), /^[0-9a-z._]*$/);
});

test("lineEditsKey 는 일련번호를 . 로 잇는다", () => {
  const a = edit(1, "x"), b = edit(2, "y");
  assert.equal(lineEditsKey([]), "");
  assert.equal(lineEditsKey([a, b]), `${lineEditSerial(a)}.${lineEditSerial(b)}`);
  assert.equal(lineEditSerial(a), lineEditSerial(a));
  assert.notEqual(lineEditSerial(a), lineEditSerial(b));
});

test("objectPartOf 는 _ 앞만 돌려준다", () => {
  assert.equal(objectPartOf(""), "");
  assert.equal(objectPartOf("3.4"), "3.4");
  assert.equal(objectPartOf("3.4_9"), "3.4");
  assert.equal(objectPartOf("_9.a"), "");
});

test("sketchTargets 는 글 편집 부분을 개체 번호로 읽지 않는다", () => {
  assert.deepEqual(sketchTargets([], "_9"), []);
});

test("쪽을 지우거나 일부만 남기면 그 쪽의 글 편집만 따라간다", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x"));
  s = putLineEdit(s, "a:2", edit(5, "y"));
  assert.deepEqual(Object.keys(deletePages(s, ["a:0"]).lineEdits), ["a:2"]);
  assert.deepEqual(Object.keys(subsetState(s, ["a:0"]).lineEdits), ["a:0"]);
});

test("lineEditsKept: 빠지는 쪽이 없으면 같은 참조, 있으면 남는 쪽의 목록을 그대로 옮긴다", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x"));
  s = putLineEdit(s, "a:2", edit(5, "y"));
  assert.equal(lineEditsKept(s, () => true), s.lineEdits);
  const kept = lineEditsKept(s, (p) => p !== "a:0");
  assert.deepEqual(Object.keys(kept), ["a:2"]);
  assert.equal(kept["a:2"], s.lineEdits["a:2"]);
});

test("갈래 세기와 판정 비교", () => {
  let s = putLineEdit(base(), "a:0", edit(1, "x", ["erased", "shifted"]));
  s = putLineEdit(s, "a:1", edit(2, "y", ["shifted"]));
  s = putLineEdit(s, "a:1", edit(3, "z"));
  assert.deepEqual(tagCounts(s), { erased: 1, shifted: 2, bold: 0, imported: 0, "same-name": 0, fallback: 0 });
  assert.deepEqual(tagCounts(base()), { erased: 0, shifted: 0, bold: 0, imported: 0, "same-name": 0, fallback: 0 });
  assert.deepEqual([...LINE_TAGS].slice(0, 3), ["erased", "shifted", "bold"]);
  assert.equal(Object.isFrozen(LINE_TAGS), true);
  assert.equal(sameVerdict({ tags: ["shifted"], erased: 0, overflow: false }, { tags: ["shifted"], erased: 0, overflow: false }), true);
  assert.equal(
    sameVerdict({ tags: ["erased", "shifted"], erased: 1, overflow: false }, { tags: ["shifted", "erased"], erased: 1, overflow: false }),
    true,
  );
  assert.equal(sameVerdict({ tags: ["shifted"], erased: 0, overflow: false }, { tags: [], erased: 0, overflow: false }), false);
  assert.equal(sameVerdict({ tags: ["erased"], erased: 1, overflow: false }, { tags: ["erased"], erased: 2, overflow: false }), false);
  assert.equal(sameVerdict({ tags: [], erased: 0, overflow: false }, { tags: [], erased: 0, overflow: true }), false);
  // 모르는 갈래가 든 판정은 같다고 하지 않는다(양쪽이 같은 모르는 갈래여도)
  const bogus = { tags: ["bogus"] as unknown as LineEdit["verdict"]["tags"], erased: 0, overflow: false };
  assert.equal(sameVerdict(bogus, bogus), false);
  assert.equal(sameVerdict(bogus, { tags: [], erased: 0, overflow: false }), false);
});

test("isLineEdit 은 꼴이 어긋난 값을 거른다", () => {
  assert.equal(isLineEdit(edit(0, "")), true);
  assert.equal(isLineEdit(edit(2, "가나 다", ["erased", "shifted"])), true);
  assert.equal(isLineEdit({ ...edit(0, ""), line: -1 }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), line: 1.5 }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "a\nb" }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "a\u202eb" }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "x".repeat(MAX_LINE_CHARS + 1) }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), text: "x".repeat(MAX_LINE_CHARS) }), true);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: ["bogus"], erased: 0, overflow: false } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: ["erased", "erased"], erased: 1, overflow: false } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: [], erased: -1, overflow: false } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: [], erased: 0, overflow: "no" } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), verdict: { tags: [], erased: 0, overflow: false, extra: 1 } }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), print: 3 }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), print: "p0" }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), print: "0123456789ABCDEF" }), false);
  assert.equal(isLineEdit({ ...edit(0, ""), extra: 1 }), false);
  // 열거되지 않는 자기 필드가 있어도 모르는 열거 필드를 거른다(검토 Minor 1)
  const hidden: Record<string, unknown> = { print: printOf(0), text: "", verdict: { tags: [], erased: 0, overflow: false }, extra: 1 };
  Object.defineProperty(hidden, "line", { value: 0, enumerable: false });
  assert.equal(isLineEdit(hidden), false);
  const { text: _t, ...noText } = edit(0, "");
  assert.equal(isLineEdit(noText), false);
  assert.equal(isLineEdit(null), false);
  assert.equal(isLineEdit([]), false);
});

test("cleanLineText: 줄바꿈·탭은 공백 한 칸, 제어 문자는 빼고, 1000자에서 자른다", () => {
  assert.deepEqual(cleanLineText("가\r\n나\t다"), { text: "가 나 다", clipped: false });
  assert.deepEqual(cleanLineText("a\u0000b\u202ec"), { text: "abc", clipped: false });
  const long = cleanLineText("x".repeat(MAX_LINE_CHARS + 5));
  assert.equal(long.text.length, MAX_LINE_CHARS);
  assert.equal(long.clipped, true);
  // 글자(grapheme)를 쪼개지 않는 자리에서 자른다 — cleanBoxText 와 같은 셈
  const emoji = cleanLineText(`${"x".repeat(MAX_LINE_CHARS - 1)}👍`);
  assert.equal(emoji.text, "x".repeat(MAX_LINE_CHARS - 1));
  assert.equal(emoji.clipped, true);
  assert.equal(MAX_LINE_CHARS, 1000);
});

// ── 4단계 A 과제 11 수정 1: 고칠 수 있는 쪽·같은 편집 ──

test("lineEditablePage: 지금 차례의 원본 쪽만(빈 쪽·지운 쪽·없는 쪽·상태 없음은 null)", () => {
  const s = insertBlank(base(), "a:0", { width: 10, height: 10 }, "blank-1");
  assert.equal(lineEditablePage(s, "a:1")?.id, "a:1");
  assert.equal(lineEditablePage(s, "blank-1"), null);
  assert.equal(lineEditablePage(deletePages(s, ["a:2"]), "a:2"), null);
  assert.equal(lineEditablePage(s, "nope"), null);
  assert.equal(lineEditablePage(undefined, "a:1"), null);
  assert.throws(() => putLineEdit(s, "blank-1", edit(0, "x")), RangeError);
});

test("sameLineEdit: 줄·지문·글·판정(갈래는 집합)이 같으면 객체가 달라도 참", () => {
  assert.equal(sameLineEdit(edit(1, "가", ["erased", "shifted"]), edit(1, "가", ["shifted", "erased"])), true);
  assert.equal(sameLineEdit(edit(1, "가"), edit(1, "나")), false);
  assert.equal(sameLineEdit(edit(1, "가"), { ...edit(1, "가"), print: printOf(9) }), false);
  assert.equal(sameLineEdit(edit(1, "가"), edit(1, "가", ["shifted"])), false);
  assert.equal(sameLineEdit(edit(1, "가"), { ...edit(1, "가"), verdict: { tags: [], erased: 0, overflow: true } }), false);
});

test("서식이 실린 편집: 꼴 검사·같은 편집·갈래 셈(B)", () => {
  const base = { line: 0, print: "0123456789abcdef", text: "가나", verdict: { tags: ["bold"], erased: 0, overflow: false } } as const;
  assert.equal(isLineEdit({ ...base, format: { bold: true } }), true);
  assert.equal(isLineEdit({ ...base, format: {} }), false);
  assert.equal(isLineEdit({ ...base, text: "", format: { bold: true } }), false); // 줄 전부 지움에는 서식이 없다(D1)
  assert.equal(isLineEdit({ ...base, format: undefined }), false); // 키는 있는데 값이 없다 — 정규형 아님
  const a = { ...base, format: { bold: true } } as const, b = { ...base, format: { bold: true, scale: 2 } } as const;
  assert.equal(sameLineEdit(a, b), false);
  assert.equal(sameLineEdit(a, { ...a }), true);
  // 색만 다른 두 편집은 다르다 — 같다고 접히면 색 바꾸기가 이력 칸을 만들지 않는다(과제 1 검토 Minor 2)
  const red = { ...base, verdict: { tags: [], erased: 0, overflow: false }, format: { color: "#ff0000" } } as const;
  assert.equal(sameLineEdit(red, { ...red, format: { color: "#ff0001" } }), false);
});

test("tagCounts 는 bold 를 센다", () => {
  const s = putLineEdit(base(), "a:1", { ...edit(4, "w", ["bold"]), format: { bold: true } });
  assert.deepEqual(tagCounts(s), { erased: 0, shifted: 0, bold: 1, imported: 0, "same-name": 0, fallback: 0 });
});

test("toLineInput: 편집 값 → 엔진 입력(줄·지문·글, 서식은 있을 때만 — format: undefined 키를 만들지 않는다, 과제 1 Minor 5)", () => {
  const verdict = { tags: [], erased: 0, overflow: false } as const;
  const plain = toLineInput({ line: 2, print: "0123456789abcdef", text: "가", verdict } as LineEdit);
  assert.deepEqual(plain, { line: 2, print: "0123456789abcdef", text: "가" });
  assert.equal(Object.hasOwn(plain, "format"), false);
  assert.equal(Object.hasOwn(plain, "verdict"), false);
  const format = { color: "#ff0000", bold: true } as const;
  assert.deepEqual(toLineInput({ line: 2, print: "0123456789abcdef", text: "가", verdict, format } as LineEdit), { line: 2, print: "0123456789abcdef", text: "가", format });
});

test("setLineEdits: 그 쪽 목록을 통째로 갈아 끼우고, 빈 목록은 키를 뺀다(4단계 B 과제 8)", () => {
  let s = putLineEdit(base(), "a:0", edit(7, "x"));
  s = putLineEdit(s, "a:1", edit(1, "y"));
  const next = setLineEdits(s, "a:0", [edit(2, "p"), edit(5, "q")]);
  assert.deepEqual(lineEditsOn(next, "a:0").map((e) => [e.line, e.text]), [[2, "p"], [5, "q"]]);
  assert.equal(lineEditsOn(next, "a:1"), lineEditsOn(s, "a:1"), "다른 쪽은 그대로");
  const cleared = setLineEdits(next, "a:0", []);
  assert.equal(Object.hasOwn(cleared.lineEdits, "a:0"), false);
  assert.deepEqual(Object.keys(cleared.lineEdits), ["a:1"]);
});

test("setLineEdits: 같은 내용이면 같은 상태 객체, 같은 줄·같은 내용의 편집은 기존 객체를 다시 쓴다(일련번호 그대로)", () => {
  const s = putLineEdit(putLineEdit(base(), "a:0", edit(2, "p")), "a:0", edit(5, "q"));
  const [p, q] = lineEditsOn(s, "a:0");
  assert.equal(setLineEdits(s, "a:0", [edit(2, "p"), edit(5, "q")]), s);
  const empty = base();
  assert.equal(setLineEdits(empty, "a:0", []), empty);
  const next = setLineEdits(s, "a:0", [edit(2, "p"), edit(5, "r")]);
  assert.equal(lineEditsOn(next, "a:0")[0], p);
  assert.notEqual(lineEditsOn(next, "a:0")[1], q);
  assert.equal(lineEditSerial(lineEditsOn(next, "a:0")[0]!), lineEditSerial(p!));
});

test("setLineEdits: 꼴이 틀리면(편집 값·차례·중복·고칠 수 없는 쪽) RangeError", () => {
  const s = base();
  assert.throws(() => setLineEdits(s, "a:0", [edit(5, "q"), edit(2, "p")]), RangeError);
  assert.throws(() => setLineEdits(s, "a:0", [edit(2, "p"), edit(2, "q")]), RangeError);
  assert.throws(() => setLineEdits(s, "a:0", [{ ...edit(2, "p"), format: undefined } as unknown as LineEdit]), RangeError);
  assert.throws(() => setLineEdits(s, "a:0", [edit(2, "가\n나")]), RangeError);
  assert.throws(() => setLineEdits(s, "없는 쪽", [edit(2, "p")]), RangeError);
  assert.equal(isLineEditList([edit(1, "a"), edit(3, "b")]), true);
  assert.equal(isLineEditList([edit(3, "a"), edit(1, "b")]), false);
  assert.equal(isLineEditList("x"), false);
});

test("setLineEdits: 쪽당 선형(최종 검토 m2) — 편집 10,000개를 다시 넣어도 줄 번호 읽기가 편집 수에 비례한다", () => {
  let reads = 0;
  const counted = (e: LineEdit): LineEdit => new Proxy(e, { get: (t, k, r) => (k === "line" && reads++, Reflect.get(t, k, r)) });
  const n = 10_000;
  const first = Array.from({ length: n }, (_, i) => counted(edit(i, `글${i}`)));
  const s = setLineEdits(base(), "a:0", first);
  reads = 0;
  const again = setLineEdits(s, "a:0", Array.from({ length: n }, (_, i) => counted(edit(i, `글${i}`))));
  assert.equal(again, s, "같은 내용이면 같은 상태");
  assert.ok(reads <= 20 * n, `줄 번호 읽기 ${reads}회(예전에는 편집마다 지금 목록을 훑어 약 n²/2 = 5천만)`);
});

// ── 4단계 C 과제 4: 글꼴 선택·새 갈래 ──

const CHOICE = { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" } as const;
const withFont = (over: Partial<LineEdit> = {}, verdict: Partial<LineEdit["verdict"]> = {}): LineEdit =>
  ({ line: 1, print: printOf(1), text: "가나다", font: CHOICE, verdict: { tags: ["fallback"], erased: 0, overflow: false, added: 3, fontName: "본고딕 보통", ...verdict }, ...over });

test("LINE_TAGS 는 새 갈래 셋을 뒤에 더한다", () => {
  assert.deepEqual([...LINE_TAGS], ["erased", "shifted", "bold", "imported", "same-name", "fallback"]);
});

test("isLineEdit: font 는 선택 필드 — added > 0 이고 갈래에 font.tag 가 있을 때만", () => {
  assert.equal(isLineEdit(withFont()), true);
  assert.equal(isLineEdit(edit(1, "가나다")), true);
  assert.equal(isLineEdit(withFont({ font: { ...CHOICE, tag: "imported" } })), false, "tags 에 font.tag 가 없다");
  assert.equal(isLineEdit(withFont({}, { added: undefined, fontName: undefined })), false, "added 없이 font");
  assert.equal(isLineEdit(withFont({ font: { ...CHOICE, extra: 1 } as never })), false);
  assert.equal(isLineEdit(withFont({ font: { ...CHOICE, name: "" } })), false);
  assert.equal(isLineEdit({ ...withFont(), extra: 1 }), false);
});

test("isLineEdit: verdict 의 added·fontName 은 둘 다 있거나 둘 다 없고 added > 0 정수", () => {
  const v = (extra: object) => ({ ...withFont(), font: { ...CHOICE, name: "A" }, verdict: { tags: ["fallback"], erased: 0, overflow: false, ...extra } });
  assert.equal(isLineEdit(v({ added: 1, fontName: "A" })), true);
  assert.equal(isLineEdit(v({ added: 1 })), false);
  assert.equal(isLineEdit(v({ fontName: "A" })), false);
  assert.equal(isLineEdit(v({ added: 0, fontName: "A" })), false);
  assert.equal(isLineEdit(v({ added: 1.5, fontName: "A" })), false);
  assert.equal(isLineEdit(v({ added: -1, fontName: "A" })), false);
  assert.equal(isLineEdit(v({ added: 1, fontName: "" })), false);
  assert.equal(isLineEdit(v({ added: 1, fontName: 3 })), false);
  assert.equal(isLineEdit(v({ added: undefined, fontName: undefined })), false, "undefined 값 키");
});

test("sameLineEdit·sameVerdict 가 font·added·fontName 을 견준다", () => {
  assert.equal(sameLineEdit(withFont(), withFont()), true);
  assert.equal(sameLineEdit(withFont(), withFont({ font: { ...CHOICE, key: "owned:serif-400" } })), false);
  assert.equal(sameLineEdit(withFont(), withFont({ font: { ...CHOICE, name: "다른 이름" } })), false);
  assert.equal(sameLineEdit(withFont(), { ...withFont(), font: undefined }), false);
  assert.equal(sameVerdict(withFont().verdict, withFont({}, { added: 2 }).verdict), false);
  assert.equal(sameVerdict(withFont().verdict, withFont({}, { fontName: "다름" }).verdict), false);
  assert.equal(sameVerdict(withFont().verdict, edit(1, "가", ["fallback"]).verdict), false);
});

test("toLineInput 은 font 가 있을 때만 싣는다", () => {
  assert.deepEqual(toLineInput(withFont()), { line: 1, print: printOf(1), text: "가나다", font: CHOICE });
  assert.equal(Object.hasOwn(toLineInput(edit(1, "가")), "font"), false);
});

test("tagCounts 가 새 갈래 셋을 센다", () => {
  const s = putLineEdit(putLineEdit(base(), "a:0", withFont()), "a:0", { ...withFont(), line: 2, print: printOf(2) });
  assert.deepEqual(tagCounts(s), { erased: 0, shifted: 0, bold: 0, imported: 0, "same-name": 0, fallback: 2 });
});

test("isLineEdit 정규형은 양방향이다(검토 I1): font ⇔ added, 글꼴 갈래 ⇔ added, 갈래 정확히 하나, 이름 일치, 빈 글 금지", () => {
  const { font: _f, ...noFont } = withFont();
  assert.equal(isLineEdit(noFont), false, "added 가 있는데 font 가 없다");
  assert.equal(isLineEdit(withFont({}, { tags: [] })), false, "font·added 가 있는데 갈래에 글꼴 갈래가 없다");
  assert.equal(isLineEdit({ ...edit(1, "가", ["fallback"]) }), false, "글꼴 갈래가 있는데 added 가 없다");
  assert.equal(isLineEdit(withFont({}, { tags: ["fallback", "imported"] })), false, "글꼴 갈래가 둘");
  assert.equal(isLineEdit(withFont({}, { tags: ["fallback", "shifted"] })), true, "다른 갈래와는 함께 둘 수 있다");
  assert.equal(isLineEdit(withFont({}, { fontName: "다른 이름" })), false, "fontName ≠ font.name");
  assert.equal(isLineEdit(withFont({ text: "" })), false, "빈 글에 font");
});
