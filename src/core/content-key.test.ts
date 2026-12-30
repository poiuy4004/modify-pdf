import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey, contentKeyOf, objectPartOf, objectSerial, pageObjectsOf, redactPartOf } from "./content-key.ts";
import { createDocState } from "./doc-state.ts";
import type { DocState } from "./doc-state.ts";
import { commit, createHistory, redo, undo } from "./history.ts";
import { dropLineEdit, lineEditSerial, lineEditsKey, lineEditsOn, putLineEdit, type LineEdit } from "./line-edits.ts";
import { addObject, removeObjects, reorderObjects, updateObjects } from "./object-ops.ts";
import type { ShapeObject } from "./objects.ts";
import { movePages, rotatePages } from "./page-ops.ts";
import { addRedaction, appliedKey, markApplied, redactionsOn } from "./redactions.ts";
import { imageEditsKey, imageEditsOn, putImageEdit } from "./image-edits.ts";
import { mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS } from "./scrubs.ts";
import { putParagraphEdit } from "./paragraph-edit-ops.ts";
import { paragraphEditSerial, paragraphEditsOn } from "./paragraph-edits.ts";

const S3 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const KEY_CHARS = /^[0-9a-z.]*$/;

function rect(cx: number): ShapeObject {
  return { kind: "shape", shape: "rect", frame: { cx, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
}

/** a:0 에 o1·o2·o3, a:1 에 p1 */
function withObjects(): DocState {
  let s: DocState = S3;
  for (const [i, id] of ["o1", "o2", "o3"].entries()) s = addObject(s, "a:0", id, rect(i));
  return addObject(s, "a:1", "p1", rect(9));
}

test("objectSerial: 같은 객체 = 같은 값, 다른 객체(값이 같아도) = 다른 값, 36진 소문자", () => {
  const a = rect(1);
  const b = rect(1);
  assert.equal(objectSerial(a), objectSerial(a));
  assert.notEqual(objectSerial(a), objectSerial(b));
  for (const v of [objectSerial(a), objectSerial(b)]) assert.match(v, /^[0-9a-z]+$/);
  // 세션 안에서 1부터 늘린다: 새 객체의 번호는 앞 번호보다 크다
  const c = rect(2);
  assert.ok(parseInt(objectSerial(c), 36) > parseInt(objectSerial(b), 36));
  assert.ok(parseInt(objectSerial(a), 36) >= 1);
});

test("objectSerial: 36진으로 적는다(번호가 커져도 [0-9a-z])", () => {
  const serials = Array.from({ length: 60 }, (_, i) => objectSerial(rect(i)));
  const nums = serials.map((s) => parseInt(s, 36));
  for (let i = 1; i < nums.length; i++) assert.equal(nums[i], nums[i - 1]! + 1);
  for (const s of serials) assert.equal(s, parseInt(s, 36).toString(36));
});

test("contentKey: 개체 없는 쪽은 빈 글자", () => {
  assert.equal(contentKey(S3, "a:0"), "");
  assert.equal(contentKey(withObjects(), "a:2"), "");
  assert.equal(contentKey(withObjects(), "없는 쪽"), "");
  assert.equal(contentKeyOf([]), "");
});

test("contentKey: 그리는 순서대로 serial 을 '.' 로 잇는다, 글자는 [0-9a-z.] 만", () => {
  const s = withObjects();
  const objs = ["o1", "o2", "o3"].map((id) => s.objects[id]!);
  const key = contentKey(s, "a:0");
  assert.equal(key, objs.map(objectSerial).join("."));
  assert.equal(key, contentKeyOf(objs));
  assert.match(key, KEY_CHARS);
  assert.equal(key.split(".").length, 3);
  assert.equal(contentKey(s, "a:1"), objectSerial(s.objects["p1"]!));
});

test("contentKey: 같은 개체 객체로 다시 만든 상태 → 같은 키", () => {
  const s = withObjects();
  const rebuilt: DocState = { ...s, objects: { ...s.objects }, layers: { ...s.layers, "a:0": [...(s.layers["a:0"] ?? [])] } };
  assert.notEqual(rebuilt, s);
  assert.equal(contentKey(rebuilt, "a:0"), contentKey(s, "a:0"));
  // 쪽을 옮기거나 돌려도 개체가 같으면 그 쪽의 키는 같다
  assert.equal(contentKey(movePages(s, ["a:0"], null), "a:0"), contentKey(s, "a:0"));
  assert.equal(contentKey(rotatePages(s, ["a:0"], 90), "a:0"), contentKey(s, "a:0"));
});

test("contentKey: 개체 하나만 updateObjects → 그 자리 serial 만 바뀐다", () => {
  const s = withObjects();
  const before = contentKey(s, "a:0").split(".");
  const next = updateObjects(s, { o2: rect(42) });
  const after = contentKey(next, "a:0").split(".");
  assert.equal(after.length, 3);
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
  assert.equal(after[2], before[2]);
  assert.match(after.join("."), KEY_CHARS);
});

test("contentKey: 순서를 바꾸면 키가 바뀐다, 지우면 그 serial 이 빠진다", () => {
  const s = withObjects();
  const reordered = reorderObjects(s, "a:0", ["o1"], "front");
  assert.notEqual(reordered, s);
  const [k1, k2, k3] = contentKey(s, "a:0").split(".");
  assert.equal(contentKey(reordered, "a:0"), [k2, k3, k1].join("."));
  assert.equal(contentKey(removeObjects(s, ["o2"]), "a:0"), [k1, k3].join("."));
  assert.equal(contentKey(removeObjects(s, ["o1", "o2", "o3"]), "a:0"), "");
});

test("contentKey: 다른 쪽을 편집해도 바뀌지 않은 쪽의 키는 그대로", () => {
  const s = withObjects();
  const k0 = contentKey(s, "a:0");
  const k1 = contentKey(s, "a:1");
  const edited = updateObjects(s, { p1: rect(77) });
  assert.equal(contentKey(edited, "a:0"), k0);
  assert.notEqual(contentKey(edited, "a:1"), k1);
  const added = addObject(s, "a:2", "q1", rect(5));
  assert.equal(contentKey(added, "a:0"), k0);
  assert.equal(contentKey(added, "a:1"), k1);
  assert.equal(contentKey(reorderObjects(added, "a:0", ["o3"], "back"), "a:1"), k1);
});

test("contentKey: 실행 취소로 돌아간 상태의 키는 예전 키와 같다", () => {
  const s = withObjects();
  const k0 = contentKey(s, "a:0");
  let h = commit(createHistory(s), updateObjects(s, { o1: rect(100) }));
  h = commit(h, removeObjects(h.present, ["o3"]));
  const kLast = contentKey(h.present, "a:0");
  assert.notEqual(kLast, k0);
  h = undo(undo(h));
  assert.equal(contentKey(h.present, "a:0"), k0);
  h = redo(redo(h));
  assert.equal(contentKey(h.present, "a:0"), kLast);
});

test("pageObjectsOf: 그 쪽 개체를 그리는 순서로, 없는 쪽은 빈 배열", () => {
  const s = withObjects();
  assert.deepEqual(pageObjectsOf(s, "a:0"), ["o1", "o2", "o3"].map((id) => s.objects[id]));
  assert.deepEqual(pageObjectsOf(s, "a:2"), []);
  // 불변식이 깨져 objects 에 없는 번호는 건너뛴다
  const broken: DocState = { ...s, layers: { ...s.layers, "a:0": ["o1", "없음", "o3"] } };
  assert.deepEqual(pageObjectsOf(broken, "a:0"), [s.objects["o1"], s.objects["o3"]]);
  assert.equal(contentKey(broken, "a:0"), contentKeyOf([s.objects["o1"]!, s.objects["o3"]!]));
});

test("contentKey: 메모는 화면 미리보기 열쇠에 들지 않는다(과제 16 수정 1회차 — 조정자 판정). 메모만 있는 쪽은 \"\", 메모만 바꾸면 열쇠 그대로", () => {
  const note = { kind: "note" as const, at: { x: 10, y: 50 }, text: "메모", color: "#ffd54f" };
  let s = addObject(S3, "a:2", "n1", note);
  assert.equal(contentKey(s, "a:2"), "", "메모만 있는 쪽은 개체 없는 쪽과 같은 길(원본 그림)");
  s = addObject(s, "a:0", "o1", rect(1));
  s = addObject(s, "a:0", "n2", note);
  const k = contentKey(s, "a:0");
  assert.equal(k, objectSerial(s.objects["o1"]!));
  const moved = updateObjects(s, { n2: { ...note, at: { x: 11, y: 50 }, text: "고친 글" } });
  assert.equal(contentKey(moved, "a:0"), k, "메모 글·자리만 바꾼 상태는 같은 열쇠");
  const r3 = rect(3);
  assert.equal(contentKeyOf([note, r3]), objectSerial(r3));
  assert.ok(!contentKeyOf([note]).length, "메모만이면 빈 글자");
  assert.deepEqual(pageObjectsOf(s, "a:0").map((o) => o.kind), ["shape", "note"], "쪽 개체 목록(그림·글꼴 짐)에는 메모가 그대로 든다");
});

// ── 글 편집(4단계 A — 계획 D4) ──

const lineEdit = (line: number, text: string): LineEdit =>
  ({ line, print: line.toString(16).padStart(16, "0"), text, verdict: { tags: [], erased: 0, overflow: false } });

test("contentKey(4단계 A): 개체와 글 편집이 함께 있으면 개체 부분 + \"_\" + 편집 일련번호(줄 번호 차례), objectPartOf 는 개체 부분", () => {
  const e5 = lineEdit(5, "x"), e1 = lineEdit(1, "y");
  const s0 = withObjects();
  const objs = contentKey(s0, "a:0");
  const s = putLineEdit(putLineEdit(s0, "a:0", e5), "a:0", e1);
  const key = contentKey(s, "a:0");
  assert.equal(key, `${objs}_${lineEditSerial(e1)}.${lineEditSerial(e5)}`);
  assert.equal(objectPartOf(key), objs);
  assert.equal(contentKeyOf(pageObjectsOf(s, "a:0")), objs, "contentKeyOf 는 개체 부분만");
  assert.match(key, /^[0-9a-z._]*$/);
  assert.equal(contentKey(s, "a:1"), contentKey(s0, "a:1"), "다른 쪽의 판은 그대로");
});

test("contentKey(4단계 A): 실행 취소로 글 편집 전 상태에 돌아가면 예전 키, 다시 실행하면 같은 편집 객체라 같은 키", () => {
  const s = withObjects();
  const k0 = contentKey(s, "a:0");
  let h = commit(createHistory(s), putLineEdit(s, "a:0", lineEdit(2, "z")));
  const k1 = contentKey(h.present, "a:0");
  assert.notEqual(k1, k0);
  h = undo(h);
  assert.equal(contentKey(h.present, "a:0"), k0);
  h = redo(h);
  assert.equal(contentKey(h.present, "a:0"), k1);
  assert.equal(contentKey(dropLineEdit(h.present, "a:0", 2), "a:0"), k0, "편집을 없애면 개체 부분만 남는다");
});

test("contentKey(5단계 B1): 적용 전 영역은 판을 바꾸지 않고, 적용하면 \"_r\" + appliedKey 가 \"_i\" 뒤에 붙는다(개정 1 M3)", () => {
  const s = withObjects();
  const k0 = contentKey(s, "a:0");
  const added = addRedaction(s, "a:0", [10, 10, 50, 30]);
  assert.ok(added !== null);
  assert.equal(contentKey(added.state, "a:0"), k0, "적용 전 영역은 미리보기를 바꾸지 않는다");
  const applied = markApplied(added.state, { "a:0": [added.id] });
  const k1 = contentKey(applied, "a:0");
  assert.notEqual(k1, k0);
  const r = appliedKey(redactionsOn(applied, "a:0"));
  assert.notEqual(r, "");
  assert.equal(k1, `${k0}__i_r${r}`, "개체 부분 + 빈 글 부분 + 빈 그림 부분 + 가리기 부분");
  assert.equal(objectPartOf(k1), objectPartOf(k0));
  assert.match(k1, /^[0-9a-z._]+$/);
  // 영역만 있는 쪽, 다른 쪽의 판은 그대로
  const onlyR = addRedaction(S3, "a:2", [0, 0, 5, 5]);
  assert.ok(onlyR !== null);
  const onlyApplied = markApplied(onlyR.state, { "a:2": [onlyR.id] });
  assert.equal(contentKey(onlyApplied, "a:2"), `__i_r${appliedKey(redactionsOn(onlyApplied, "a:2"))}`);
  assert.equal(contentKey(onlyApplied, "a:1"), "");
  assert.equal(contentKey(applied, "a:1"), contentKey(s, "a:1"));
});

test("contentKey(5단계 B1): 글·그림 편집과 함께면 \"<개체>_<글>_i<그림>_r<가리기>\" 네 구간, 적용된 영역이 없으면 기존 키 그대로", () => {
  const withEdit = putLineEdit(withObjects(), "a:0", lineEdit(2, "z"));
  const before = contentKey(withEdit, "a:0");
  const added = addRedaction(withEdit, "a:0", [10, 10, 50, 30]);
  assert.ok(added !== null);
  assert.equal(contentKey(added.state, "a:0"), before, "기존 키 불변");
  const k = contentKey(markApplied(added.state, { "a:0": [added.id] }), "a:0");
  const parts = k.split("_");
  assert.equal(parts.length, 4);
  assert.equal(`${parts[0]}_${parts[1]}`, before);
  assert.equal(parts[2], "i");
  assert.ok(parts[3]!.startsWith("r"));
});

test("redactPartOf(5단계 B1 과제 10): 내용 판의 가리기 구간(\"_r\" 뒤). 적용된 영역이 없는 판은 \"\"", () => {
  const s = withObjects();
  assert.equal(redactPartOf(contentKey(s, "a:0")), "", "개체만");
  assert.equal(redactPartOf(""), "");
  assert.equal(redactPartOf("1.2_3"), "", "글 편집");
  assert.equal(redactPartOf("1.2_3_i4"), "", "그림 편집");
  const added = addRedaction(s, "a:0", [10, 10, 50, 30]);
  assert.ok(added !== null);
  const applied = markApplied(added.state, { "a:0": [added.id] });
  const r = appliedKey(redactionsOn(applied, "a:0"));
  assert.equal(redactPartOf(contentKey(applied, "a:0")), r);
  assert.equal(redactPartOf(`__i_r${r}`), r, "영역만 있는 쪽");
});

test("redactPartOf(과제 10 수정 1 — 실패하면 닫힘): 읽지 못하는 꼴은 판 전체를 가리기 구간으로(가린 쪽 취급 — 같은 판만 같다)", () => {
  for (const odd of ["1_2_i3_r", "1_2_i3_r4_x", "1_2_x3", "1_2_i3_q4", "_____"]) assert.equal(redactPartOf(odd), odd, odd);
  assert.equal(redactPartOf("1_r5"), "", "글 편집 일련번호가 r 로 시작해도 가린 쪽이 아니다");
  assert.equal(redactPartOf("r_r_ir"), "", "그림 구간까지만 — 가리기 아님");
});

test("내용 판의 구간 값에는 \"_\" 가 없다(과제 10 수정 1 — redactPartOf 가 이 꼴에 기댄다): 개체·글·그림·가리기가 모두 있는 판도 네 구간", () => {
  let s = putLineEdit(withObjects(), "a:0", lineEdit(2, "z"));
  s = putImageEdit(s, "a:0", { draw: 3, print: "0123456789abcdef", removed: true });
  const added = addRedaction(s, "a:0", [-10.5, 0.25, 50, 30.125]);
  assert.ok(added !== null);
  const applied = markApplied(added.state, { "a:0": [added.id] });
  const parts = [contentKeyOf(pageObjectsOf(applied, "a:0")), lineEditsKey(lineEditsOn(applied, "a:0")), imageEditsKey(imageEditsOn(applied, "a:0")), appliedKey(redactionsOn(applied, "a:0"))];
  for (const part of parts) {
    assert.notEqual(part, "");
    assert.match(part, KEY_CHARS, "구간 값은 [0-9a-z.] — \"_\" 없음");
  }
  const k = contentKey(applied, "a:0");
  assert.equal(k.split("_").length, 4);
  assert.equal(redactPartOf(k), parts[3]);
});

/** a:0 에 적용 영역, found 켬 — 건드리는 쪽 a:1(scrubPages.found), a:2 는 첨부 쪽이지만 첨부는 꺼짐 */
function scrubbed(base: DocState = withObjects()): DocState {
  const added = addRedaction(base, "a:0", [10, 10, 50, 30]);
  assert.ok(added !== null);
  const applied = markApplied(added.state, { "a:0": [added.id] });
  return { ...applied, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true }, ["kim"], { found: ["a:1"], attachments: ["a:2"] }, applied.order) };
}

