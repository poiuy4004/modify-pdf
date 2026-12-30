import { test } from "node:test";
import assert from "node:assert/strict";
import { renderKey, type SlotState } from "./render-plan.ts";
import { THUMB_KEEP_LIMIT, THUMB_PIXEL_BUDGET, pagesToEvict, planThumbnails, type EvictInput, type ThumbPlanInput } from "./thumb-plan.ts";

const K = renderKey(0.2, 2, 0, "");
// 쪽 주소는 PageId(문자열). 시험에서는 번호를 그대로 글자로 쓴다("3" = 목록 순번 3)
const slots = (entries: [number, SlotState["kind"], string?][]) => new Map(entries.map(([p, kind, key = K]) => [String(p), { kind, key }] as const));
const OLD = renderKey(0.1, 1, 0, ""); // 쪽 크기·출력 배율이 바뀌기 전의 키(회전은 같다)
const ids = (...n: number[]) => n.map(String);
const pos = (id: string) => Number(id);
const input = (over: Partial<ThumbPlanInput>): ThumbPlanInput => ({
  wanted: ids(),
  slots: new Map(),
  keyOf: () => K,
  docIdle: true,
  evict: { center: 0, positionOf: pos, pixelsOf: () => 1 },
  ...over,
});
const ev = (protect: number[], center: number, limit: number, over: Partial<EvictInput> = {}): EvictInput => ({
  protect: new Set(ids(...protect)),
  center,
  positionOf: pos,
  pixelsOf: () => 1,
  limit,
  ...over,
});

test("한도는 300개", () => {
  assert.equal(THUMB_KEEP_LIMIT, 300);
});

test("문서 영역이 조용하면 보이는 것 가운데 아직 없는 첫 썸네일 하나만 시작한다", () => {
  const plan = planThumbnails(input({ wanted: ids(3, 4, 5), slots: slots([[3, "done"]]) }));
  assert.equal(plan.start, "4");
  assert.deepEqual(plan.cancel, []);
});

test("문서 영역의 그리기가 대기·진행 중이면 시작하지 않는다", () => {
  assert.equal(planThumbnails(input({ wanted: ids(0), docIdle: false })).start, null);
});

test("한 번에 하나: 진행 중인 썸네일이 있으면 다음을 시작하지 않는다", () => {
  const plan = planThumbnails(input({ wanted: ids(0, 1), slots: slots([[0, "rendering"]]) }));
  assert.equal(plan.start, null);
  assert.deepEqual(plan.cancel, []);
});

test("보이지 않게 된 썸네일의 그리기는 취소하고, 그 자리에 보이는 것을 시작한다", () => {
  const plan = planThumbnails(input({ wanted: ids(7), slots: slots([[0, "rendering"]]) }));
  assert.deepEqual(plan.cancel, ["0"]);
  assert.equal(plan.start, "7");
});

test("실패한 썸네일은 저절로 다시 그리지 않는다(같은 키)", () => {
  const plan = planThumbnails(input({ wanted: ids(0, 1), slots: slots([[0, "failed"]]) }));
  assert.equal(plan.start, "1");
});

test("키가 바뀐 썸네일(쪽 크기·출력 배율)은 다시 그리고, 진행 중이면 취소한다", () => {
  assert.equal(planThumbnails(input({ wanted: ids(0), slots: slots([[0, "done", OLD]]) })).start, "0");
  const plan = planThumbnails(input({ wanted: ids(0), slots: slots([[0, "rendering", OLD]]) }));
  assert.deepEqual(plan.cancel, ["0"]);
  assert.equal(plan.start, "0");
});

test("크기를 아직 모르거나 쓸 수 없는 쪽(키 null)은 그리지 않는다", () => {
  const plan = planThumbnails(input({ wanted: ids(0, 1), keyOf: (p) => (p === "0" ? null : K) }));
  assert.equal(plan.start, "1");
});

test("한도를 넘으면 보이지 않는 그린 썸네일을 화면에서 먼 것부터 버린다", () => {
  const entries: [number, SlotState["kind"]][] = [];
  for (let p = 0; p < 10; p++) entries.push([p, "done"]);
  const plan = planThumbnails(input({ wanted: ids(5), slots: slots(entries), evict: { center: 5, positionOf: pos, pixelsOf: () => 1, limit: 6 } }));
  assert.deepEqual(plan.evict, ids(0, 9, 1, 8));
});

test("pagesToEvict: 한도 안이면 버리지 않는다", () => {
  assert.deepEqual(pagesToEvict(ids(1, 2, 3), ev([], 0, 3)), []);
});

test("pagesToEvict: 먼 것부터, 거리가 같으면 뒤쪽 먼저, 보이는 것은 버리지 않는다", () => {
  assert.deepEqual(pagesToEvict(ids(0, 1, 2, 3, 4), ev([0], 2, 2)), ids(4, 3, 1));
});

