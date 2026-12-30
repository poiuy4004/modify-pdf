// 과제 10: 화면이 부르는 개체 편집 묶음(넣기·바꾸기·지우기·복제·순서·화살표 옮기기·복사·잘라내기·붙여넣기).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import { checkObjectInvariants } from "../core/object-ops.ts";
import { objectRecordOf } from "../core/object-record.ts";
import type { ShapeObject } from "../core/objects.ts";
import { EMPTY_OBJECT_SELECTION } from "./app-store.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit, docPageGeometry } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { OBJECT_INSERTING_REASON, OBJECT_NO_DOC_REASON, OBJECT_VIEW_ONLY_REASON } from "./object-text.ts";
import { makeOpenDoc, loadedSource } from "./test-support/open-doc.ts";
import { A4_GEOMETRY, allA4, fakeClock, image, line, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";
import { createAppStore } from "./app-store.ts";
import { watchAssetRelease } from "./asset-release.ts";
import { createAssetStore } from "./asset-store.ts";

function setup(geometryOf: (page: string) => PageGeometry | undefined = allA4, doc = makeOpenDoc({ sourceId: "a", pageCount: 3 })) {
  const store = openedStore(doc);
  const clock = fakeClock(10_000);
  const clipboard = createObjectClipboard();
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard, geometryOf, now: clock.now });
  return { store, clock, clipboard, edit };
}

const objectAt = (store: ReturnType<typeof openedStore>, id: string) => presentOf(store).objects[id];

test("blockReason: 문서 없음 → 보기 전용 → 끼워 넣는 중", () => {
  const empty = createObjectEdit(createAppStore(), { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  assert.equal(empty.blockReason(), OBJECT_NO_DOC_REASON);
  assert.equal(OBJECT_NO_DOC_REASON, "열린 문서가 없습니다");
  const viewOnly = setup(allA4, makeOpenDoc({ sourceId: "a", pageCount: 2, viewOnly: "damaged" }));
  assert.equal(viewOnly.edit.blockReason(), OBJECT_VIEW_ONLY_REASON);
  assert.equal(viewOnly.edit.add("a:0", rect()), null);
  const { store, edit } = setup();
  assert.equal(edit.blockReason(), null);
  store.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
  assert.equal(edit.blockReason(), OBJECT_INSERTING_REASON);
  assert.equal(edit.add("a:0", rect()), null);
});

test("add: 새 번호(obj-1, obj-2…)로 넣고 기록·선택·상태 알림", () => {
  const { store, edit } = setup();
  assert.equal(edit.add("a:1", rect()), "obj-1");
  assert.equal(edit.add("a:1", rect(300)), "obj-2");
  const s = store.getState();
  assert.deepEqual(objectRecordOf(presentOf(store)), { page: "a:1", ids: ["obj-2"], verb: "add" });
  assert.deepEqual(s.objectSel, { page: "a:1", ids: ["obj-2"] });
  assert.equal(s.objectStatus?.text, "넣었습니다: 사각형");
});

test("add: 개체 값 검사를 통과하지 못하거나 없는 쪽이면 넣지 않는다(null)", () => {
  const { store, edit } = setup();
  const invisible: ShapeObject = { ...rect(), stroke: null, fill: null };
  assert.equal(edit.add("a:0", invisible), null);
  assert.equal(edit.add("zz", rect()), null);
  assert.equal(store.getState().doc!.history.past.length, 0);
});

test("add: 가운데가 쪽 밖이면 쪽 안으로 가둔다", () => {
  const { store, edit } = setup();
  const id = edit.add("a:0", rect(-50, 2000))!;
  const f = (objectAt(store, id) as ShapeObject).frame;
  assert.deepEqual([f.cx, f.cy], [0, 842]);
});

test("addMany·addAcross: 이력 한 칸, 기록 쪽은 첫 항목의 쪽", () => {
  const { store, edit } = setup();
  assert.deepEqual(edit.addMany("a:0", [rect(), rect(200)]), ["obj-1", "obj-2"]);
  assert.equal(store.getState().objectStatus?.text, "개체 2개를 넣었습니다");
  const past = store.getState().doc!.history.past.length;
  const ids = edit.addAcross([{ page: "a:2", obj: rect() }, { page: "a:0", obj: rect(300) }]);
  assert.deepEqual(ids, ["obj-3", "obj-4"]);
  assert.equal(store.getState().doc!.history.past.length, past + 1);
  assert.equal(objectRecordOf(presentOf(store))?.page, "a:2");
  assert.deepEqual(store.getState().objectSel, { page: "a:2", ids: ["obj-3"] }, "선택은 한 쪽 — 기록 쪽의 것");
  assert.equal(checkObjectInvariants(presentOf(store)), null);
  assert.deepEqual(edit.addAcross([{ page: "a:0", obj: rect() }, { page: "없는 쪽", obj: rect() }]), [], "하나라도 못 넣으면 아무것도");
});

test("change: 바꾸기 + 합치기 키(같은 키·1초 안이면 한 칸)", () => {
  const { store, clock, edit } = setup();
  const id = edit.add("a:0", rect())!;
  const past = store.getState().doc!.history.past.length;
  edit.change({ [id]: { ...rect(), fill: "#ff0000" } }, { key: `prop:${id}:fill` });
  clock.set(10_400);
  edit.change({ [id]: { ...rect(), fill: "#00ff00" } }, { key: `prop:${id}:fill` });
  assert.equal(store.getState().doc!.history.past.length, past + 1);
  assert.equal(store.getState().objectStatus?.text, "바꿨습니다: 사각형");
  clock.set(11_500);
  edit.change({ [id]: { ...rect(), fill: "#0000ff" } }, { key: `prop:${id}:fill` });
  assert.equal(store.getState().doc!.history.past.length, past + 2, "1초가 넘으면 새 칸");
  edit.change({ [id]: { ...rect(), stroke: null, fill: null } });
  assert.equal(store.getState().doc!.history.past.length, past + 2, "값 검사를 통과하지 못한 바꾸기는 받지 않는다");
});

test("remove: 지우고 선택을 비운다. 여럿이면 개수 문구", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect())!;
  const b = edit.add("a:0", line())!;
  edit.remove([a, b]);
  assert.equal(store.getState().objectStatus?.text, "개체 2개를 지웠습니다");
  assert.deepEqual(store.getState().objectSel, EMPTY_OBJECT_SELECTION);
  assert.deepEqual(objectRecordOf(presentOf(store)), { page: "a:0", ids: [a, b], verb: "remove" });
});

