// 과제 10 무작위 시험: 개체 편집(넣기·바꾸기·옮기기·지우기·복제·순서·잘라내기·붙여넣기)·쪽 편집·실행 취소·다시 실행·롤백·선택·도구를
// 섞은 판을 수천 번 돌려 다음을 확인한다.
//  - 상태 불변식(checkObjectInvariants)과 개체 선택의 일관성이 늘 참
//  - 실행 취소 한 번 = 사용자 동작 하나: 합치기 규칙(같은 키·1,000ms·그 사이 다른 동작 없음)에 맞을 때만 칸이 늘지 않는다
//  - 자산 창고: 이력(또는 클립보드)이 가리키는 그림은 늘 있고, 그 밖의 그림은 남지 않는다(누수 없음)
//  - 실행 취소를 끝까지 하면 처음 상태, 다시 실행을 끝까지 하면 실행 취소 전 상태
import { test } from "node:test";
import assert from "node:assert/strict";
import { assetsInHistory } from "../core/asset-usage.ts";
import { moveObject } from "../core/object-geometry.ts";
import { checkObjectInvariants, type OrderMove } from "../core/object-ops.ts";
import type { History } from "../core/history.ts";
import type { DocState } from "../core/doc-state.ts";
import { watchAssetRelease } from "./asset-release.ts";
import { createAssetStore } from "./asset-store.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { createPageEdit } from "./page-edit.ts";
import type { AppStore } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, image, line, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

/** 재현 가능한 난수(mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GAMES = 2000;
const STEPS = 40;

interface Game {
  store: AppStore;
  r: () => number;
  pick: <T>(list: readonly T[]) => T | undefined;
  clock: { t: number };
  put: Set<string>;
  merge: { key: string; at: number } | null;
}

const history = (g: Game): History<DocState> => g.store.getState().doc!.history;

function checkState(g: Game, assets: ReturnType<typeof createAssetStore>, clipboard: ReturnType<typeof createObjectClipboard>, label: string): void {
  const s = g.store.getState();
  const present = s.doc!.history.present;
  assert.equal(checkObjectInvariants(present), null, label);
  const sel = s.objectSel;
  if (sel.ids.length > 0) {
    assert.notEqual(sel.page, null, label);
    for (const id of sel.ids) assert.ok(present.layers[sel.page!]?.includes(id), `${label}: 선택 ${id} 가 ${sel.page} 에 없다`);
  }
  const used = assetsInHistory(s.doc!.history);
  const kept = new Set([...used, ...clipboard.assets()]);
  for (const id of used) assert.notEqual(assets.get(id), undefined, `${label}: 이력이 쓰는 ${id} 를 놓았다`);
  for (const id of g.put) if (!kept.has(id)) assert.equal(assets.get(id), undefined, `${label}: 쓰지 않는 ${id} 가 남았다`);
}

/** 개체 하나 고르기(그 쪽과 함께) */
function someObject(g: Game): { page: string; id: string } | null {
  const present = presentOf(g.store);
  const page = g.pick(Object.keys(present.layers));
  if (page === undefined) return null;
  const id = g.pick(present.layers[page]!);
  return id === undefined ? null : { page, id };
}