test("pagesToEvict: 보호할 것이 한도보다 많으면 보호하지 않는 것만 모두 버린다", () => {
  assert.deepEqual(pagesToEvict(ids(0, 1, 2, 3), ev([0, 1, 2], 0, 1)), ids(3));
});

test("planThumbnails: 진행 중·실패 슬롯은 버릴 대상에 들지 않는다(캔버스가 없다)", () => {
  const plan = planThumbnails(input({ wanted: ids(), slots: slots([[0, "failed"], [1, "done"], [2, "done"]]), evict: { center: 0, positionOf: pos, pixelsOf: () => 1, limit: 1 } }));
  assert.deepEqual(plan.evict, ["2"]);
});

// A4 썸네일 캔버스: CSS 132×187, dpr 1 → 132×187 화소, dpr 2 → 264×374 화소
const A4_DPR1 = 132 * 187;
const A4_DPR2 = 264 * 374;
const range = (n: number) => Array.from({ length: n }, (_, i) => String(i));

test("화소 예산은 1,600만(약 64MB)", () => {
  assert.equal(THUMB_PIXEL_BUDGET, 16_000_000);
});

test("pagesToEvict: dpr 1 의 A4 썸네일은 개수 한도(300)가 먼저 걸린다", () => {
  const out = pagesToEvict(range(320), ev([], 0, THUMB_KEEP_LIMIT, { pixelsOf: () => A4_DPR1, limit: undefined }));
  assert.equal(out.length, 20);
  assert.equal(320 * A4_DPR1 < THUMB_PIXEL_BUDGET, true); // 화소로는 아직 여유
});

test("pagesToEvict: dpr 2 의 A4 썸네일은 화소 예산이 먼저 걸린다(300개보다 훨씬 적게 남긴다)", () => {
  const out = pagesToEvict(range(300), ev([], 0, THUMB_KEEP_LIMIT, { pixelsOf: () => A4_DPR2, limit: undefined }));
  const left = 300 - out.length;
  assert.equal(left, Math.floor(THUMB_PIXEL_BUDGET / A4_DPR2)); // 162개
  assert.deepEqual(out.slice(0, 2), ["299", "298"]); // 가운데(0)에서 먼 것부터
});

test("pagesToEvict: 큰 쪽 하나가 예산을 넘기면 개수가 한도 안이어도 먼 것부터 버린다", () => {
  const pixels = (p: string) => (p === "9" ? THUMB_PIXEL_BUDGET : 1);
  assert.deepEqual(pagesToEvict(range(10), ev([], 0, 300, { pixelsOf: pixels })), ["9"]);
});

test("pagesToEvict: 거리는 쪽 번호가 아니라 목록 순번으로 잰다", () => {
  // 목록 순서가 [3, 0, 1, 2] 이고 가운데가 순번 0(=3쪽)이면, 순번이 가장 먼 2쪽부터 버린다
  const order = ids(3, 0, 1, 2);
  const out = pagesToEvict(ids(0, 1, 2, 3), ev([], 0, 2, { positionOf: (p) => order.indexOf(p) }));
  assert.deepEqual(out, ids(2, 1));
});

test("planThumbnails: 진행 중 슬롯의 취소 목록은 슬롯을 넘겨받은 순서와 무관하게 같은 집합", () => {
  const a = new Map<string, SlotState>([["z", { kind: "rendering", key: K }], ["a", { kind: "rendering", key: K }], ["m", { kind: "done", key: K }]]);
  const b = new Map<string, SlotState>([["m", { kind: "done", key: K }], ["a", { kind: "rendering", key: K }], ["z", { kind: "rendering", key: K }]]);
  const of = (slotsIn: Map<string, SlotState>) => new Set(planThumbnails(input({ wanted: ["q"], slots: slotsIn })).cancel);
  assert.deepEqual(of(a), new Set(["z", "a"]));
  assert.deepEqual(of(b), of(a));
});

test("planThumbnails: 회전이 바뀐 그린 썸네일·실패 썸네일은 옛 그림을 바로 버리고(discard) 새로 그린다", () => {
  const turned = renderKey(0.2, 2, 90, "");
  const plan = planThumbnails(input({ wanted: ids(0, 1, 2), slots: slots([[0, "done"], [1, "failed"], [2, "done"]]), keyOf: (p) => (p === "2" ? K : turned) }));
  assert.deepEqual(plan.discard, ids(0, 1));
  assert.equal(plan.start, "0");
  assert.deepEqual(plan.evict, []);
});

test("planThumbnails: 배율(출력 배율)만 바뀐 그린 썸네일은 버리지 않는다(새 그림이 올 때까지 둔다)", () => {
  const plan = planThumbnails(input({ wanted: ids(0), slots: slots([[0, "done"]]), keyOf: () => renderKey(0.2, 1, 0, "") }));
  assert.deepEqual(plan.discard, []);
  assert.equal(plan.start, "0");
});
