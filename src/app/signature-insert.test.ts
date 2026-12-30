// 과제 17: 서명 넣기 — 지금 쪽 가운데에 objects.add·addImage, 넣은 개체를 고름, 도구는 선택으로, 최근 서명에 push.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import type { ImageObject, InkObject, TextObject } from "../core/objects.ts";
import { createAssetStore } from "./asset-store.ts";
import type { ConvertedImage } from "./image-client.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { insertFailedText } from "./object-text.ts";
import { createRecentSignatures, type SignatureTemplate } from "./recent-signatures.ts";
import { placeSignature, placeUploadedSignature, type SignatureInsertDeps } from "./signature-insert.ts";
import { A4_GEOMETRY, openedStore, presentOf } from "./test-support/object-fixtures.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

function setup(geometry: PageGeometry = A4_GEOMETRY) {
  const store = openedStore();
  const assets = createAssetStore();
  const geometryOf = (page: string) => (page.startsWith("a:") ? geometry : undefined);
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf, now: () => 0, assets });
  const recent = createRecentSignatures();
  const reports: string[] = [];
  const deps: SignatureInsertDeps = { store, objects, recent, geometryOf, report: (t) => reports.push(t) };
  return { store, assets, objects, recent, reports, deps };
}

function bitmap(): ImageBitmap & { closed: number } {
  const b = { width: 4, height: 2, closed: 0, close() { b.closed++; } };
  return b as unknown as ImageBitmap & { closed: number };
}

const converted = (b = bitmap()): ConvertedImage => ({ payload: { format: "png", bytes: new Uint8Array([1, 2]), width: 400, height: 100 }, bitmap: b, downscaledFrom: null });
const ink: SignatureTemplate = { kind: "ink", strokes: [[0, 0, 1, 1]], aspect: 3 };

test("그린 서명: 쪽 가운데에 넣고 고르며, 최근 서명 맨 앞에 둔다", () => {
  const s = setup();
  const id = placeSignature(s.deps, "a:0", ink, null)!;
  const o = presentOf(s.store).objects[id] as InkObject;
  assert.equal(o.kind, "ink");
  assert.deepEqual([o.frame.cx, o.frame.cy, o.frame.w, o.frame.h], [297.5, 421, 150, 50]);
  assert.deepEqual(s.store.getState().objectSel, { page: "a:0", ids: [id] });
  assert.deepEqual(s.recent.list(), [ink]);
  assert.deepEqual(presentOf(s.store).layers["a:0"], [id]);
});

test("넣은 뒤 도구는 선택으로 — 켜 두는 도구(그리기)였어도", () => {
  const s = setup();
  s.objects.setTool("draw");
  const id = placeSignature(s.deps, "a:0", ink, null);
  assert.ok(id !== null);
  assert.equal(s.store.getState().tool, "select");
  assert.deepEqual(s.store.getState().objectSel.ids, [id], "선택은 그대로 넣은 개체");
});

test("글자 서명: 잰 값으로 pen-400 텍스트", () => {
  const s = setup();
  const id = placeSignature(s.deps, "a:0", { kind: "text", text: "홍길동" }, { width: 100, height: 44.8, lineCount: 1, fallbackChars: 0, missingChars: 0 })!;
  const o = presentOf(s.store).objects[id] as TextObject;
  assert.deepEqual([o.font, o.size, o.text, o.frame.w, o.frame.h], ["pen-400", 32, "홍길동", 102, 44.8]);
  assert.deepEqual(s.recent.list(), [{ kind: "text", text: "홍길동" }]);
});

test("올린 그림: addImage 로 창고에 두고 넣은 뒤, 그 자산 번호와 비율(400/100)로 최근 서명에 둔다", () => {
  const s = setup();
  const b = bitmap();
  const id = placeUploadedSignature(s.deps, "a:0", converted(b))!;
  const o = presentOf(s.store).objects[id] as ImageObject;
  assert.deepEqual([o.frame.w, o.frame.h], [150, 37.5]);
  assert.equal(s.assets.get(o.asset)?.bitmap, b, "bitmap 은 창고가 쥔다(닫지 않는다)");
  assert.equal(b.closed, 0);
  assert.deepEqual(s.recent.list(), [{ kind: "image", asset: o.asset, aspect: 4 }]);
  assert.deepEqual(s.store.getState().objectSel.ids, [id]);
});

test("최근 그림 서명을 다시 넣으면 같은 자산을 가리키는 새 개체(그림을 다시 풀지 않는다)", () => {
  const s = setup();
  const first = placeUploadedSignature(s.deps, "a:0", converted())!;
  const asset = (presentOf(s.store).objects[first] as ImageObject).asset;
  const again = placeSignature(s.deps, "a:1", s.recent.list()[0]!, null)!;
  const o = presentOf(s.store).objects[again] as ImageObject;
  assert.notEqual(again, first);
  assert.equal(o.asset, asset);
  assert.equal(s.recent.list().length, 1, "같은 서명 — 맨 앞 그대로");
});

test("돌린 쪽(90°): 상자 각 270(화면에서 똑바로)", () => {
  const s = setup({ box: [0, 0, 612, 792], userUnit: 1, rotation: 90 });
  const id = placeSignature(s.deps, "a:0", ink, null)!;
  assert.equal((presentOf(s.store).objects[id] as InkObject).frame.angle, 270);
});