test("contentKey(5단계 B3 D25 ②): 지우기가 건드리는 쪽은 다섯째 구간 \"_s\" + 깃발 + 해시 16자, 말은 판에 들지 않는다", () => {
  const on = scrubbed(S3);
  const k = contentKey(on, "a:1");
  assert.match(k, /^__i_r_sf[0-9a-f]{16}$/);
  assert.notEqual(redactPartOf(k), "");
  assert.equal(k.includes("kim"), false);
  // 말만 바꾸면 판이 바뀐다
  assert.notEqual(contentKey({ ...on, scrubs: { ...on.scrubs, terms: ["lee"] } }, "a:1"), k);
  // 적용 영역이 있는 쪽도 다섯째 구간이 붙는가 — a:0 은 known 에 있고 pages 에 없어 건드리지 않는다
  assert.equal(contentKey(on, "a:0").split("_").length, 4);
});

test("contentKey(5단계 B3 GC16-①): 건드리지 않는 쪽과 지우기가 없는 상태의 판은 지금 네 꼴과 바이트가 같다", () => {
  const on = scrubbed();
  const off = { ...on, scrubs: NO_SCRUBS };
  for (const page of on.order) {
    if (page === "a:1") continue;
    assert.equal(contentKey(on, page), contentKey(off, page), page);
  }
  // 적용 영역이 없는 문서 — 앱은 [적용] 커밋만 scrubs 를 켜므로 이 문서는 NO_SCRUBS 다(16-①). 손으로 켜면 효력이 있다(최종 고침 판정 1 — 효력 = anyScrub)
  const plain = withObjects();
  const noApplied = { ...plain, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true }, ["kim"], { found: ["a:1"], attachments: [] }, plain.order) };
  for (const page of plain.order) assert.equal(contentKey(noApplied, page) === contentKey(plain, page), page !== "a:1", page);
  // 개체가 있는 쪽에 걸리면 앞 구간을 두고 붙인다
  const k = contentKey(on, "a:1");
  assert.equal(k, `${contentKey(off, "a:1")}__i_r_${k.split("_")[4]}`);
});

