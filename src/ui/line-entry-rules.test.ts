import { test } from "node:test";
import assert from "node:assert/strict";
import type { AppState } from "../app/app-store.ts";
import { createDocState, type DocState } from "../core/doc-state.ts";
import { GESTURE_SKIP } from "./gesture-keys.ts";
import { insideAfter, layerChange, lineHitAccepts, lineHitSkips, lineWatch, type LineWatch } from "./line-entry-rules.ts";

// 원본 쪽 하나(p1)와 빈 쪽 하나(b1)
function docState(): DocState {
  const s = createDocState({ id: "src", name: "a.pdf", byteLength: 3, pageCount: 1 });
  return { ...s, pages: { ...s.pages, b1: { kind: "blank", width: 612, height: 792, rotation: 0 } }, order: [...s.order, "b1"] } as unknown as DocState;
}
const DOC = docState();
const P = DOC.order[0]!;

function app(over: { tool?: AppState["tool"]; viewOnly?: string | null; editLock?: unknown; doc?: DocState | null; sourceId?: string; current?: number } = {}): AppState {
  const present = over.doc === undefined ? DOC : over.doc;
  return {
    tool: over.tool ?? "select",
    editLock: over.editLock ?? null,
    view: { currentPage: over.current ?? 0 },
    doc: present === null ? null : { sourceId: over.sourceId ?? "doc-a", viewOnly: over.viewOnly ?? null, history: { present } },
  } as unknown as AppState;
}

test("lineWatch: 지금 쪽·도구·문서 표지·막힘을 읽는다", () => {
  assert.deepEqual(lineWatch(app()), { page: P, tool: "select", docKey: "doc-a", blocked: false });
  assert.equal(lineWatch(app({ viewOnly: "damaged" })).blocked, true);
  assert.equal(lineWatch(app({ editLock: { kind: "insert" } })).blocked, true);
  assert.deepEqual(lineWatch(app({ doc: null })), { page: null, tool: "select", docKey: null, blocked: true });
});

test("lineHitAccepts: 늦게 온 줄 정보는 그때도 받을 수 있을 때만(I1)", () => {
  const at = { page: P, docKey: "doc-a" };
  assert.equal(lineHitAccepts(app(), false, at), true);
  assert.equal(lineHitAccepts(app({ tool: "highlight" }), false, at), false, "도구를 바꿈");
  assert.equal(lineHitAccepts(app({ viewOnly: "damaged" }), false, at), false, "보기 전용");
  assert.equal(lineHitAccepts(app({ editLock: { kind: "insert" } }), false, at), false, "끼워 넣는 중");
  assert.equal(lineHitAccepts(app({ sourceId: "doc-b" }), false, at), false, "문서가 바뀜");
  assert.equal(lineHitAccepts(app({ doc: { ...DOC, order: DOC.order.filter((p) => p !== P) } }), false, at), false, "쪽이 지워짐");
  assert.equal(lineHitAccepts(app(), false, { page: "b1", docKey: "doc-a" }), false, "빈 쪽");
  assert.equal(lineHitAccepts(app(), true, at), false, "다른 줄을 고치는 중(같은 줄이어도 덮지 않는다 — I2)");
  assert.equal(lineHitAccepts(app({ doc: null }), false, at), false, "문서 없음");
});

test("lineHitSkips: 단추·입력 칸·줄 층 안의 두 번 누르기는 줄로 넘기지 않는다(I2)", () => {
  const el = (inside: string | null) => ({ closest: (sel: string) => (inside !== null && sel === GESTURE_SKIP ? { inside } : null) });
  assert.equal(lineHitSkips(el("line-layer button")), true);
  assert.equal(lineHitSkips(el(null)), false);
  assert.equal(lineHitSkips(null), false);
});

const W = (o: Partial<LineWatch> = {}): LineWatch => ({ page: "p1", tool: "select", docKey: "d", blocked: false, ...o });

test("layerChange: 층이 없으면 아무것도 하지 않는다", () => {
  assert.equal(layerChange(W(), W({ page: "p2" }), { layer: null, drafting: false }), "none");
});