test("넣지 못하면(없는 쪽) 까닭을 알리고 최근 서명에 두지 않는다. 올린 그림은 놓는다(bitmap 닫음)", () => {
  const s = setup();
  assert.equal(placeSignature(s.deps, "zz:0", ink, null), null);
  const b = bitmap();
  assert.equal(placeUploadedSignature(s.deps, "zz:0", converted(b)), null);
  assert.deepEqual(s.reports, [insertFailedText("그린 서명"), insertFailedText("그림 서명")]);
  assert.deepEqual(s.recent.list(), []);
  assert.equal(b.closed, 1);
});

test("편집이 막혔으면(끼워 넣는 중) 그 까닭을 알린다", () => {
  const s = setup();
  s.store.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
  const why = s.objects.blockReason();
  assert.ok(why !== null);
  assert.equal(placeSignature(s.deps, "a:0", ink, null), null);
  assert.deepEqual(s.reports, [why]);
});

// ── 과제 17 수정 1회차: 최근 서명에 두는 시점(검토 Minor 2)·add 거절 분기(변이 S9) ──

test("넣기가 미리보기 실패로 롤백되면(A12 — object-rollback) 최근 서명에서 거두고 앞 목록으로 돌린다", () => {
  const s = setup();
  placeSignature(s.deps, "a:0", { kind: "text", text: "앞" }, { width: 10, height: 10, lineCount: 1, fallbackChars: 0, missingChars: 0 });
  const id = placeSignature(s.deps, "a:0", ink, null)!;
  assert.deepEqual(s.recent.list().map((t) => t.kind), ["ink", "text"]);
  s.store.dispatch({ type: "object-rollback", expected: presentOf(s.store), reason: "엔진" });
  assert.equal(presentOf(s.store).objects[id], undefined, "롤백됨");
  assert.deepEqual(s.recent.list(), [{ kind: "text", text: "앞" }], "롤백된 서명은 남지 않는다");
});

test("올린 그림 서명이 롤백되면 거두어 그 자산도 붙잡지 않는다", () => {
  const s = setup();
  placeUploadedSignature(s.deps, "a:0", converted());
  assert.equal(s.recent.assets().size, 1);
  s.store.dispatch({ type: "object-rollback", expected: presentOf(s.store), reason: "엔진" });
  assert.deepEqual(s.recent.list(), []);
  assert.equal(s.recent.assets().size, 0);
});

test("사용자가 실행 취소한 넣기는 최근 서명에 남는다(롤백만 거둔다)", () => {
  const s = setup();
  placeSignature(s.deps, "a:0", ink, null);
  s.store.dispatch({ type: "undo" });
  assert.deepEqual(s.recent.list(), [ink]);
  s.store.dispatch({ type: "redo" });
  assert.deepEqual(s.recent.list(), [ink]);
});

test("넣은 뒤 다른 조작이 commit 되면 그 뒤의 롤백은 그 조작을 되돌린 것 — 서명은 남는다", () => {
  const s = setup();
  const id = placeSignature(s.deps, "a:0", ink, null)!;
  const o = presentOf(s.store).objects[id] as InkObject;
  assert.ok(s.objects.change({ [id]: { ...o, opacity: 0.5 } }));
  s.store.dispatch({ type: "object-rollback", expected: presentOf(s.store), reason: "엔진" });
  assert.ok(presentOf(s.store).objects[id] !== undefined);
  assert.deepEqual(s.recent.list(), [ink]);
});

test("이미 맨 앞인 서명을 다시 넣고 그 넣기가 롤백돼도 앞서 넣은 서명은 남는다", () => {
  const s = setup();
  placeSignature(s.deps, "a:0", ink, null);
  placeSignature(s.deps, "a:1", ink, null);
  s.store.dispatch({ type: "object-rollback", expected: presentOf(s.store), reason: "엔진" });
  assert.deepEqual(s.recent.list(), [ink]);
});

test("쪽은 있는데 add 가 거절하면 까닭을 알리고 최근 서명에 두지 않는다(그림도 — 변이 S9)", () => {
  const s = setup();
  const deps: SignatureInsertDeps = { ...s.deps, objects: { ...s.objects, add: () => null, addImage: () => null, blockReason: () => null, setTool: s.objects.setTool } };
  assert.equal(placeSignature(deps, "a:0", ink, null), null);
  assert.equal(placeUploadedSignature(deps, "a:0", converted()), null);
  assert.deepEqual(s.reports, [insertFailedText("그린 서명"), insertFailedText("그림 서명")]);
  assert.deepEqual(s.recent.list(), []);
});

test("넣은 직후 다른 문서를 열면 그만 본다 — 최근 서명은 그대로(과제 17 수정 3회차, 변이 W3: 문서 바뀜 조건)", () => {
  const s = setup();
  placeSignature(s.deps, "a:0", ink, null);
  // 열기 흐름(read-run → open-finish)의 동작 차례 그대로: 읽기 시작에서 문서가 비고(그때 그만 본다) 열기 끝에 새 문서.
  // "opened" 는 여는 단계에서만 받으므로(app-reduce.ts) 문서가 비지 않은 채 다른 문서로 바뀌는 길은 없다 — watchRollback 의
  // sourceId 비교는 그 길이 생길 때를 위한 방어다(변이 W3 는 지금 동작과 같은 변이)
  const doc = makeOpenDoc({ sourceId: "b", pageCount: 2 });
  s.store.dispatch({ type: "check-started", name: doc.name });
  s.store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  s.store.dispatch({ type: "read-finished" });
  s.store.dispatch({ type: "opened", doc });
  assert.equal(s.store.getState().doc?.sourceId, "b");
  assert.deepEqual(s.recent.list().map((t) => t.kind), ["ink"], "다른 문서를 연 것은 롤백이 아니다");
});
