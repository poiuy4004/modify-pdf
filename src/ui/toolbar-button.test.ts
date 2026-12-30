import { test } from "node:test";
import assert from "node:assert/strict";
import { toolbarButtonProps } from "./toolbar-button.ts";

function fakeEvent() {
  let prevented = false;
  return { preventDefault: () => void (prevented = true), get prevented() { return prevented; } };
}

test("비활성: aria-disabled 를 달고, 눌러도 아무 일도 하지 않는다(포커스는 남는다 — disabled 를 쓰지 않는다)", () => {
  let pressed = 0;
  const props = toolbarButtonProps({ disabled: true, onPress: () => pressed++ });
  assert.equal(props["aria-disabled"], true);
  assert.equal("disabled" in props, false);
  const e = fakeEvent();
  props.onClick(e);
  assert.equal(pressed, 0);
  assert.equal(e.prevented, true);
});

test("활성: aria-disabled 없음, 누르면 한 번 부른다", () => {
  let pressed = 0;
  const props = toolbarButtonProps({ disabled: false, onPress: () => pressed++ });
  assert.equal(props["aria-disabled"], undefined);
  props.onClick(fakeEvent());
  assert.equal(pressed, 1);
});