test("duplicate: 같은 쪽에 (+10pt, −10pt), 새 번호를 고른다", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect(100, 100))!;
  edit.duplicate([a]);
  const s = store.getState();
  const copy = s.objectSel.ids[0]!;
  assert.notEqual(copy, a);
  const f = (objectAt(store, copy) as ShapeObject).frame;
  assert.deepEqual([f.cx, f.cy], [110, 90]);
  assert.equal(s.objectStatus?.text, "개체 1개를 복제했습니다");
  assert.equal(objectRecordOf(presentOf(store))?.verb, "add");
});

test("reorder: 순서 바꾸기 기록·문구", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect())!;
  edit.add("a:0", line());
  edit.reorder([a], "front");
  assert.deepEqual(presentOf(store).layers["a:0"]!.at(-1), a);
  assert.equal(store.getState().objectStatus?.text, "순서를 바꿨습니다: 사각형");
  const before = store.getState();
  edit.reorder([a], "front");
  assert.equal(store.getState(), before, "그대로면 commit 하지 않는다");
});

test("nudge: 1pt·Shift 10pt, 같은 개체를 이어서 옮기면 한 칸(합치기 키 nudge:<번호>)", () => {
  const { store, clock, edit } = setup();
  const a = edit.add("a:0", rect(100, 100))!;
  const start = presentOf(store);
  edit.nudge([a], "ArrowRight", false);
  clock.set(10_500);
  edit.nudge([a], "ArrowUp", true);
  clock.set(10_900);
  edit.nudge([a], "ArrowRight", false);
  const f = (objectAt(store, a) as ShapeObject).frame;
  assert.deepEqual([f.cx, f.cy], [102, 110]);
  assert.equal(store.getState().mergeTail?.tag.key, `nudge:${a}`);
  store.dispatch({ type: "undo" });
  assert.equal(presentOf(store), start, "실행 취소 한 번에 처음 자리");
});

