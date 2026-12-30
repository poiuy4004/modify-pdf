// 과제 10: 그림 자산은 이력 어디에서도(그리고 클립보드·최근 서명에서도) 쓰지 않게 된 것만 놓는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_LIMIT } from "../core/history.ts";
import { deletePages, rotatePages } from "../core/page-ops.ts";
import { onDocumentChange, watchAssetRelease } from "./asset-release.ts";
import { createAssetStore, type StoredImage } from "./asset-store.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { createRecentSignatures } from "./recent-signatures.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, image, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

const png = (): StoredImage => ({ payload: { format: "png", bytes: new Uint8Array([1, 2]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });

function setup() {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const assets = createAssetStore();
  const clipboard = createObjectClipboard();
  const ids = createObjectIds();
  const edit = createObjectEdit(store, { ids, clipboard, geometryOf: allA4, now: () => 0 });
  const stop = watchAssetRelease(store, assets, () => clipboard.assets());
  /** 그림 하나를 창고에 두고 같은 차례에 넣는다(과제 14 의 순서) */
  const placeImage = (page = "a:0") => {
    const asset = ids.asset();
    assets.put(asset, png());
    return { asset, id: edit.add(page, image(asset))! };
  };
  return { store, assets, clipboard, edit, stop, placeImage };
}

test("지운 그림은 실행 취소할 수 있는 동안 남고, 새 commit 으로 다시 할 길이 사라지면 놓는다(누수 없음)", () => {
  const { store, assets, edit, placeImage } = setup();
  const { asset, id } = placeImage();
  edit.remove([id]);
  assert.notEqual(assets.get(asset), undefined, "past 에 있다");
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "undo" });
  assert.equal(presentOf(store).objects[id], undefined, "넣기 전으로");
  assert.notEqual(assets.get(asset), undefined, "future(다시 실행)에 있다");
  store.dispatch({ type: "redo" });
  assert.notEqual(assets.get(asset)?.payload, undefined, "다시 실행으로 돌아온 그림의 바이트가 있다");
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect()); // 새 commit: 다시 실행 가지가 버려진다
  assert.equal(assets.get(asset), undefined, "이력 어디에도 없으니 놓는다");
});

test("이력 한계로 밀려나면 놓는다", () => {
  const { store, assets, edit, placeImage } = setup();
  const { asset, id } = placeImage();
  edit.remove([id]);
  // 넣은 뒤 past = [처음, 그림 있는 상태]. 199칸을 더하면 처음만 밀려나고, 한 칸 더면 그림 있는 상태도 밀려난다
  for (let i = 0; i < HISTORY_LIMIT - 1; i++) store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:1"], 90) });
  assert.notEqual(assets.get(asset), undefined, "아직 past 맨 앞(지운 상태 앞)에 있다");
  store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:1"], 90) });
  assert.equal(assets.get(asset), undefined);
});

test("쪽 지우기로 그림이 사라져도 이력에 있으므로 놓지 않는다", () => {
  const { store, assets, placeImage } = setup();
  const { asset } = placeImage("a:1");
  store.dispatch({ type: "commit", next: deletePages(presentOf(store), ["a:1"]) });
  assert.notEqual(assets.get(asset), undefined);
});

test("클립보드에 있으면 놓지 않는다(잘라낸 뒤 이력에서 밀려나도)", () => {
  const { store, assets, edit, placeImage } = setup();
  const { asset, id } = placeImage();
  edit.copy([id], true);
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect()); // 그림이 든 상태는 모두 이력에서 사라진다
  assert.notEqual(assets.get(asset), undefined, "클립보드가 쥐고 있다");
  edit.paste("a:0");
  assert.equal(presentOf(store).objects[store.getState().objectSel.ids[0]!]?.kind, "image");
});

test("감시를 풀면 놓지 않는다", () => {
  const { store, assets, edit, stop, placeImage } = setup();
  const { asset, id } = placeImage();
  stop();
  edit.remove([id]);
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect());
  assert.notEqual(assets.get(asset), undefined);
});

