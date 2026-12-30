import { test } from "node:test";
import assert from "node:assert/strict";
import { colorChoices, parseHexColor, rovingTarget, swatchKey } from "./color-input.ts";

test("parseHexColor: #RRGGBB(대소문자·앞뒤 공백·# 없음 허용) → 소문자, 그 밖은 null", () => {
  assert.equal(parseHexColor("#E53935"), "#e53935");
  assert.equal(parseHexColor("  1e88e5 "), "#1e88e5");
  assert.equal(parseHexColor("＃１Ｅ８８Ｅ５"), "#1e88e5", "전각 입력");
  for (const bad of ["", "#fff", "#12345", "#1234567", "red", "#gg0000", "rgb(0,0,0)"]) assert.equal(parseHexColor(bad), null, bad);
});

test("colorChoices: 없음 선택지를 앞에, 견본 6개", () => {
  const c = colorChoices("선 없음");
  assert.equal(c.length, 7);
  assert.deepEqual(c[0], { color: null, label: "선 없음" });
  assert.equal(colorChoices(undefined).length, 6);
});

test("rovingTarget: 화살표·Home·End 로 앞뒤(끝에서 돌아감), 그 밖 키는 null", () => {
  assert.equal(rovingTarget("ArrowRight", 0, 7), 1);
  assert.equal(rovingTarget("ArrowDown", 6, 7), 0);
  assert.equal(rovingTarget("ArrowLeft", 0, 7), 6);
  assert.equal(rovingTarget("ArrowUp", 3, 7), 2);
  assert.equal(rovingTarget("Home", 3, 7), 0);
  assert.equal(rovingTarget("End", 3, 7), 6);
  assert.equal(rovingTarget("Enter", 3, 7), null);
  assert.equal(rovingTarget("ArrowRight", -1, 7), 0, "고른 것이 없으면 처음부터");
});

test("swatchKey: 기본은 화살표가 옮기며 고른다(radio 관례 — 다른 패널 그대로), confirm 이면 화살표는 포커스만(Space·Enter·누르기로 고른다 — 줄 서식 D21)", () => {
  assert.deepEqual(swatchKey("ArrowRight", 0, 7, false), { focus: 1, pick: true });
  assert.deepEqual(swatchKey("ArrowRight", 0, 7, true), { focus: 1, pick: false });
  // 화살표 셋 → 고르기 0번(판정·이력 0)
  let i = 0, picks = 0;
  for (const k of ["ArrowRight", "ArrowRight", "ArrowDown"]) {
    const r = swatchKey(k, i, 7, true)!;
    i = r.focus;
    if (r.pick) picks++;
  }
  assert.equal(i, 3);
  assert.equal(picks, 0);
  assert.equal(swatchKey("Enter", 3, 7, true), null, "Enter·Space 는 단추 기본 동작(click → 고르기 한 번)에 맡긴다");
  assert.equal(swatchKey(" ", 3, 7, true), null);
  assert.equal(swatchKey("a", 0, 7, false), null);
});