test("nudge: 돌린 쪽과 userUnit 을 따라 쪽 공간으로 바꾼다", () => {
  const turned: PageGeometry = { box: [0, 0, 595, 842], userUnit: 2, rotation: 90 };
  const { store, edit } = setup(() => turned);
  const a = edit.add("a:0", rect(100, 100))!;
  edit.nudge([a], "ArrowRight", true);
  const f = (objectAt(store, a) as ShapeObject).frame;
  // 시계 방향 90° 로 그린 쪽에서는 쪽 공간의 위(+y)가 화면 오른쪽이다. 10pt / userUnit 2 = 5
  assert.deepEqual([f.cx, f.cy], [100, 105]);
});

test("copy·paste: userUnit 1 쪽에서 복사해 userUnit 2 쪽에 붙이면 크기가 반, (+10pt, −10pt), 세 번이면 30pt", () => {
  const big: PageGeometry = { box: [0, 0, 1000, 1000], userUnit: 2, rotation: 0 };
  const { store, clipboard, edit } = setup((page) => (page === "a:1" ? big : A4_GEOMETRY));
  const a = edit.add("a:0", rect(100, 100, 50, 30))!;
  edit.copy([a], false);
  assert.equal(store.getState().objectStatus?.text, "개체 1개를 복사했습니다");
  assert.equal(edit.canPaste(), true);
  for (let i = 1; i <= 3; i++) edit.paste("a:1");
  assert.equal(clipboard.pasteCount, 3);
  const pasted = store.getState().objectSel.ids;
  assert.equal(store.getState().objectSel.page, "a:1");
  const f = (objectAt(store, pasted[0]!) as ShapeObject).frame;
  assert.deepEqual([f.w, f.h], [25, 15], "쪽 공간 크기가 반(pt 크기 그대로)");
  assert.deepEqual([f.cx, f.cy], [100 + 15, 100 - 15], "세 번째: 30pt = 15 쪽 단위");
  assert.equal(objectRecordOf(presentOf(store))?.verb, "paste");
  assert.equal(store.getState().objectStatus?.text, "개체 1개를 붙여넣었습니다");
});

test("서명 표시(과제 17 수정 1회차)는 복사·붙여넣기·복제·실행 취소·다시 실행에서 그대로", () => {
  const { store, edit } = setup();
  const sig = { ...image("img-1"), signature: true as const };
  const a = edit.add("a:0", sig)!;
  edit.copy([a], false);
  edit.paste("a:1");
  const pasted = store.getState().objectSel.ids[0]!;
  assert.equal((objectAt(store, pasted) as typeof sig).signature, true, "붙여넣기");
  edit.duplicate([a]);
  const dup = store.getState().objectSel.ids[0]!;
  assert.notEqual(dup, a);
  assert.equal((objectAt(store, dup) as typeof sig).signature, true, "복제");
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "redo" });
  assert.equal((objectAt(store, pasted) as typeof sig).signature, true, "다시 실행");
  assert.equal((objectAt(store, a) as typeof sig).signature, true, "실행 취소 뒤에도 원래 개체");
});

test("copy 를 새로 하면 붙여넣기 비켜남이 처음부터", () => {
  const { clipboard, edit } = setup();
  const a = edit.add("a:0", rect())!;
  edit.copy([a], false);
  edit.paste("a:0");
  edit.copy([a], false);
  assert.equal(clipboard.pasteCount, 0);
});

test("cut: 복사한 뒤 지우기(이력 한 칸), 문구는 복사 뒤 지우기", () => {
  const { store, clipboard, edit } = setup();
  const a = edit.add("a:0", image("img-1"))!;
  const past = store.getState().doc!.history.past.length;
  edit.copy([a], true);
  assert.equal(store.getState().doc!.history.past.length, past + 1);
  assert.equal(presentOf(store).objects[a], undefined);
  assert.deepEqual([...clipboard.assets()], ["img-1"]);
  assert.equal(store.getState().objectStatus?.text, "잘라 냈습니다: 이미지");
  edit.paste("a:2");
  assert.equal(checkObjectInvariants(presentOf(store)), null);
});

test("paste: 클립보드가 비었거나 막혔으면 아무것도 하지 않는다", () => {
  const { store, edit } = setup();
  assert.equal(edit.canPaste(), false);
  const before = store.getState();
  edit.paste("a:0");
  assert.equal(store.getState(), before);
});

test("select·setTool: 스토어 동작으로 보낸다", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect())!;
  edit.select(null, []);
  assert.deepEqual(store.getState().objectSel, EMPTY_OBJECT_SELECTION);
  edit.select("a:0", [a]);
  assert.deepEqual(store.getState().objectSel, { page: "a:0", ids: [a] });
  edit.setTool("highlight");
  assert.equal(store.getState().tool, "highlight");
});

