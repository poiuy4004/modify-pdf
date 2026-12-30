// 5단계 A 과제 5: 그림 편집 흐름 — 판정(image-judge) → 이력 한 칸, 갈기(변환 → 판정 → 같은 차례에 자산 put + commit).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ImageDrawInfo, ImageDrawList } from "../core/image-draw-info.ts";
import { imageEditOf, type ImageEdit } from "../core/image-edits.ts";
import { mulM } from "../core/image-matrix.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { addObject } from "../core/object-ops.ts";
import { rotatePages } from "../core/page-ops.ts";
import type { ImageJudgeRequestBody, ImageJudgeResult } from "../engine/protocol.ts";
import { watchAssetRelease } from "./asset-release.ts";
import { createAssetStore } from "./asset-store.ts";
import { ImageOpenError, type ConvertedImage, type ImageConverter } from "./image-client.ts";
import { createImageDrawStore } from "./image-draw-store.ts";
import { createImageEditFlow, failureToTell, tellFailure } from "./image-edit-flow.ts";
import { IMAGE_BLOCK_TEXT, IMAGE_REFUSAL_TEXT, IMAGE_TEXT, SHARED_KEPT_TEXT } from "./image-edit-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

const PRINT = "00000000000000a0";
const draw = (n: number): ImageDrawInfo => ({
  draw: n, name: `Im${n}`, print: `${PRINT.slice(0, 15)}${n}`, ctm: [100, 0, 0, 100, 50, 50], clip: { kind: "none" },
  abilities: { transform: "free", remove: true, replace: true }, width: 8, height: 8, ref: `${n + 1} 0`, mask: "none", filter: null,
});
const LIST: ImageDrawList = { draws: [draw(0), draw(1)] };
const OK: ImageJudgeResult = { ok: true, sharedElsewhere: false };

interface Opts {
  judge?: (body: ImageJudgeRequestBody, signal?: AbortSignal) => Promise<ImageJudgeResult>;
  convert?: ImageConverter["convert"];
}

function fakeBitmap() {
  const b = { closed: 0, close() { b.closed++; } };
  return b;
}

function setup(o: Opts & { list?: ImageDrawList } = {}) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const judged: ImageJudgeRequestBody[] = [];
  const engine = {
    imageDraws: async () => o.list ?? LIST,
    imageJudge: (body: ImageJudgeRequestBody, signal?: AbortSignal) => (judged.push(body), (o.judge ?? (async () => OK))(body, signal)),
  };
  const draws = createImageDrawStore({ store, engine });
  const assets = createAssetStore();
  const bitmap = fakeBitmap();
  const converted: ConvertedImage = {
    payload: { format: "png", bytes: new Uint8Array([1, 2, 3]), width: 40, height: 20 }, bitmap: bitmap as unknown as ImageBitmap, downscaledFrom: null,
  };
  const converter: ImageConverter = { convert: o.convert ?? (async () => converted), dispose() {} };
  let n = 0;
  const flow = createImageEditFlow({ store, engine, draws, assets, converter: () => converter, assetId: () => `img-${++n}` });
  const order = presentOf(store).order;
  return { store, flow, judged, assets, bitmap, order, page: order[0]! };
}

const FILE = new Blob([new Uint8Array([9])], { type: "image/png" });

test("change: 지금 편집에 delta 를 곱해 판정 → 받으면 image-commit", async () => {
  const t = setup();
  const r1 = await t.flow.change(t.page, 1, [1, 0, 0, 1, 10, 0]);
  assert.deepEqual(r1, { ok: true });
  const first = imageEditOf(presentOf(t.store), t.page, 1)!;
  assert.deepEqual(first, { draw: 1, print: draw(1).print, delta: [1, 0, 0, 1, 10, 0] });
  const d2 = [2, 0, 0, 2, 0, 5] as const;
  await t.flow.change(t.page, 1, d2);
  assert.deepEqual(imageEditOf(presentOf(t.store), t.page, 1)!.delta, mulM([1, 0, 0, 1, 10, 0], d2));
  assert.equal(t.store.getState().doc!.history.past.length, 2);
});

