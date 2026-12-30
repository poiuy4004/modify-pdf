import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_BLOCK_TEXT, IMAGE_REFUSAL_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { ImageAbilities, ImageDrawInfo } from "../core/image-draw-info.ts";
import { barPlacement, imageBarButtons, replaceProgressStep, REPLACE_STEPS, type ReplaceProgress } from "./image-draw-bar-state.ts";

const info = (abilities: ImageAbilities, mask: ImageDrawInfo["mask"] = "none"): ImageDrawInfo => ({
  draw: 0, name: "Im0", print: "p0", ctm: [100, 0, 0, 50, 0, 0], clip: { kind: "none" }, abilities,
  width: 640, height: 480, ref: null, mask, filter: null,
});
const FREE: ImageAbilities = { transform: "free", remove: true, replace: true };

test("imageBarButtons: 할 수 있으면 두 단추 모두 열림", () => {
  const b = imageBarButtons(info(FREE), null, false);
  assert.deepEqual(b, { remove: { disabled: false, why: null }, replace: { disabled: false, why: null } });
});

test("imageBarButtons: 갈 수 없는 그림은 [갈아 끼우기]만 막히고 까닭은 IMAGE_BLOCK_TEXT", () => {
  const mask = imageBarButtons(info({ transform: "free", remove: true, replace: false, why: "image-mask" }, "image-mask"), null, false);
  assert.deepEqual(mask.replace, { disabled: true, why: IMAGE_BLOCK_TEXT["image-mask"] });
  assert.deepEqual(mask.remove, { disabled: false, why: null });
  const flat = imageBarButtons(info({ transform: "none", remove: true, replace: false, why: "degenerate" }), null, false);
  assert.deepEqual(flat.replace, { disabled: true, why: IMAGE_BLOCK_TEXT.degenerate });
});

test("imageBarButtons: 옮기기를 막는 까닭(기울임 등)만 있고 갈기가 되면 [갈아 끼우기]는 열림", () => {
  const b = imageBarButtons(info({ transform: "move-only", remove: true, replace: true, why: "skew" }), null, false);
  assert.deepEqual(b.replace, { disabled: false, why: null });
});

test("imageBarButtons: 까닭이 갈기와 무관한데 갈 수 없으면 — 칠 모양 그림이면 그 문구, 아니면 거절 문구", () => {
  const masked = imageBarButtons(info({ transform: "none", remove: true, replace: false, why: "complex-clip" }, "image-mask"), null, false);
  assert.equal(masked.replace.why, IMAGE_BLOCK_TEXT["image-mask"]);
  const plain = imageBarButtons(info({ transform: "free", remove: true, replace: false }), null, false);
  assert.equal(plain.replace.why, IMAGE_REFUSAL_TEXT.replace);
});

test("imageBarButtons: 편집이 막혔으면(보기 전용·끼워 넣는 중) 두 단추 모두 그 까닭으로 막힘", () => {
  const b = imageBarButtons(info({ transform: "free", remove: true, replace: false, why: "image-mask" }), "보기 전용입니다", false);
  assert.deepEqual(b, { remove: { disabled: true, why: "보기 전용입니다" }, replace: { disabled: true, why: "보기 전용입니다" } });
});

test("imageBarButtons: 판정·갈기 중이면 까닭 없이 즉시 막힘", () => {
  const b = imageBarButtons(info(FREE), null, true);
  assert.deepEqual(b, { remove: { disabled: true, why: null }, replace: { disabled: true, why: null } });
});

test("replaceProgressStep: 두 단계(그림 변환 → 확인), 값은 끝난 단계 수, max 2, 끝나면 곧 닫힌다(max 에 머무르지 않음)", () => {
  assert.equal(REPLACE_STEPS, 2);
  const seen: number[] = [];
  let p: ReplaceProgress | null = null;
  for (const done of [0, 1, 2] as const) {
    p = replaceProgressStep(p, done);
    if (p !== null) seen.push(p.value);
    if (p !== null) assert.ok(p.value < p.max, "max 에 닿은 바는 보이지 않는다");
  }
  assert.deepEqual(seen, [0, 1]);
  assert.equal(p, null);
  assert.deepEqual(replaceProgressStep(null, 0), { value: 0, max: 2, detail: IMAGE_TEXT.stepConvert });
  assert.deepEqual(replaceProgressStep(replaceProgressStep(null, 0), 1), { value: 1, max: 2, detail: IMAGE_TEXT.stepJudge });
});

test("replaceProgressStep: 값은 되돌아가지 않는다(늦게 온 앞 단계 알림은 무시)", () => {
  const one = replaceProgressStep(null, 1)!;
  assert.equal(replaceProgressStep(one, 0), one);
});

const quad = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

test("barPlacement: 그림 위 가운데, 위에 자리가 없으면 아래, 둘 다 없으면 그림 안 위쪽", () => {
  const size = { width: 600, height: 800 };
  assert.deepEqual(barPlacement(quad(100, 200, 300, 400), size, 40), { x: 200, y: 200, side: "above" });
  assert.deepEqual(barPlacement(quad(100, 10, 300, 400), size, 40), { x: 200, y: 400, side: "below" });
  assert.deepEqual(barPlacement(quad(0, 10, 600, 790), size, 40), { x: 300, y: 10, side: "below" });
  assert.deepEqual(barPlacement(quad(-100, -50, 700, 900), size, 40), { x: 300, y: 0, side: "below" }, "쪽보다 큰 그림 — 쪽 위 끝에");
});

test("barPlacement: 가로는 쪽 안으로 죄고, 쪽 위 자리가 없는 그림(넓이 없음)은 쪽 위 가운데", () => {
  const size = { width: 600, height: 800 };
  assert.deepEqual(barPlacement(quad(-300, 300, -100, 400), size, 40), { x: 0, y: 300, side: "above" });
  assert.deepEqual(barPlacement(null, size, 40), { x: 300, y: 0, side: "below" });
});

test("imageBarButtons: 가린 그림(5단계 B1 D28)은 두 단추 모두 그 까닭으로 막는다", () => {
  const b = imageBarButtons(info({ transform: "none", remove: false, replace: false, why: "redacted" }), null, false);
  assert.deepEqual(b, { remove: { disabled: true, why: IMAGE_BLOCK_TEXT.redacted }, replace: { disabled: true, why: IMAGE_BLOCK_TEXT.redacted } });
});
