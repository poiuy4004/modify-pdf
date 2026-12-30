import { test } from "node:test";
import assert from "node:assert/strict";
import { runImageKey, type ImageKeyDeps } from "./image-draw-keys.ts";
import { createImageBusy } from "./image-draw-busy.ts";

// 빈 쪽 하나(200×200, 회전 없음). 쪽 공간 x 10..60, y 10..60 의 그림 — clip 이 있으면 사용자 공간 클립 상자
function deps(over: { sel?: unknown; clip?: unknown; blocked?: string | null; busy?: boolean } = {}) {
  const calls: unknown[][] = [];
  const said: string[] = [];
  const shown: string[] = [];
  const busy = createImageBusy();
  if (over.busy === true) busy.run({ page: "p", draw: 9, delta: null }, () => new Promise(() => {}));
  const info = { draw: 0, name: "Im0", print: "p0", ctm: [50, 0, 0, 50, 10, 10], clip: over.clip ?? { kind: "none" }, abilities: { transform: over.clip ? "inside-clip" : "free", remove: true, replace: true }, width: 8, height: 8, ref: null, mask: "none", filter: null };
  const state = {
    imageSel: over.sel === undefined ? { page: "p", draw: 0 } : over.sel,
    doc: { history: { present: { pages: { p: { kind: "blank", width: 200, height: 200, rotation: 0 } }, imageEdits: {} } }, sources: new Map() },
  };
  const d = {
    host: {
      store: { getState: () => state },
      objects: { blockReason: () => over.blocked ?? null },
      report: (t: string) => shown.push(t),
      drawn: {
        draws: { get: () => ({ state: "ready", list: { draws: [info] } }) },
        busy,
        select: (s: unknown) => calls.push(["select", s]),
        flow: {
          change: async (...a: unknown[]) => (calls.push(["change", ...a]), { ok: true }),
          remove: async (...a: unknown[]) => (calls.push(["remove", ...a]), { ok: true, notice: "알림" }),
        },
      },
    },
    announce: (t: string) => said.push(t),
  } as unknown as ImageKeyDeps;
  return { d, calls, said, shown, busy };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("그림 연결이 없거나 고른 그림이 없으면 개체 키로 넘긴다(null). 복제는 그림이 받지 않는다", () => {
  assert.equal(runImageKey({ type: "remove" }, null, { host: { store: { getState: () => ({}) } }, announce: () => {} } as unknown as ImageKeyDeps), null);
  assert.equal(runImageKey({ type: "remove" }, null, deps({ sel: null }).d), null);
  assert.equal(runImageKey({ type: "duplicate" }, null, deps().d), null);
});

test("Esc: 그림 고름을 풀고 '선택을 해제했습니다'", () => {
  const { d, calls, said } = deps();
  assert.equal(runImageKey({ type: "escape" }, null, d), true);
  assert.deepEqual(calls, [["select", null]]);
  assert.deepEqual(said, ["선택을 해제했습니다"]);
});

test("화살표: 화면 방향 1pt(Shift 10pt) 평행 이동을 판정한다 — 판정 중 표시를 거친다", async () => {
  const { d, calls, busy } = deps();
  assert.equal(runImageKey({ type: "nudge", key: "ArrowRight", big: false }, null, d), true);
  assert.deepEqual(busy.get(), { page: "p", draw: 0, delta: [1, 0, 0, 1, 1, 0] });
  await tick();
  assert.deepEqual(calls, [["change", "p", 0, [1, 0, 0, 1, 1, 0]]]);
  assert.equal(busy.get(), null);
  runImageKey({ type: "nudge", key: "ArrowUp", big: true }, null, d);
  await tick();
  assert.deepEqual(calls[1], ["change", "p", 0, [1, 0, 0, 1, 0, 10]]);
});

test("화살표: 클립 밖으로 나가면 판정 없이 거절 문구, 판정 중·편집 막힘이면 받지 않는다", async () => {
  const clipped = deps({ clip: { kind: "rect", box: [10, 10, 60.5, 60] } });
  runImageKey({ type: "nudge", key: "ArrowRight", big: false }, null, clipped.d);
  assert.deepEqual(clipped.calls, []);
  assert.deepEqual(clipped.said, ["클립 밖으로는 옮길 수 없습니다"]);
  const busy = deps({ busy: true });
  assert.equal(runImageKey({ type: "nudge", key: "ArrowLeft", big: false }, null, busy.d), true);
  assert.equal(runImageKey({ type: "remove" }, null, busy.d), true);
  await tick();
  assert.deepEqual(busy.calls, []);
  const blocked = deps({ blocked: "보기 전용입니다" });
  assert.equal(runImageKey({ type: "remove" }, null, blocked.d), true);
  assert.deepEqual(blocked.said, ["보기 전용입니다"]);
});

test("Delete: 지우기를 판정하고, 받으면 고름을 푼다 — notice 는 막대와 같은 보이는 알림(host.report)", async () => {
  const { d, calls, said, shown } = deps();
  assert.equal(runImageKey({ type: "remove" }, null, d), true);
  await tick();
  assert.deepEqual(calls, [["remove", "p", 0], ["select", null]]);
  assert.deepEqual(shown, ["알림"]);
  assert.deepEqual(said, []);
});

/** 시험용 DOM 요소: closest(`[속성]`)는 자기에게 그 속성이 있으면 자기, getAttribute 는 속성 값(노드에는 Element 가 없어 잠시 바꿔 끼운다) */
class FakeElement {
  readonly attrs: Readonly<Record<string, string>>;
  constructor(attrs: Readonly<Record<string, string>>) {
    this.attrs = attrs;
  }
  closest(sel: string): FakeElement | null {
    return Object.hasOwn(this.attrs, sel.slice(1, -1)) ? this : null;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
}
function withElement<T>(run: () => T): T {
  const g = globalThis as { Element?: unknown };
  const before = g.Element;
  g.Element = FakeElement;
  try {
    return run();
  } finally {
    g.Element = before;
  }
}

// 최종 검토 앱 M7: 그림을 고른 채 고르지 않은 개체 요소(또는 다른 그림 요소)에 포커스가 있으면 화살표·Delete 는 그림이 아니라 그 요소의 키다
test("포커스가 고르지 않은 개체 요소·다른 그림 요소에 있으면 화살표·Delete 는 그림이 받지 않는다(null) — 고른 그림 요소·막대·문서 영역이면 받는다", async () => {
  const el = (attrs: Record<string, string>) => new FakeElement(attrs) as unknown as EventTarget;
  const object = el({ "data-object-id": "o1", "data-object-page": "p" });
  const otherImage = el({ "data-image-draw": "1", "data-image-page": "p" });
  const sameImage = el({ "data-image-draw": "0", "data-image-page": "p" });
  const bar = el({ role: "toolbar" });
  for (const target of [object, otherImage]) {
    const { d, calls } = deps();
    withElement(() => {
      assert.equal(runImageKey({ type: "nudge", key: "ArrowRight", big: false }, target, d), null);
      assert.equal(runImageKey({ type: "remove" }, target, d), null);
    });
    assert.deepEqual(calls, []);
  }
  for (const target of [sameImage, bar]) {
    const { d, calls } = deps();
    withElement(() => assert.equal(runImageKey({ type: "nudge", key: "ArrowRight", big: false }, target, d), true));
    await tick();
    assert.equal(calls[0]![0], "change");
  }
});