test("판정 요청: 보이는 회전(원본 + 더한), 그 쪽 글 편집, 그 쪽 그림 편집(대상 포함, draw 차례), 같은 원본의 다른 쪽 편집, 차례의 쪽 번호", async () => {
  const t = setup();
  const [p0, , p2] = t.order as [string, string, string];
  let s = rotatePages(presentOf(t.store), [p0], 90);
  s = putLineEdit(s, p0, { line: 3, print: "0000000000000003", text: "새 글", verdict: { tags: [], erased: 0, overflow: false } });
  t.store.dispatch({ type: "commit", next: s });
  await t.flow.change(p0, 1, [1, 0, 0, 1, 1, 0]);
  await t.flow.change(p2, 0, [1, 0, 0, 1, 2, 0]);
  t.judged.length = 0;
  await t.flow.change(p0, 0, [1, 0, 0, 1, 3, 0]);
  const body = t.judged[0]!;
  assert.equal(body.sourceId, "a");
  assert.equal(body.index, 0);
  assert.equal(Object.hasOwn(body, "rotation"), false); // 판정은 쪽 회전을 받지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1)
  assert.deepEqual(body.lines, [{ line: 3, print: "0000000000000003", text: "새 글" }]);
  assert.deepEqual(body.images.map((e) => e.draw), [0, 1]);
  assert.equal(body.target, 0);
  assert.deepEqual(body.others, [{ index: 2, images: [{ draw: 0, print: draw(0).print, delta: [1, 0, 0, 1, 2, 0] }] }]);
  assert.deepEqual(body.order, [0, 1, 2]);
});

test("change: 거절이면 문구를 돌려주고 상태는 그대로", async () => {
  const t = setup({ judge: async () => ({ ok: false, why: "outside-clip" }) });
  const before = presentOf(t.store);
  const r = await t.flow.change(t.page, 0, [1, 0, 0, 1, 10, 0]);
  assert.deepEqual(r, { ok: false, text: IMAGE_REFUSAL_TEXT["outside-clip"] });
  assert.equal(presentOf(t.store), before);
});

test("change: 곱한 결과가 항등이면 판정 없이 편집을 없앤다", async () => {
  const t = setup();
  await t.flow.change(t.page, 0, [1, 0, 0, 1, 10, 0]);
  t.judged.length = 0;
  const r = await t.flow.change(t.page, 0, [1, 0, 0, 1, -10, 0]);
  assert.equal(r.ok, true);
  assert.equal(imageEditOf(presentOf(t.store), t.page, 0), undefined);
  assert.equal(t.judged.length, 0);
});

test("판정을 기다리는 사이 상태가 바뀌면 넣지 않는다(stale)", async () => {
  let release!: (r: ImageJudgeResult) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.change(t.page, 0, [1, 0, 0, 1, 10, 0]);
  await new Promise((r) => setTimeout(r, 0));
  t.store.dispatch({ type: "commit", next: addObject(presentOf(t.store), t.page, "obj-1", rect()) });
  release(OK);
  assert.deepEqual(await pending, { ok: false, text: IMAGE_TEXT.stale });
  assert.equal(imageEditOf(presentOf(t.store), t.page, 0), undefined);
});

test("remove: sharedElsewhere 면 notice 가 그림 자료가 남는다는 문구", async () => {
  const t = setup({ judge: async () => ({ ok: true, sharedElsewhere: true }) });
  const r = await t.flow.remove(t.page, 1);
  assert.deepEqual(r, { ok: true, notice: SHARED_KEPT_TEXT });
  assert.deepEqual(imageEditOf(presentOf(t.store), t.page, 1), { draw: 1, print: draw(1).print, removed: true });
  assert.deepEqual(t.judged[0]!.images, [{ draw: 1, print: draw(1).print, removed: true }]);
});