function runGame(seed: number): void {
  const r = rng(seed);
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const g: Game = { store, r, pick: (l) => (l.length === 0 ? undefined : l[Math.floor(r() * l.length)]), clock: { t: 0 }, put: new Set(), merge: null };
  const ids = createObjectIds();
  const clipboard = createObjectClipboard();
  const assets = createAssetStore();
  watchAssetRelease(store, assets, () => clipboard.assets());
  const edit = createObjectEdit(store, { ids, clipboard, geometryOf: allA4, now: () => g.clock.t });
  const pages = createPageEdit(store);
  const start = presentOf(store);

  for (let step = 0; step < STEPS; step++) {
    g.clock.t += Math.floor(r() * 1500);
    const pastBefore = history(g).past.length;
    const presentBefore = presentOf(store);
    const stateBefore = store.getState();
    const op = Math.floor(r() * 16);
    let mergeKey: string | null = null;
    const target = someObject(g);
    switch (op) {
      case 0:
        edit.add(g.pick(presentOf(store).order)!, r() < 0.5 ? rect(r() * 500, r() * 800) : line(10, 10, 20 + r() * 100, 30));
        break;
      case 1: {
        const asset = ids.asset();
        assets.put(asset, { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
        g.put.add(asset);
        edit.add(g.pick(presentOf(store).order)!, image(asset, r() * 500, r() * 800));
        break;
      }
      case 2:
        if (target !== null) {
          mergeKey = `move:${target.id}`;
          const obj = presentOf(store).objects[target.id]!;
          edit.change({ [target.id]: moveObject(obj, 3, -2) }, { key: mergeKey });
        }
        break;
      case 3:
        if (target !== null) {
          mergeKey = `nudge:${target.id}`;
          edit.nudge([target.id], g.pick(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const)!, r() < 0.3);
        }
        break;
      case 4:
        if (target !== null) edit.remove([target.id]);
        break;
      case 5:
        if (target !== null) edit.duplicate([target.id]);
        break;
      case 6:
        if (target !== null) edit.reorder([target.id], g.pick(["forward", "backward", "front", "back"] as OrderMove[])!);
        break;
      case 7:
        if (target !== null) edit.copy([target.id], r() < 0.5);
        break;
      case 8:
        edit.paste(g.pick(presentOf(store).order)!);
        break;
      case 9:
        pages.remove([g.pick(presentOf(store).order)!]);
        break;
      case 10:
        pages.rotate(r() < 0.5 ? 90 : -90, [g.pick(presentOf(store).order)!]);
        break;
      case 11:
        if (r() < 0.5) pages.addBlank();
        else pages.move([g.pick(presentOf(store).order)!], null);
        break;
      case 12:
        store.dispatch({ type: "undo" });
        break;
      case 13:
        store.dispatch({ type: "redo" });
        break;
      case 14: {
        const s = store.getState();
        store.dispatch({ type: "object-rollback", expected: s.lastObjectCommit ?? s.doc!.history.present, reason: "r" });
        break;
      }
      default:
        if (r() < 0.5 && target !== null) edit.select(target.page, [target.id]);
        else edit.setTool(g.pick(["select", "rect", "draw", "highlight"] as const)!);
    }
    const label = `seed ${seed} step ${step} op ${op}`;
    // 실행 취소 한 번 = 동작 하나: 합칠 수 있는 바꾸기만 칸을 늘리지 않을 수 있다
    const changed = presentOf(store) !== presentBefore;
    if (changed && (op <= 8 || (op >= 9 && op <= 11))) {
      const mayMerge = mergeKey !== null && g.merge !== null && g.merge.key === mergeKey && g.clock.t - g.merge.at <= 1000;
      assert.equal(history(g).past.length, Math.min(200, pastBefore + (mayMerge ? 0 : 1)), `${label}: 칸 수`);
    }
    // 합치기 모형(구현과 따로 센다): 합칠 수 있는 commit 만 다음 합치기의 앞이 된다. 복사(상태 알림만)와 아무것도 바꾸지 않은 동작은
    // 그대로 두고, 그 밖에 앱 상태를 바꾼 모든 동작(실행 취소·다시 실행·롤백·선택·도구·합치지 않는 commit·쪽 편집)은 끊는다
    if (mergeKey !== null && changed) g.merge = { key: mergeKey, at: g.clock.t };
    else if (!(op === 7 && !changed) && store.getState() !== stateBefore) g.merge = null;
    checkState(g, assets, clipboard, label);
  }

  // 실행 취소를 끝까지 → 처음 상태. 그만큼 다시 실행 → 실행 취소 전 상태(판이 실행 취소로 끝났으면 그 뒤에도 다시 실행할 칸이 남는다)
  const end = presentOf(store);
  let undone = 0;
  while (history(g).past.length > 0) {
    store.dispatch({ type: "undo" });
    undone += 1;
    checkState(g, assets, clipboard, `seed ${seed} undo`);
  }
  assert.equal(presentOf(store), start, `seed ${seed}: 처음 상태`);
  for (let i = 0; i < undone; i++) store.dispatch({ type: "redo" });
  assert.equal(presentOf(store), end, `seed ${seed}: 다시 실행 끝`);
  checkState(g, assets, clipboard, `seed ${seed} redo`);
}

test(`무작위 ${GAMES}판 × ${STEPS}걸음: 불변식·칸 수·자산 수명·끝까지 실행 취소`, () => {
  for (let seed = 1; seed <= GAMES; seed++) runGame(seed);
});
