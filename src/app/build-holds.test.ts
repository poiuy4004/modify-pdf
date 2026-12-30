// 과제 10 수정 1회차(검토 Minor 1·3): 진행 중인 결과 파일 만들기(내려받기·추출·나누기)가 쓰는 상태의 그림은 끝날 때까지 놓지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { assetsInHistory } from "../core/asset-usage.ts";
import type { DocState } from "../core/doc-state.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AssetPayload, BuildOutput } from "../engine/protocol.ts";
import { watchAssetRelease } from "./asset-release.ts";
import { createAssetStore, type StoredImage } from "./asset-store.ts";
import { createBuildHolds } from "./build-holds.ts";
import { planDownload } from "./download.ts";
import { payloadForState } from "./engine-payload.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { runExport } from "./export-run.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { createSplitter } from "./split-run.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, image, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 6; i++) await tick();
};
const png = (): StoredImage => ({ payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
const output = (): BuildOutput => ({
  bytes: new Uint8Array([1]).buffer, identity: false, notices: [],
  detail: { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 },
});

/** build 마다 짐을 적고, 끝내기는 시험이 정한다 */
function lateEngine() {
  const builds: Array<{ state: DocState; payload: AssetPayload | undefined; resolve(o: BuildOutput): void; reject(e: unknown): void }> = [];
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state, _opts, payload) => new Promise<BuildOutput>((resolve, reject) => void builds.push({ state, payload, resolve, reject })),
    cancelBuild: () => {},
  };
  return { engine, builds };
}

function setup(pageCount = 2) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount }));
  const assets = createAssetStore();
  const holds = createBuildHolds();
  const ids = createObjectIds();
  const edit = createObjectEdit(store, { ids, clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  watchAssetRelease(store, assets, () => holds.assets(), holds.subscribe);
  const payload = (s: DocState) => payloadForState(s, assets, NO_FONTS);
  return { store, assets, holds, edit, payload };
}

test("내려받는 동안 그 상태가 이력에서 빠져도 그림을 놓지 않고, 저장 지점이 된 뒤에도 창고에 있다(창고 ⊇ assetsInHistory)", async () => {
  const { store, assets, holds, edit, payload } = setup();
  assets.put("img-1", png());
  edit.add("a:0", image("img-1"));
  const downloading = presentOf(store);
  const { engine, builds } = lateEngine();
  const run = runExport({ store, engine, save: () => {}, payload, hold: holds.hold }, "download", planDownload);
  await tick();
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect()); // 다시 실행 가지가 버려진다 — 만드는 중이라 그림은 남아야 한다
  assert.notEqual(assets.get("img-1"), undefined, "만드는 중인 상태가 쓴다");
  builds[0]!.resolve(output());
  await run;
  const h = store.getState().doc!.history;
  assert.equal(h.saved, downloading);
  for (const id of assetsInHistory(h)) assert.notEqual(assets.get(id), undefined, `${id} 가 창고에 있다`);
});

test("만들기가 실패하거나 끝나면 붙잡기를 풀어, 이력 어디에도 없는 그림은 놓인다", async () => {
  const { store, assets, holds, edit, payload } = setup();
  assets.put("img-1", png());
  edit.add("a:0", image("img-1"));
  const { engine, builds } = lateEngine();
  const run = runExport({ store, engine, save: () => {}, payload, hold: holds.hold }, "download", planDownload);
  await tick();
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect());
  builds[0]!.reject(new Error("x"));
  await run;
  assert.equal(holds.assets().size, 0);
  assert.equal(assets.get("img-1"), undefined, "실패한 만들기의 상태는 저장 지점이 아니므로 놓는다");
});

test("나누는 동안 이력이 바뀌어 그림이 이력에서 빠져도 뒤 조각은 그 그림을 싣는다(검토 Minor 3)", async () => {
  const { store, assets, holds, edit, payload } = setup();
  assets.put("img-1", png());
  edit.add("a:0", image("img-1"));
  assets.put("img-2", png());
  edit.add("a:1", image("img-2"));
  const { engine, builds } = lateEngine();
  const s = createSplitter({ store, engine, save: () => {}, payload, hold: holds.hold });
  s.open();
  s.start({ kind: "each" });
  await settle();
  // 나누는 중의 이력 변화(저장소 수준 — 화면은 모달이라 막지만 흐름은 열어 둔다): 두 넣기를 되돌리고 새 commit
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "undo" });
  edit.add("a:1", rect());
  assert.notEqual(assets.get("img-2"), undefined, "나누는 중인 상태가 쓴다");
  builds[0]!.resolve(output());
  await settle();
  assert.equal(builds.length, 2, "뒤 조각도 만든다");
  assert.deepEqual(Object.keys(builds[1]!.payload!.images), ["img-2"]);
  builds[1]!.resolve(output());
  await settle();
  assert.equal(store.getState().split.error, null);
  assert.equal(assets.get("img-2"), undefined, "끝나면 놓인다(나누기는 저장 지점을 옮기지 않는다)");
});

test("붙잡기: 같은 상태를 둘이 붙잡으면 둘 다 풀어야 빠지고, 풀기를 두 번 불러도 한 번만 센다", () => {
  const holds = createBuildHolds();
  const store = openedStore();
  const assets = createAssetStore();
  assets.put("img-1", png());
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  edit.add("a:0", image("img-1"));
  const state = presentOf(store);
  let notified = 0;
  holds.subscribe(() => void (notified += 1));
  const a = holds.hold(state);
  const b = holds.hold(state);
  assert.deepEqual([...holds.assets()], ["img-1"]);
  a();
  a();
  assert.deepEqual([...holds.assets()], ["img-1"], "b 가 아직 쥐고 있다");
  b();
  assert.equal(holds.assets().size, 0);
  assert.equal(notified, 4, "붙잡기 둘·풀기 둘 — 같은 풀기의 두 번째는 알리지 않는다");
});