test("revert: 편집을 없앤다", async () => {
  const t = setup();
  await t.flow.remove(t.page, 0);
  assert.deepEqual(t.flow.revert(t.page, 0), { ok: true });
  assert.equal(imageEditOf(presentOf(t.store), t.page, 0), undefined);
});

test("가린 그림(5단계 B1 D28): 옮기기·지우기·갈기·되돌리기 모두 판정 없이 그 까닭으로 거절한다", async () => {
  const hidden: ImageDrawInfo = { ...draw(0), abilities: { transform: "none", remove: false, replace: false, why: "redacted" } };
  const t = setup({ list: { draws: [hidden, draw(1)] } });
  const refused = { ok: false, text: IMAGE_BLOCK_TEXT.redacted };
  assert.deepEqual(await t.flow.change(t.page, 0, [1, 0, 0, 1, 10, 0]), refused);
  assert.deepEqual(await t.flow.remove(t.page, 0), refused);
  assert.deepEqual(await t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal), refused);
  assert.equal(t.judged.length, 0);
  // 가리기 앞에 둔 편집(옮겨 넣은 뒤 가림)을 되돌려 가리기 밖으로 되살리지 못한다
  const edit: ImageEdit = { draw: 0, print: hidden.print, delta: [1, 0, 0, 1, 10, 0] };
  t.store.dispatch({ type: "image-commit", page: t.page, edit, expected: presentOf(t.store) });
  assert.deepEqual(t.flow.revert(t.page, 0), refused);
  assert.deepEqual(imageEditOf(presentOf(t.store), t.page, 0), edit);
  // 다른 그림은 그대로 된다
  assert.deepEqual(await t.flow.remove(t.page, 1), { ok: true });
});

test("엔진 오류는 실패 문구(던지지 않는다)", async () => {
  const t = setup({ judge: async () => { throw new Error("boom"); } });
  assert.deepEqual(await t.flow.remove(t.page, 0), { ok: false, text: IMAGE_TEXT.failed });
});

test("replace: 단계 0 → 1 → 2, 받으면 같은 차례에 자산 put + commit(지금 delta 유지)", async () => {
  const t = setup();
  await t.flow.change(t.page, 0, [1, 0, 0, 1, 10, 0]);
  const steps: number[] = [];
  const r = await t.flow.replace(t.page, 0, FILE, (s) => steps.push(s), new AbortController().signal);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(steps, [0, 1, 2]);
  const e = imageEditOf(presentOf(t.store), t.page, 0) as ImageEdit;
  assert.deepEqual(e, { draw: 0, print: draw(0).print, delta: [1, 0, 0, 1, 10, 0], replacement: { asset: "img-1", width: 40, height: 20, fitRotation: 0 } });
  assert.equal(t.assets.get("img-1")?.payload.width, 40);
  // 판정에는 크기만(바이트는 흐름이 쥔다)
  assert.deepEqual(t.judged.at(-1)!.images[0]!.replacement, { asset: "img-1", width: 40, height: 20, fitRotation: 0 });
});

test("replace: 맞춤 회전(fitRotation)은 갈 때의 보이는 회전으로 편집에 고정되고, 그 뒤 옮겨도 그대로다(최종 검토 I1)", async () => {
  const t = setup();
  t.store.dispatch({ type: "commit", next: rotatePages(presentOf(t.store), [t.page], 90) });
  assert.deepEqual(await t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal), { ok: true });
  assert.equal((imageEditOf(presentOf(t.store), t.page, 0) as ImageEdit).replacement?.fitRotation, 90);
  t.store.dispatch({ type: "commit", next: rotatePages(presentOf(t.store), [t.page], 90) }); // 보이는 회전 180 — 갈기 맞춤은 그대로
  assert.deepEqual(await t.flow.change(t.page, 0, [1, 0, 0, 1, 4, 0]), { ok: true });
  assert.equal((imageEditOf(presentOf(t.store), t.page, 0) as ImageEdit).replacement?.fitRotation, 90);
});

