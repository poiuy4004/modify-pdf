import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import { focusedArea, redactKeyCommand, runRedactKey } from "./redact-keys.ts";
import { redactHarness, type RedactHarnessOptions } from "./test-support/redact-harness.ts";

const key = (k: string, mods: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) =>
  ({ key: k, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods });

/** 가짜 영역 요소: closest 로 자기(data-redact-id)와 층(data-redact-page)을 찾는다 */
function areaEl(page: string, id: number) {
  const layer = { getAttribute: (n: string) => (n === "data-redact-page" ? page : null) };
  const el = {
    getAttribute: (n: string) => (n === "data-redact-id" ? String(id) : null),
    closest: (sel: string) => (sel === "[data-redact-id]" ? el : sel === "[data-redact-page]" ? layer : null),
  };
  return el;
}
const elsewhere = { closest: () => null, getAttribute: () => null };

function rig(opts: RedactHarnessOptions = {}) {
  const t = redactHarness(opts);
  const run = (k: ReturnType<typeof key>, target: unknown = areaEl("p", 1)) => {
    const cmd = redactKeyCommand(k);
    return cmd === null ? null : runRedactKey(cmd, target as EventTarget, { host: t.ctx.host, geometryOf: () => t.geometry });
  };
  return { ...t, run };
}

test("redactKeyCommand: 화살표(Shift 10pt)·Alt+Shift+화살표 크기·Delete/Backspace, 그 밖·다른 수정 키는 null", () => {
  assert.deepEqual(redactKeyCommand(key("ArrowLeft")), { type: "move", key: "ArrowLeft", big: false });
  assert.deepEqual(redactKeyCommand(key("ArrowUp", { shiftKey: true })), { type: "move", key: "ArrowUp", big: true });
  assert.deepEqual(redactKeyCommand(key("ArrowRight", { altKey: true, shiftKey: true })), { type: "resize", key: "ArrowRight" });
  assert.deepEqual(redactKeyCommand(key("Delete")), { type: "remove" });
  assert.deepEqual(redactKeyCommand(key("Backspace")), { type: "remove" });
  assert.equal(redactKeyCommand(key("ArrowLeft", { altKey: true })), null, "Alt+← 는 브라우저 뒤로 가기 — 받지 않는다");
  assert.equal(redactKeyCommand(key("ArrowLeft", { ctrlKey: true })), null);
  assert.equal(redactKeyCommand(key("Delete", { metaKey: true })), null);
  assert.equal(redactKeyCommand(key("a")), null);
});

test("focusedArea: 영역 요소면 쪽·id, 아니면 null", () => {
  assert.deepEqual(focusedArea(areaEl("p", 3) as unknown as EventTarget), { page: "p", id: 3 });
  assert.equal(focusedArea(elsewhere as unknown as EventTarget), null);
  assert.equal(focusedArea(null), null);
});

test("(3) Delete → redact-remove(포커스한 영역), 지웠다고 읽는다", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }, { rect: [10, 10, 50, 50] }] });
  assert.equal(t.run(key("Delete"), areaEl("p", 2)), true);
  assert.deepEqual(t.sent, [{ type: "redact-remove", page: "p", id: 2 }]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.removed]);
});

test("(3) 적용된 영역의 Delete 도 redact-remove(적용을 되돌림 — 알림은 리듀서의 「가리기를 되돌렸습니다」라 여기서 읽지 않는다)", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200], applied: true }] });
  assert.equal(t.run(key("Delete")), true);
  assert.deepEqual(t.sent, [{ type: "redact-remove", page: "p", id: 1 }]);
  assert.deepEqual(t.said, []);
});

test("(3) 화살표 1pt·Shift 10pt 옮기기 — 화면 방향(쪽 공간 y 위라 ↓ 는 y 를 줄인다)", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  t.run(key("ArrowRight"));
  t.run(key("ArrowDown", { shiftKey: true }));
  assert.deepEqual(t.sent, [
    { type: "redact-move", page: "p", id: 1, rect: [101, 100, 301, 200] },
    { type: "redact-move", page: "p", id: 1, rect: [101, 90, 301, 190] },
  ]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.moved, REDACT_AREA_TEXT.moved]);
});

test("(3) 돌린 쪽(90°)에서 → 는 화면 오른쪽 = 쪽 공간 +y", () => {
  const g: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const t = rig({ geometry: g, areas: [{ rect: [100, 100, 300, 200] }] });
  t.run(key("ArrowRight"));
  assert.deepEqual(t.sent, [{ type: "redact-move", page: "p", id: 1, rect: [100, 101, 300, 201] }]);
});

test("(3) Alt+Shift+화살표: → 넓힘·← 좁힘(보이는 오른쪽 변), ↓ 높임(보이는 아래 변 — 쪽 공간 y0)", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  t.run(key("ArrowRight", { altKey: true, shiftKey: true }));
  t.run(key("ArrowDown", { altKey: true, shiftKey: true }));
  assert.deepEqual(t.sent, [
    { type: "redact-move", page: "p", id: 1, rect: [100, 100, 301, 200] },
    { type: "redact-move", page: "p", id: 1, rect: [100, 99, 301, 200] },
  ]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.resized, REDACT_AREA_TEXT.resized]);
});

test("(3) 쪽 끝에 붙어 바뀌지 않으면 보내지 않고 까닭을 읽는다, 1pt 보다 작아지면 줄이지 않는다", () => {
  const t = rig({ areas: [{ rect: [0, 100, 1, 101] }] });
  t.run(key("ArrowLeft"));
  t.run(key("ArrowLeft", { altKey: true, shiftKey: true }));
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.atEdge, REDACT_AREA_TEXT.tooSmall]);
});

test("(3) 적용된 영역은 화살표로 옮기지 않는다(D21) — 까닭을 읽고 키는 먹는다", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200], applied: true }] });
  assert.equal(t.run(key("ArrowRight")), true);
  assert.equal(t.run(key("ArrowRight", { altKey: true, shiftKey: true })), true);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.appliedFixed, REDACT_AREA_TEXT.appliedFixed]);
});

test("(3) 포커스가 영역 요소가 아니면 받지 않는다(A 최종 검토 교훈 — 다른 요소의 키를 가로채지 않는다)", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  assert.equal(t.run(key("Delete"), elsewhere), false);
  assert.equal(t.run(key("ArrowRight"), null), false);
  assert.equal(t.run(key("Delete"), areaEl("p", 9)), false, "없는 영역");
  assert.deepEqual(t.sent, []);
});

test("(3) 편집이 막혔으면 까닭을 읽고 보내지 않는다", () => {
  const t = rig({ blocked: "보기 전용 문서입니다", areas: [{ rect: [100, 100, 300, 200] }] });
  assert.equal(t.run(key("Delete")), true);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.said, ["보기 전용 문서입니다"]);
});
