// 과제 11 검토 Minor 1·2·3·5: ThumbDrag 의 사건 순서(가짜 DOM). 상태 기계 밖에서 생기는 순서 문제 — 떼기가 오지 않는 취소 뒤의
// click 삼키기, 패널 밖 누름, 끄는 동안의 휠 스크롤, 끄는 항목 표시 — 를 본다.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SELECTION, type Selection } from "../core/selection.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { FakeElement, fakeEvent, installFakeDom } from "./test-support/fake-drag-dom.ts";
import { ThumbDrag, type DragDeps, type DragElements } from "./thumb-drag.ts";
import type { ThumbSelectActions } from "./useThumbKeys.ts";

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => void (dom = installFakeDom()));
afterEach(() => dom.restore());

/** 패널(0~600) 안의 목록과 썸네일 n 개(li 에 data-thumb-id) */
function setup(opts: { n?: number; selection?: Selection } = {}) {
  const n = opts.n ?? 5;
  const pane = new FakeElement();
  const list = pane.append(new FakeElement());
  const items = Array.from({ length: n }, (_, i) => {
    const li = list.append(new FakeElement());
    li.dataset.thumbId = `a:${i}`;
    li.dataset.thumbPos = String(i);
    li.rect = { left: 0, top: 0, right: 200, bottom: 0, height: 150 };
    return li;
  });
  const [line, badge] = [new FakeElement(), new FakeElement()];
  const drops: [readonly string[], string | null][] = [];
  const actions = { moveBlocked: () => null, dropPages: (ids: readonly string[], before: string | null) => drops.push([ids, before]) } as unknown as ThumbSelectActions;
  const views = items.map((_, i) => ({ id: `a:${i}` }) as ViewPage);
  const deps = { views, geo: { pages: [], known: () => true, ensure: () => {} }, selection: opts.selection ?? EMPTY_SELECTION, actions };
  const drag = new ThumbDrag({ pane, list, line, badge } as unknown as DragElements, () => deps as unknown as DragDeps);
  const send = (type: string, fields: Record<string, unknown> = {}, target?: EventTarget) => {
    const e = fakeEvent(type, fields, target);
    dom.win.dispatchEvent(e);
    return e;
  };
  /** 썸네일 i 를 눌러 아래로 끌어 끌기를 시작한다 */
  const startDrag = (i = 0) => {
    send("pointerdown", { clientX: 50, clientY: 100 }, items[i]);
    send("pointermove", { clientX: 50, clientY: 140 });
  };
  const click = (target: EventTarget = new FakeElement()) => send("click", {}, target);
  return { pane, list, items, line, drag, send, startDrag, click, drops };
}

test("pointercancel(뒤에 떼기 없음) 뒤 패널 밖의 첫 click 은 삼키지 않는다(Minor 1)", () => {
  const t = setup();
  t.startDrag();
  assert.ok("dragging" in t.pane.dataset);
  t.send("pointercancel");
  assert.ok(!("dragging" in t.pane.dataset), "표시가 걷혔다");
  const outside = new FakeElement();
  t.send("pointerdown", {}, outside);
  t.send("pointerup", { clientX: 900, clientY: 900 });
  assert.equal(t.click(outside).defaultPrevented, false);
});

test("Esc 취소 뒤 떼기를 놓쳤어도(창 밖에서 뗌) 다음 패널 밖 누름이 풀어 그 click 을 삼키지 않는다(Minor 1)", () => {
  const t = setup();
  t.startDrag();
  t.send("keydown", { key: "Escape" });
  const outside = new FakeElement();
  t.send("pointerdown", {}, outside);
  t.send("pointerup", { clientX: 900, clientY: 900 });
  assert.equal(t.click(outside).defaultPrevented, false);
});

test("Esc 취소 뒤 그 떼기의 click 은 삼킨다(끌고 나서 선택이 바뀌지 않게) — 한 번만", async () => {
  const t = setup();
  t.startDrag();
  t.send("keydown", { key: "Escape" });
  t.send("pointerup", { clientX: 50, clientY: 140 });
  assert.equal(t.click(t.items[0]).defaultPrevented, true);
  assert.equal(t.click(t.items[0]).defaultPrevented, false);
});

test("놓으면 편집 한 번과 그 click 하나 삼킴, 표시는 모두 걷힘", async () => {
  const t = setup();
  t.startDrag(0);
  t.send("pointermove", { clientX: 50, clientY: 560 });
  dom.flush();
  t.send("pointerup", { clientX: 50, clientY: 560 });
  assert.equal(t.drops.length, 1);
  assert.equal(t.click(t.items[0]).defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.click(t.items[0]).defaultPrevented, false, "삼키기는 다음 작업까지 남지 않는다");
  assert.ok(!("dragging" in t.pane.dataset));
  assert.ok(t.items.every((li) => !("dragged" in li.dataset)));
});

test("끄는 항목 표시(Minor 3): 선택 안의 쪽을 끌면 붙어 있는 선택 항목(li)에만 data-dragged, 목록·패널 자손 규칙 없이", () => {
  const t = setup({ selection: { ids: new Set(["a:1", "a:3"]), anchor: "a:1" } });
  t.startDrag(3);
  assert.deepEqual(t.items.map((li) => "dragged" in li.dataset), [false, true, false, true, false]);
  assert.equal(t.list.dataset.drag, undefined);
  t.send("keydown", { key: "Escape" });
  assert.ok(t.items.every((li) => !("dragged" in li.dataset)));
});

test("끄는 동안 패널이 휠로 스크롤되면 다음 프레임에 줄을 다시 맞춘다(Minor 2)", () => {
  const t = setup({ n: 40 });
  t.startDrag(0);
  t.send("pointermove", { clientX: 50, clientY: 300 });
  dom.flush();
  const before = t.line.style.transform;
  t.list.rect = { ...t.list.rect, top: -2000 };
  t.pane.scrollTop = 2000;
  t.pane.dispatchEvent(new Event("scroll"));
  assert.equal(dom.pendingFrames(), 1, "스크롤 하나에 프레임 하나");
  dom.flush();
  assert.notEqual(t.line.style.transform, before);
});