test("replace: 판정 동안 자산은 창고에 없고, 다른 commit 이 오면 넣지 않으며 그림을 닫는다", async () => {
  let release!: (r: ImageJudgeResult) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  watchAssetRelease(t.store, t.assets, () => new Set());
  const pending = t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.assets.get("img-1"), undefined);
  t.store.dispatch({ type: "commit", next: addObject(presentOf(t.store), t.page, "obj-1", rect()) });
  release(OK);
  assert.deepEqual(await pending, { ok: false, text: IMAGE_TEXT.stale });
  assert.equal(t.assets.get("img-1"), undefined);
  assert.equal(t.bitmap.closed, 1);
});

test("replace: 받으면 자산 놓기 감시가 있어도 자산이 남는다(put 과 commit 이 같은 차례)", async () => {
  const t = setup();
  watchAssetRelease(t.store, t.assets, () => new Set());
  await t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal);
  assert.ok(t.assets.get("img-1") !== undefined);
  assert.equal(t.bitmap.closed, 0);
});

test("replace: 변환 중 취소면 이력 그대로, 판정하지 않는다", async () => {
  const ac = new AbortController();
  const t = setup({
    convert: (_f, _o, signal) => new Promise((_r, reject) => signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError")))),
  });
  const before = presentOf(t.store);
  const steps: number[] = [];
  const pending = t.flow.replace(t.page, 0, FILE, (s) => steps.push(s), ac.signal);
  ac.abort();
  assert.deepEqual(await pending, { ok: false, text: IMAGE_TEXT.cancelled });
  assert.equal(presentOf(t.store), before);
  assert.equal(t.judged.length, 0);
  assert.deepEqual(steps, [0]);
});

test("replace: 판정 중 취소면 넣지 않고 그림을 닫는다(이력·자산 창고 그대로 — 막대가 사라질 때의 취소)", async () => {
  const ac = new AbortController();
  let release!: (r: ImageJudgeResult) => void;
  const t = setup({ judge: () => new Promise((r) => { release = r; }) });
  const pending = t.flow.replace(t.page, 0, FILE, () => {}, ac.signal);
  await new Promise((r) => setTimeout(r, 0));
  ac.abort();
  release(OK);
  const before = presentOf(t.store);
  assert.deepEqual(await pending, { ok: false, text: IMAGE_TEXT.cancelled });
  assert.equal(imageEditOf(presentOf(t.store), t.page, 0), undefined);
  assert.equal(presentOf(t.store), before, "이력 한 칸도 늘지 않는다");
  assert.equal(t.assets.get("img-1"), undefined, "자산 창고에 넣지 않는다");
  assert.equal(t.bitmap.closed, 1);
});

test("replace: 변환 실패는 ImageOpenError 의 문구", async () => {
  const t = setup({ convert: async () => { throw new ImageOpenError("unsupported"); } });
  const r = await t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal);
  assert.deepEqual(r, { ok: false, text: new ImageOpenError("unsupported").message });
});

test("replace: 지운 그림을 갈면 지움을 풀고 새 그림만", async () => {
  const t = setup();
  await t.flow.remove(t.page, 1);
  await t.flow.replace(t.page, 1, FILE, () => {}, new AbortController().signal);
  assert.deepEqual(imageEditOf(presentOf(t.store), t.page, 1), { draw: 1, print: draw(1).print, replacement: { asset: "img-1", width: 40, height: 20, fitRotation: 0 } });
});

test("목록에 없는 그리기는 판정하지 않고 다시 고르라는 문구", async () => {
  const t = setup();
  assert.deepEqual(await t.flow.remove(t.page, 7), { ok: false, text: IMAGE_REFUSAL_TEXT.print });
  assert.equal(t.judged.length, 0);
});