test("onDocumentChange: 문서를 닫거나 다른 문서로 바꾸면 한 번 부른다(같은 문서의 변화에는 부르지 않는다)", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  let calls = 0;
  onDocumentChange(store, () => void (calls += 1));
  store.dispatch({ type: "current-page", page: 1 });
  store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:0"], 90) });
  assert.equal(calls, 0);
  store.dispatch({ type: "check-started", name: "b.pdf" });
  store.dispatch({ type: "read-started", name: "b.pdf", total: 1 });
  assert.equal(calls, 1, "읽기 시작에서 앞 문서를 놓는다");
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: makeOpenDoc({ sourceId: "b", pageCount: 1 }) });
  assert.equal(calls, 2);
});

// ── 과제 10 수정 1회차(검토 Minor 7): extraKeep 은 집합의 내용으로 본다 ──

/** release 를 부른 횟수를 세는 창고(이력을 훑은 판정 횟수와 같다) */
function countingStore() {
  const inner = createAssetStore();
  const counter = { releases: 0 };
  return { counter, assets: { ...inner, release: (keep: ReadonlySet<string>) => ((counter.releases += 1), inner.release(keep)) } };
}

test("extraKeep 이 매번 새 Set 을 주어도 내용이 같고 이력이 그대로면 다시 판정하지 않는다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const { counter, assets } = countingStore();
  watchAssetRelease(store, assets, () => new Set(["img-9"]));
  assert.equal(counter.releases, 1, "부르는 즉시 한 번");
  for (let i = 0; i < 5; i++) store.dispatch({ type: "current-page", page: i % 2 }); // 이력과 무관한 상태 변화
  assert.equal(counter.releases, 1);
});

test("extraKeep 의 내용이 바뀌면 다시 판정하고, extraChanged 알림만으로도 판정한다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const { counter, assets } = countingStore();
  assets.put("img-1", png());
  let keep: string[] = ["img-1"];
  const listeners = new Set<() => void>();
  watchAssetRelease(store, assets, () => new Set(keep), (cb) => (listeners.add(cb), () => listeners.delete(cb)));
  assert.notEqual(assets.get("img-1"), undefined);
  keep = [];
  for (const cb of listeners) cb(); // 상태 변화 없이 extra 만 바뀜
  assert.equal(counter.releases, 2);
  assert.equal(assets.get("img-1"), undefined);
});

// ── 과제 17: 최근 서명의 그림은 세션 동안 남는다 ──

test("과제 17: 최근 서명에 있는 그림은 이력에서 사라져도 놓지 않고, 셋 밖으로 밀려나면 놓는다. 문서를 바꿔도 남는다(wire-app 과 같은 짜임)", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const assets = createAssetStore();
  const clipboard = createObjectClipboard();
  const ids = createObjectIds();
  const recent = createRecentSignatures();
  const edit = createObjectEdit(store, { ids, clipboard, geometryOf: allA4, now: () => 0 });
  watchAssetRelease(store, assets, () => new Set([...clipboard.assets(), ...recent.assets()]), (l) => recent.subscribe(l));
  onDocumentChange(store, () => assets.release(recent.assets()));
  const asset = ids.asset();
  assets.put(asset, png());
  const id = edit.add("a:0", image(asset))!;
  recent.push({ kind: "image", asset, aspect: 1 });
  edit.remove([id]);
  for (let i = 0; i < HISTORY_LIMIT + 1; i++) store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:1"], 90) });
  assert.notEqual(assets.get(asset), undefined, "이력에 없어도 최근 서명에 있다");
  store.dispatch({ type: "check-started", name: "b.pdf" });
  store.dispatch({ type: "read-started", name: "b.pdf", total: 1 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: makeOpenDoc({ sourceId: "b", pageCount: 1 }) });
  assert.notEqual(assets.get(asset), undefined, "문서를 바꿔도 남는다(다시 넣을 수 있다)");
  for (const text of ["가", "나", "다"]) recent.push({ kind: "text", text });
  assert.equal(assets.get(asset), undefined, "셋 밖으로 밀려나면 놓는다(누수 없음)");
});