test("docPageGeometry: 원본 쪽은 그 원본의 box·userUnit 과 그리는 회전, 빈 쪽은 [0 0 w h]", () => {
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 2, extra: [loadedSource("b", { pageCount: 1 })] });
  const store = openedStore(doc);
  store.dispatch({ type: "commit", next: { ...presentOf(store), pages: { ...presentOf(store).pages, "a:1": { kind: "source", id: "a:1", source: "a", sourceIndex: 1, rotation: 90 } } } });
  const s = store.getState();
  assert.deepEqual(docPageGeometry(s, "a:1"), { box: [0, 0, 595, 842], userUnit: 1, rotation: 90 });
  const blank = { ...presentOf(store), pages: { ...presentOf(store).pages, "blank-1": { kind: "blank" as const, id: "blank-1", width: 300, height: 400, rotation: 0 as const } }, order: [...presentOf(store).order, "blank-1"] };
  store.dispatch({ type: "commit", next: blank });
  assert.deepEqual(docPageGeometry(store.getState(), "blank-1"), { box: [0, 0, 300, 400], userUnit: 1, rotation: 0 });
  assert.equal(docPageGeometry(store.getState(), "없음"), undefined);
});

// ── 과제 10 수정 1회차(검토 Minor 5): 그림 넣기는 put 과 add 를 한 동기 차례에 ──

test("addImage: 자산 번호를 받아 창고에 두고 같은 차례에 넣는다 — 넣은 뒤의 자산 놓기 판정에도 남는다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const assets = createAssetStore();
  watchAssetRelease(store, assets, () => new Set());
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0, assets });
  const stored = { payload: { format: "png" as const, bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null };
  const { asset: _drop, ...frameOnly } = image("x");
  const id = edit.addImage("a:0", frameOnly, stored);
  assert.ok(id !== null);
  const obj = presentOf(store).objects[id];
  assert.equal(obj?.kind, "image");
  const asset = obj?.kind === "image" ? obj.asset : "";
  assert.equal(asset, "img-1");
  assert.equal(assets.get(asset), stored);
  store.dispatch({ type: "current-page", page: 1 });
  assert.equal(assets.get(asset), stored);
});

test("addImage: 넣지 못하면(없는 쪽·막힘·잘못된 값) 창고에 둔 그림을 도로 놓고 null", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const assets = createAssetStore();
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0, assets });
  const stored = { payload: { format: "png" as const, bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null };
  const { asset: _drop, ...frameOnly } = image("x");
  assert.equal(edit.addImage("nope:9", frameOnly, stored), null);
  assert.equal(edit.addImage("a:0", { ...frameOnly, opacity: 7 }, stored), null);
  assert.equal(assets.get("img-1"), undefined);
  assert.equal(assets.get("img-2"), undefined);
});