// 최종 검토 앱 M1: 판정·갈기가 도는 중 다른 문서를 열면 옛 판정의 늦은 결과(문서가 바뀌어·그림을 고치지 못했습니다)를 새 문서에 알리지 않는다
// — 줄 흐름의 disposed·GONE 과 같은 꼴로, 결과에 quiet 를 달아 화면이 알리지 않게 한다
function swapDocument(t: ReturnType<typeof setup>): void {
  const doc = makeOpenDoc({ sourceId: "b", name: "b.pdf", pageCount: 2 });
  t.store.dispatch({ type: "check-started", name: doc.name });
  t.store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  t.store.dispatch({ type: "read-finished" });
  t.store.dispatch({ type: "opened", doc });
  assert.equal(t.store.getState().doc?.sourceId, "b");
}

test("문서가 바뀐 뒤 끝난 판정(받음·거절·엔진 오류)은 알리지 않는 결과(quiet)로 끝나고 새 문서의 이력에 넣지 않는다(앱 M1)", async () => {
  for (const ending of ["ok", "refused", "throws"] as const) {
    let settle!: () => void;
    const t = setup({
      judge: () => new Promise((resolve, reject) => {
        settle = () => (ending === "throws" ? reject(new Error("source-missing")) : resolve(ending === "ok" ? OK : { ok: false, why: "outside-clip" }));
      }),
    });
    const pending = t.flow.change(t.page, 0, [1, 0, 0, 1, 5, 0]);
    await new Promise((r) => setTimeout(r, 0));
    swapDocument(t);
    const fresh = presentOf(t.store);
    settle();
    const r = await pending;
    assert.equal(r.ok, false, ending);
    assert.equal((r as { quiet?: true }).quiet, true, ending);
    assert.equal(presentOf(t.store), fresh, ending);
  }
});

test("갈기: 변환 중 문서가 바뀌면 판정하지 않고 알리지 않는 결과(quiet)로 끝나며 그림을 닫는다(앱 M1)", async () => {
  let finish!: (c: ConvertedImage) => void;
  const bitmap = fakeBitmap();
  const t = setup({ convert: () => new Promise((r) => { finish = r; }) });
  const pending = t.flow.replace(t.page, 0, FILE, () => {}, new AbortController().signal);
  await new Promise((r) => setTimeout(r, 0));
  swapDocument(t);
  finish({ payload: { format: "png", bytes: new Uint8Array([1]), width: 4, height: 2 }, bitmap: bitmap as unknown as ImageBitmap, downscaledFrom: null });
  const r = await pending;
  assert.equal((r as { quiet?: true }).quiet, true);
  assert.equal(t.judged.length, 0);
  assert.equal(bitmap.closed, 1);
});

test("failureToTell·tellFailure: 받음과 조용히 끝낸 결과(quiet)는 알리지 않고, 그 밖의 실패만 문구를 낸다(앱 M1)", () => {
  assert.equal(failureToTell({ ok: true }), null);
  assert.equal(failureToTell({ ok: false, text: "x", quiet: true }), null);
  assert.equal(failureToTell({ ok: false, text: "x" }), "x");
  const said: string[] = [];
  tellFailure({ ok: false, text: "y", quiet: true }, (t) => said.push(t));
  tellFailure({ ok: false, text: "z" }, (t) => said.push(t));
  assert.deepEqual(said, ["z"]);
});

test("revert: 적용 영역이 있는 쪽의 목록을 아직 읽지 않았으면 되돌리지 않고 그 까닭(5단계 B1 D28 — 과제 8 수정 1)", () => {
  const t = setup();
  const edit: ImageEdit = { draw: 0, print: draw(0).print, removed: true };
  t.store.dispatch({ type: "image-commit", page: t.page, edit, expected: presentOf(t.store) });
  const added = addRedaction(presentOf(t.store), t.page, [1, 2, 30, 40])!;
  t.store.dispatch({ type: "commit", next: markApplied(added.state, { [t.page]: [added.id] }) });
  assert.deepEqual(t.flow.revert(t.page, 0), { ok: false, text: IMAGE_TEXT.listNotReady });
  assert.deepEqual(imageEditOf(presentOf(t.store), t.page, 0), edit);
});