test("contentKey(고침 1 — 검토 M2): 적용 영역이 있는 쪽을 지우기가 건드리면 \"_r<appliedKey>_sf…\" — 가리기 구간과 다섯째 구간이 함께 든다", () => {
  const added = addRedaction(S3, "a:0", [10, 10, 50, 30]);
  assert.ok(added !== null);
  const applied = markApplied(added.state, { "a:0": [added.id] });
  const on = { ...applied, scrubs: mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true }, ["kim"], { found: ["a:0"], attachments: [] }, applied.order) };
  const r = appliedKey(redactionsOn(on, "a:0"));
  const k = contentKey(on, "a:0");
  assert.match(k, /^__i_r[0-9a-z.]+_sf[0-9a-f]{16}$/);
  assert.equal(k.startsWith(`__i_r${r}_sf`), true);
  assert.equal(redactPartOf(k), `${r}_${k.split("_")[4]}`);
  assert.notEqual(k, contentKey({ ...on, scrubs: NO_SCRUBS }, "a:0"));
});

test("redactPartOf(5단계 B3 D25 ③): 다섯 구간은 넷째가 r, 다섯째가 s + 한 글자 이상이면 \"<r 뒤>_<s 구간>\", 그 밖의 다섯 구간은 판 전체", () => {
  assert.equal(redactPartOf("__i_r_sf0123456789abcdef"), "_sf0123456789abcdef");
  assert.equal(redactPartOf("1_2_i3_r4_sa0123456789abcdef"), "4_sa0123456789abcdef");
  for (const odd of ["1_2_i3_r4_s", "1_2_i3_r4_x5", "1_2_i3_q4_sf1", "1_2_x3_r4_sf1"]) assert.equal(redactPartOf(odd), odd, odd);
});

