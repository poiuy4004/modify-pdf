import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_BAR_TEXT } from "../app/image-edit-text.ts";
import type { ImageFlowResult } from "../app/image-edit-flow.ts";
import { createImageBusy } from "./image-draw-busy.ts";
import { removeImageDraw } from "./image-draw-remove.ts";
import type { ImageDrawWiring } from "./object-host.ts";

function wiring(result: ImageFlowResult) {
  const calls: unknown[][] = [];
  const busy = createImageBusy();
  const seenBusy: unknown[] = [];
  busy.subscribe(() => seenBusy.push(busy.get()));
  const drawn = {
    busy,
    select: (s: unknown) => calls.push(["select", s]),
    flow: { remove: async (...a: unknown[]) => (calls.push(["remove", ...a]), result) },
  } as unknown as ImageDrawWiring;
  const said: string[] = [], shown: string[] = [];
  return { drawn, calls, said, shown, seenBusy, busy, ch: { say: (t: string) => said.push(t), notice: (t: string) => shown.push(t) } };
}
const SEL = { page: "p", draw: 3 };

test("removeImageDraw: 받으면 「그림을 지웠습니다」를 읽고 고름을 푼다, 판정 중 표시는 끝나면 비운다", async () => {
  const w = wiring({ ok: true });
  const r = await removeImageDraw(w.drawn, SEL, null, w.ch);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(w.calls, [["remove", "p", 3], ["select", null]]);
  assert.deepEqual(w.said, [IMAGE_BAR_TEXT.removed]);
  assert.deepEqual(w.shown, []);
  assert.deepEqual(w.seenBusy, [{ page: "p", draw: 3, delta: null }, null]);
});

test("removeImageDraw: notice 는 보이는 알림으로만(키·막대 같은 길)", async () => {
  const w = wiring({ ok: true, notice: "같은 그림" });
  await removeImageDraw(w.drawn, SEL, null, w.ch);
  assert.deepEqual(w.shown, ["같은 그림"]);
  assert.deepEqual(w.said, []);
});

test("removeImageDraw: 실패면 문구를 읽고 고름은 그대로", async () => {
  const w = wiring({ ok: false, text: "못 지움" });
  const r = await removeImageDraw(w.drawn, SEL, null, w.ch);
  assert.deepEqual(r, { ok: false, text: "못 지움" });
  assert.deepEqual(w.said, ["못 지움"]);
  assert.deepEqual(w.calls, [["remove", "p", 3]]);
});

test("removeImageDraw: quiet 면 판정 중 표시에 quiet(막대가 표시), 다른 판정 중이면 아무것도 하지 않고 null", async () => {
  const w = wiring({ ok: true });
  await removeImageDraw(w.drawn, SEL, null, w.ch, true);
  assert.deepEqual(w.seenBusy[0], { page: "p", draw: 3, delta: null, quiet: true });
  const v = wiring({ ok: true });
  v.busy.run({ page: "q", draw: 0, delta: null }, () => new Promise(() => {}));
  assert.equal(removeImageDraw(v.drawn, SEL, null, v.ch), null);
  assert.deepEqual(v.calls, []);
});