test("layerChange: 쪽이 바뀌면 층이 새 쪽을 따라간다(스펙 5.1), 고치는 중이면 그대로", () => {
  const s = { layer: "p1", drafting: false };
  assert.equal(layerChange(W(), W({ page: "p2" }), s), "follow");
  assert.equal(layerChange(W(), W(), s), "none");
  assert.equal(layerChange(W(), W({ page: "p2" }), { layer: "p1", drafting: true }), "none");
  // 층이 이미 그 쪽이면 옮기지 않는다
  assert.equal(layerChange(W({ page: "p2" }), W(), s), "none");
  // 지금 쪽이 없어지면(문서가 비는 중) 닫는다
  assert.equal(layerChange(W(), W({ page: null }), s), "close");
});

test("layerChange: 도구 바꿈·잠김·보기 전용·문서 바뀜이면 닫는다", () => {
  const s = { layer: "p1", drafting: false };
  assert.equal(layerChange(W(), W({ tool: "text" }), s), "close");
  assert.equal(layerChange(W(), W({ blocked: true }), s), "close");
  assert.equal(layerChange(W(), W({ docKey: "e" }), s), "close");
  // 막힌 채 머무는 동안(이미 닫힌 뒤 다시 켤 수 없다) 쪽만 바뀌어도 닫는다
  assert.equal(layerChange(W({ blocked: true }), W({ blocked: true, page: "p2" }), s), "close");
  // 고치는 중이면 도구·잠김은 쓰는 중 문(과제 13)이 맡는다 — 문서가 바뀔 때만 닫는다
  assert.equal(layerChange(W(), W({ tool: "text" }), { layer: "p1", drafting: true }), "none");
  assert.equal(layerChange(W(), W({ docKey: "e" }), { layer: "p1", drafting: true }), "close");
});

// 수정 2(재검토 I-N1): 다시 읽기 횟수는 읽기를 마친 칸(ready·failed)을 받았을 때만 되돌린다 — 읽는 중(loading) 칸으로는 되돌리지 않는다
test("reloadTries·shouldReload: 늘 끊기는 읽기는 3번에서 멈춘다", async () => {
  const { RELOAD_TRIES, reloadTries, shouldReload } = await import("./line-entry-rules.ts");
  type S = "loading" | "ready" | "failed" | undefined;
  // 가짜 흐름: 읽으면 곧 loading 칸이 들어가고(화면이 한 번 그린다), 끊기면 칸이 지워지고 횟수가 하나 는다
  const run = (outcome: (n: number) => "cancel" | "ready") => {
    let status: S = undefined, tries = 0, loads = 0;
    for (let guard = 0; guard < 50 && shouldReload(true, status, tries); guard++) {
      loads++;
      status = "loading";
      tries = reloadTries(tries, status);
      if (outcome(loads) === "ready") {
        status = "ready";
        tries = reloadTries(tries, status);
        break;
      }
      status = undefined;
      tries += 1;
    }
    return { loads, tries };
  };
  assert.deepEqual(run(() => "cancel"), { loads: RELOAD_TRIES, tries: RELOAD_TRIES });
  assert.deepEqual(run((n) => (n === 2 ? "ready" : "cancel")), { loads: 2, tries: 0 }, "다 읽으면 0 으로");
  assert.equal(reloadTries(2, "failed"), 0);
  assert.equal(reloadTries(2, "loading"), 2);
  assert.equal(reloadTries(2, undefined), 2);
  assert.equal(shouldReload(false, undefined, 0), false, "닫힌 층");
  assert.equal(shouldReload(true, "loading", 0), false, "읽는 중");
});

test("lineButtonBlocked: 층을 켜려고 읽는 동안은 막고, 층이 켜진 채 따라가며 읽는 동안은 끌 수 있다(수정 2)", async () => {
  const { lineButtonBlocked } = await import("./line-entry-rules.ts");
  assert.equal(lineButtonBlocked(false, true, false), true);
  assert.equal(lineButtonBlocked(false, true, true), false);
  assert.equal(lineButtonBlocked(true, false, true), true);
  assert.equal(lineButtonBlocked(false, false, false), false);
});

test("insideAfter: 줄 층이 새로 켜지면 포커스를 층으로 데려간다(수정 1 I1 — 몸통이 붙어 있는 채 다시 켜도)", () => {
  assert.equal(insideAfter(false, true, false), true);
  assert.equal(insideAfter(true, true, false), false);
  assert.equal(insideAfter(true, false, false), false);
  assert.equal(insideAfter(false, false, true), true);
});