test("redactPartOf(5단계 C D5): 여섯째 구간(_f…)은 떼고 앞 꼴 규칙대로 읽는다", () => {
  const f = "f0123456789abcdef";
  assert.equal(redactPartOf(`__i_r__${f}`), "", "채움만 있는 쪽은 가린 쪽이 아니다");
  assert.equal(redactPartOf(`1_2_i3_r__${f}`), "", "그림 + 채움");
  assert.equal(redactPartOf(`1_2_i3_r4__${f}`), "4", "가린 쪽 + 채움 = 채움 없을 때와 같다");
  assert.equal(redactPartOf(`1_2_i3_r4_sa0123456789abcdef_${f}`), redactPartOf("1_2_i3_r4_sa0123456789abcdef"), "지우기 + 채움 = 다섯째 꼴과 같다");
  assert.equal(redactPartOf(`__i_r_sf0123456789abcdef_${f}`), redactPartOf("__i_r_sf0123456789abcdef"));
  for (const odd of ["1_2_i3_r4__x1", "1_2_i3_r4__f", "1_2_i3_r4__"]) assert.equal(redactPartOf(odd), odd, odd);
});

test("문단 편집은 글 구간에 p<번호> 로 섞인다(5단계 D — D12)", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  const P = "0123456789abcdef";
  const para = { lines: [3, 4], prints: [P, P], text: "가 나", verdict: { lines: 2, grown: 0, overlap: false } };
  const only = putParagraphEdit(base, "s:0", para);
  assert.match(contentKey(only, "s:0"), /^_\.\.p[0-9a-z]+$/);
  assert.equal(redactPartOf(contentKey(only, "s:0")), ""); // 문단만 있는 쪽은 가린 쪽이 아니다
  assert.equal(objectPartOf(contentKey(only, "s:0")), "");
  const both = putLineEdit(only, "s:0", { line: 9, print: P, text: "x", verdict: { tags: [], erased: 0, overflow: false } });
  assert.match(contentKey(both, "s:0"), /^_[0-9a-z]+\.\.p[0-9a-z]+$/);
  assert.equal(contentKey(only, "s:0").split("_").length, 2); // 구간 수는 늘지 않는다
});