test("addImages(과제 14): 그림 여럿을 한 차례에 창고에 두고 이력 한 칸으로 넣는다. 하나라도 못 넣으면 모두 놓고 []", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const assets = createAssetStore();
  watchAssetRelease(store, assets, () => new Set());
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0, assets });
  const stored = (n: number) => ({ payload: { format: "png" as const, bytes: new Uint8Array([n]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
  const { asset: _drop, ...frameOnly } = image("x");
  const before = store.getState().doc!.history.past.length;
  const a = stored(1), b = stored(2);
  const ids = edit.addImages("a:0", [{ obj: frameOnly, image: a }, { obj: { ...frameOnly, frame: { ...frameOnly.frame, cx: 200 } }, image: b }]);
  assert.equal(ids.length, 2);
  assert.equal(store.getState().doc!.history.past.length, before + 1, "이력 한 칸");
  const objs = ids.map((id) => presentOf(store).objects[id]);
  assert.deepEqual(objs.map((o) => (o?.kind === "image" ? o.asset : "")), ["img-1", "img-2"]);
  assert.equal(assets.get("img-1"), a);
  assert.equal(assets.get("img-2"), b);
  assert.deepEqual(store.getState().objectSel.ids, ids, "넣은 그림을 고른다");
  const c = stored(3), d = stored(4);
  const pastBefore = store.getState().doc!.history.past.length, selBefore = store.getState().objectSel.ids;
  assert.deepEqual(edit.addImages("a:0", [{ obj: frameOnly, image: c }, { obj: { ...frameOnly, opacity: 7 }, image: d }]), [],
    "하나라도 거절되면 전부 넣지 않는다(일부만 넣지 않는다 — 판정 3)");
  assert.equal(assets.get("img-3"), undefined, "받을 수 있던 그림도 놓는다");
  assert.equal(assets.get("img-4"), undefined);
  assert.equal(store.getState().doc!.history.past.length, pastBefore, "이력 그대로");
  assert.equal(store.getState().objectSel.ids, selBefore, "선택 그대로");
  assert.deepEqual(edit.addImages("a:0", []), []);
});

// ── 과제 10 수정 1회차 조사: 도형의 "선 없음" 표현 ──

test("도형: 선 없음은 stroke null 로 나타내고 strokeWidth 는 범위(0.25~72) 안이어야 한다 — strokeWidth 0 은 거절", () => {
  const { edit } = setup();
  const noStroke: ShapeObject = { ...rect(), shape: "ellipse", stroke: null, fill: "#3366ff" };
  assert.notEqual(edit.add("a:0", noStroke), null, "선 없음 + 채움은 받는다(strokeWidth 는 기본 1.5 그대로)");
  assert.equal(edit.add("a:0", { ...noStroke, strokeWidth: 0 }), null, "strokeWidth 0 은 범위 밖");
  assert.equal(edit.add("a:0", { ...noStroke, fill: null }), null, "선·채움이 다 없으면 거절(A2)");
});

test("nudge·paste·duplicate: 여럿이면 같은 변위로 죄어 서로의 간격을 지킨다(과제 12 검토 I3)", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect(594, 100))!;
  const b = edit.add("a:0", rect(500, 300))!;
  edit.nudge([a, b], "ArrowRight", true);
  const fa = () => (objectAt(store, a) as ShapeObject).frame, fb = () => (objectAt(store, b) as ShapeObject).frame;
  assert.deepEqual([fa().cx, fb().cx], [595, 501], "1pt 만 옮길 수 있으면 둘 다 1pt");
  edit.duplicate([a, b]);
  const [da, db] = store.getState().objectSel.ids.map((id) => (objectAt(store, id) as ShapeObject).frame);
  assert.deepEqual([da!.cx - db!.cx, da!.cy - db!.cy], [94, -200], "복제본끼리도 간격 그대로");
  edit.copy([a, b], false);
  edit.paste("a:0");
  const [pa, pb] = store.getState().objectSel.ids.map((id) => (objectAt(store, id) as ShapeObject).frame);
  assert.deepEqual([pa!.cx - pb!.cx, pa!.cy - pb!.cy], [94, -200], "붙인 것끼리도 간격 그대로");
});

test("cut 알림은 한 문장: 「잘라 냈습니다: 이름」(과제 12 검토 Minor 3)", () => {
  const { store, edit } = setup();
  const a = edit.add("a:0", rect())!;
  const b = edit.add("a:0", rect())!;
  edit.copy([a], true);
  assert.equal(store.getState().objectStatus?.text, "잘라 냈습니다: 사각형");
  edit.copy([b], true);
  edit.paste("a:0");
  edit.paste("a:0");
  edit.copy(store.getState().objectSel.ids.length > 0 ? [...presentOf(store).layers["a:0"]!] : [], true);
  assert.match(store.getState().objectStatus?.text ?? "", /^개체 \d+개를 잘라 냈습니다$/);
});

test("change: merge.hold 끼리는 1초가 넘게 멈춰도 한 칸 — 고르기 창 끌기 한 번 = 실행 취소 한 번(과제 13 검토 Minor 1)", () => {
  const { store, clock, edit } = setup();
  const a = edit.add("a:0", rect(100, 100))!;
  const start = presentOf(store);
  const o = objectAt(store, a) as ShapeObject;
  for (const [t, c] of [[10_100, "#101010"], [13_000, "#202020"], [17_000, "#303030"]] as const) {
    clock.set(t);
    assert.equal(edit.change({ [a]: { ...o, stroke: c } }, { key: `prop:${a}:stroke:live1`, hold: true }), true);
  }
  assert.equal((objectAt(store, a) as ShapeObject).stroke, "#303030");
  store.dispatch({ type: "undo" });
  assert.equal(presentOf(store), start);
});