test("문단 편집이 없으면 판이 예전 그대로다(GC16)", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(contentKey(base, "s:0"), "");
});

test("문단 판 경계: 줄 일련번호가 p 로 시작해도 문단 편집의 판과 겹치지 않는다(검토 I1)", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  const P = "0123456789abcdef";
  const lineAt = (line: number) => ({ line, print: P, text: "x", verdict: { tags: [], erased: 0, overflow: false } as const });
  const paraAt = () => ({ lines: [3, 4], prints: [P, P], text: "가 나", verdict: { lines: 2, grown: 0, overlap: false } });
  // 번호는 모듈 전역으로 늘기만 한다 — 원하는 번호의 편집 객체가 나올 때까지 새 편집을 만들어 소모한다
  const WANT = "10"; // 줄 쪽은 "p10", 문단 쪽은 "10"
  const lineWanted = (line: number): LineEdit => {
    for (let i = 0; i < 60000; i++) {
      const e = lineEditsOn(putLineEdit(base, "s:0", lineAt(line)), "s:0")[0]!;
      if (lineEditSerial(e) === `p${WANT}`) return e;
    }
    throw new Error("줄 번호에 닿지 못했다");
  };
  const paraWanted = () => {
    for (let i = 0; i < 60000; i++) {
      const e = paragraphEditsOn(putParagraphEdit(base, "s:0", paraAt()), "s:0")[0]!;
      if (paragraphEditSerial(e) === WANT) return e;
    }
    throw new Error("문단 번호에 닿지 못했다");
  };
  const first = lineEditsOn(putLineEdit(base, "s:0", lineAt(0)), "s:0")[0]!;
  const para = paraWanted();
  const withPara = putParagraphEdit(base, "s:0", para);
  const lineP = lineWanted(1);
  const lineOnly = putLineEdit(base, "s:0", lineP); // 줄 "p10" 하나
  assert.notEqual(contentKey(lineOnly, "s:0"), contentKey(withPara, "s:0")); // ↔ 문단 "10" 하나
  const mixedLine = putLineEdit(putLineEdit(base, "s:0", first), "s:0", lineP); // 줄 [a, p10]
  const mixedPara = putParagraphEdit(putLineEdit(base, "s:0", first), "s:0", para); // 줄 a + 문단 10
  assert.notEqual(contentKey(mixedLine, "s:0"), contentKey(mixedPara, "s:0"));
});
