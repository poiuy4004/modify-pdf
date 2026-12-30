// 가리기 계획 요청(5단계 B1 과제 7 — 계획 D19′·D20, 개정 1 I6·I7·M5): 후보 영역을 적용된 것으로 친 전체 쪽 차례의 셈, 진행 묻기, 취소,
// 깨진 redactions 를 든 상태의 거절(checkTarget — isRedaction).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, type DocState } from "../core/doc-state.ts";
import { redactTotals, type RedactPlanResult } from "../core/redact-report.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { remnantStart } from "./redact-requests.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { createSession } from "./session.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { built } from "./test-support/line-session.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { yieldOnce } from "./yield-once.ts";

const EMPTY = { images: {}, fonts: {} };
const DRAW0 = "q 50 0 0 30 10 20 cm /Im0 Do Q"; // 그림 [10,20,60,50]
const DRAW1 = "q 50 0 0 30 10 20 cm /Im1 Do Q";
const FULL = [5, 15, 65, 55] as const; // 그림을 다 덮는다
const HALF = [5, 15, 30, 55] as const; // 그림에 반만 걸친다 → 5단계 B2 과제 6b 부터 다시 씀(그 전에는 image-partial 막힘)

/**
 * 세 쪽: 0 = Im0(다 덮는 영역), 1 = Im1(반만 걸친 영역 — 과제 6b 부터 다시 씀, 풀 그림 하나), 2 = Im0(영역 없음 — 같은 그림을 그린다).
 * 영역이 있는 쪽(0·1)만으로 셈하면 Im0 이 파일에서 사라진다고 잘못 센다(개정 1 I7).
 */
async function threePages() {
  const doc = await buildSynthetic({
    pages: [{ content: DRAW0, uses: ["Im0"] }, { content: DRAW1, uses: ["Im1"] }, { content: DRAW0, uses: ["Im0"] }],
    xobjects: { Im0: { kind: "image", sample: 200 }, Im1: { kind: "image", sample: 200 } }, // 검정(0)이면 "어두운 값" 채움이 바꿀 표본이 없어 다시 쓰지 않는다(검토 I5)
  });
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0), decoders: NODE_DECODER_ENV });
  let id = 0;
  const send = (r: Record<string, unknown>): { id: number; reply: Promise<EngineResponse> } => {
    const n = ++id;
    return { id: n, reply: s.handle({ id: n, ...r } as EngineRequest).then((x) => x.response) };
  };
  const ask = (r: Record<string, unknown>) => send(r).reply;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  let state: DocState = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: 3 });
  const a = addRedaction(state, "a:0", [...FULL])!;
  const b = addRedaction(a.state, "a:1", [...HALF])!;
  state = b.state;
  const candidates = { "a:0": [a.id], "a:1": [b.id] };
  const plan = (st: DocState = state, cand: unknown = candidates) => send({ type: "redact-plan", sourceId: "a", state: st, candidates: cand, assets: EMPTY });
  return { s, send, ask, state, candidates, plan, ids: { a: a.id, b: b.id } };
}

function planOf(r: EngineResponse): RedactPlanResult {
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal((r as { type: string }).type, "redact-plan");
  return (r as unknown as { result: RedactPlanResult }).result;
}

function errorOf(r: EngineResponse): { code: string; message: string } {
  assert.equal(r.ok, false, JSON.stringify(r));
  return (r as unknown as { error: { code: string; message: string } }).error;
}

test("(1) 두 쪽의 영역 둘(하나는 그림 일부) → 쪽 둘의 보고, 막힘 없음·일부 지움 1, 셈이 같은 상태의 내려받기 notice 셈과 같다(다른 쪽이 같은 그림을 그림)", async () => {
  const t = await threePages();
  const result = planOf(await t.plan().reply);
  assert.deepEqual(result.pages.map((p) => p.page), ["a:0", "a:1"]);
  // 반만 걸친 XObject 는 막지 않고 다시 쓴다(5단계 B2 과제 6b 부터 — 과제 10 이 옛 image-partial 막힘과 모드 스위치를 지웠다)
  assert.deepEqual(result.pages[1]!.areas.map((a) => a.blocked), [null]);
  assert.equal(result.pages[1]!.areas[0]!.counts.imagesPartial, 1);
  assert.equal(result.pages[0]!.areas[0]!.blocked, null);
  assert.equal(result.pages[0]!.areas[0]!.counts.images, 1);
  // 내려받기: 같은 영역을 모두 적용한 상태 — 같은 함수(writeRedactions)가 낸 셈과 남은 그림 객체 수
  const applied = markApplied(t.state, t.candidates);
  const download = built(await t.ask({ type: "build", sourceId: "a", state: applied, assets: EMPTY }));
  // 5단계 B2 과제 9: 저장 알림의 합계는 확인 창과 같은 함수(redactTotals)로 낸 값 — 쪽 rewrite·whole 합과 풀개 불러오기 실패까지 같다
  assert.deepEqual(download.detail.redactions, redactTotals(result));
  assert.equal(download.detail.redactions!.rewrite.images, 1, "반만 걸친 Im1 을 다시 쓴 사실이 합계에 든다");
  assert.equal(result.imageObjectsKept, 1, "쪽 2 가 Im0 을 그려 파일에 남는다 — 영역 있는 쪽만으로 셈하면 0 이 된다");
});

/** 세션 문서로 보는 것: 쪽마다의 미리보기 바이트(미리보기 상태는 쪽 하나)와 그림 그리기 목록(image-draws) */
async function sessionView(t: Awaited<ReturnType<typeof threePages>>, state: DocState): Promise<{ previews: Uint8Array[]; draws: unknown[] }> {
  const previews: Uint8Array[] = [];
  const draws: unknown[] = [];
  for (const index of [0, 1, 2]) {
    const p = await t.ask({ type: "preview", sourceId: "a", state: { ...state, order: [`a:${index}`] }, assets: EMPTY });
    assert.equal(p.ok, true, JSON.stringify(p));
    previews.push(new Uint8Array((p as unknown as { result: { bytes: ArrayBuffer } }).result.bytes));
    const r = await t.ask({ type: "image-draws", sourceId: "a", index });
    assert.equal(r.ok, true, JSON.stringify(r));
    draws.push((r as unknown as { result: unknown }).result);
  }
  return { previews, draws };
}

test("(1) 계획은 버릴 사본만 고친다: 계획 앞뒤의 같은 상태 저장 바이트가 같고, 원본 그대로 상태의 저장은 원본 바이트", async () => {
  const t = await threePages();
  const applied = { ...t.state, redactions: { ...t.state.redactions, "a:0": [{ ...t.state.redactions["a:0"]![0]!, applied: true }] } };
  const before = new Uint8Array(built(await t.ask({ type: "build", sourceId: "a", state: applied, assets: EMPTY })).bytes);
  const seenBefore = await sessionView(t, applied);
  planOf(await t.plan().reply);
  const after = new Uint8Array(built(await t.ask({ type: "build", sourceId: "a", state: applied, assets: EMPTY })).bytes);
  assert.deepEqual(after, before);
  // 과제 7 보류 항목(최종 검토): 미리보기 바이트와 세션 문서의 그림 그리기 목록도 계획 앞뒤가 같다(계획이 세션 문서를 고치지 않는다)
  assert.ok(seenBefore.previews.every((b) => b.length > 0));
  assert.deepEqual(await sessionView(t, applied), seenBefore);
  assert.equal(built(await t.ask({ type: "build", sourceId: "a", state: t.state, assets: EMPTY })).identity, true);
});

test("(1) 후보가 없으면 빈 보고(쪽 없음, 남은 그림 0)", async () => {
  const t = await threePages();
  assert.deepEqual(planOf(await t.plan(t.state, {}).reply), { pages: [], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS });
});

interface Progress { readonly next: number; readonly total: number; readonly phase?: string; readonly images?: number }

/** 계획이 끝날 때까지 진행을 묻는다(양보마다 한 번). 본 값들과 계획 응답 */
async function pollUntilDone(t: Awaited<ReturnType<typeof threePages>>, job: { id: number; reply: Promise<EngineResponse> }, stopAt?: number) {
  const seen: Progress[] = [];
  const all: Progress[] = [];
  let done = false;
  void job.reply.then(() => (done = true));
  while (!done) {
    const r = await t.ask({ type: "redact-plan-progress", job: job.id });
    assert.equal(r.ok, true, JSON.stringify(r));
    const p = (r as unknown as { result: Progress }).result;
    if (!done) all.push(p);
    if (p.total > 0) seen.push(p);
    if (stopAt !== undefined && p.next >= stopAt) return { seen, all, reply: job.reply };
    await yieldOnce();
  }
  return { seen, all, reply: job.reply };
}

test("(2) 진행 묻기: phase open → survey → work → remnant, total = 1 + 영역 있는 쪽 수 + 풀 그림 수 + 1 + 마무리 1 + 결과 쪽 수 + 출처 걸음 4(D23·과제 10 M7·B3 D14), 값이 줄지 않고 엔진은 total - 1 까지만(100% 는 결과가 나올 때 — 클라이언트가 채운다). 계획 밖의 번호는 0/0", async () => {
  const t = await threePages();
  const { seen, all, reply } = await pollUntilDone(t, t.plan());
  planOf(await reply);
  assert.ok(seen.length > 0, "계획 중에 진행을 보지 못했다");
  // 5단계 B2 과제 6b: 반만 걸친 Im1 을 푸는 단위가 하나 늘었다(전에는 total = 쪽 수 + 1 = 3)
  // 최종 고침(과제 10 M7): 마무리(쓸기·남은 수 셈) 한 칸이 더 든다 — 엔진의 진행이 100% 에 먼저 닿지 않는다
  // 5단계 B3 과제 9(D14): 마무리 1 + 결과 쪽 3 + 출처 걸음 4 — 남은 곳 구간은 "remnant"(work 처럼 총량을 안다)
  assert.ok(seen.every((p) => p.total === 13 && (p.phase === "work" || p.phase === "remnant")), JSON.stringify(seen));
  assert.ok(seen.some((p) => p.phase === "remnant"), JSON.stringify(seen));
  // 5단계 B2 과제 10(T10-3): 풀 그림 수를 함께 싣는다 — 화면이 10초 문구를 고른다. 총량을 알기 전에는 0
  assert.ok(seen.every((p) => p.images === 1), JSON.stringify(seen));
  assert.ok(all.every((p) => p.phase === "work" || p.phase === "remnant" || p.images === 0), JSON.stringify(all));
  const order = ["open", "survey", "work", "remnant"];
  for (let i = 1; i < all.length; i++) assert.ok(order.indexOf(all[i]!.phase!) >= order.indexOf(all[i - 1]!.phase!), JSON.stringify(all));
  assert.ok(all.every((p) => p.phase === "work" || p.phase === "remnant" || (p.next === 0 && p.total === 0)), JSON.stringify(all));
  assert.ok(all.some((p) => p.phase === "survey"), JSON.stringify(all));
  assert.equal(seen[0]!.next >= 1, true);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]!.next >= seen[i - 1]!.next, JSON.stringify(seen));
  assert.equal(seen.at(-1)!.next, 12, JSON.stringify(seen));
  assert.ok(seen.every((p) => p.next < p.total), "엔진의 진행이 결과보다 먼저 100% 에 닿았다");
  const after = await t.ask({ type: "redact-plan-progress", job: 999 });
  // 5단계 B2 과제 9: phase 는 늘 있다 — 돌고 있지 않은 번호(차례를 기다림·끝남·모름)는 "open"(아직 문서를 열기 전과 같은 표시)
  assert.deepEqual((after as unknown as { result: unknown }).result, { next: 0, total: 0, phase: "open", images: 0 });
  assert.ok(all.every((p) => order.includes(p.phase as string)), JSON.stringify(all));
});

test("(3) 취소하면 cancelled 로 끝나고 다음 요청은 정상", async () => {
  const t = await threePages();
  const job = t.plan();
  const { reply } = await pollUntilDone(t, job, 1);
  t.s.cancel(job.id);
  assert.equal(errorOf(await reply).code, "cancelled");
  const again = planOf(await t.plan().reply);
  assert.deepEqual(again.pages.map((p) => p.page), ["a:0", "a:1"]);
});

test("(4) 깨진 redactions(rect 에 NaN)를 든 상태는 checkTarget 이 거절한다 — 계획·저장·미리보기 모두", async () => {
  const t = await threePages();
  const bad = { ...t.state, redactions: { "a:0": [{ id: 1, rect: [Number.NaN, 0, 10, 10], applied: true, origin: "drawn" }] } } as unknown as DocState;
  for (const type of ["redact-plan", "build", "preview"] as const) {
    const e = errorOf(await t.ask({ type, sourceId: "a", state: bad, candidates: {}, assets: EMPTY }));
    assert.deepEqual(e, { code: "internal", message: MALFORMED_REQUEST_TEXT }, type);
  }
  const notArray = { ...t.state, redactions: { "a:0": { id: 1 } } } as unknown as DocState;
  assert.equal(errorOf(await t.ask({ type: "build", sourceId: "a", state: notArray, assets: EMPTY })).message, MALFORMED_REQUEST_TEXT);
  const missing = { ...t.state, redactions: undefined } as unknown as DocState; // 키가 없거나 undefined 인 상태
  assert.equal(errorOf(await t.ask({ type: "build", sourceId: "a", state: missing, assets: EMPTY })).message, MALFORMED_REQUEST_TEXT);
});

test("(4) 후보의 꼴이 틀리면 MALFORMED, 진행 묻기의 job 이 정수가 아니면 MALFORMED", async () => {
  const t = await threePages();
  for (const cand of [null, [], { "a:0": [0] }, { "a:0": [1.5] }, { "a:0": "1" }]) {
    assert.equal(errorOf(await t.plan(t.state, cand).reply).message, MALFORMED_REQUEST_TEXT, JSON.stringify(cand));
  }
  assert.equal(errorOf(await t.ask({ type: "redact-plan-progress", job: "x" })).message, MALFORMED_REQUEST_TEXT);
});

test("(3) 풀기 걸음 사이에 그만두면 cancelled 로 끝나고 다음 요청은 정상(D23 — 그림 하나 풀 때마다 양보)", async () => {
  const doc = await buildSynthetic({
    pages: [{ content: `${DRAW0} q 50 0 0 30 10 120 cm /Im1 Do Q`, uses: ["Im0", "Im1"] }],
    xobjects: { Im0: { kind: "image", sample: 200 }, Im1: { kind: "image", sample: 200 } }, // 검정(0)이면 "어두운 값" 채움이 바꿀 표본이 없어 다시 쓰지 않는다(검토 I5)
  });
  const t0 = await threePages(); // 같은 세션 도우미를 쓰려고 연다 — 아래에서 새 문서를 다시 연다
  const bytes = await doc.save({ useObjectStreams: false });
  assert.equal((await t0.ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  let state: DocState = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: 1 });
  const added = addRedaction(state, "a:0", [5, 15, 30, 160])!; // 두 그림 모두에 반만 걸친다 → 풀 그림 둘
  state = added.state;
  const job = t0.send({ type: "redact-plan", sourceId: "a", state, candidates: { "a:0": [added.id] }, assets: EMPTY });
  const { seen, reply } = await pollUntilDone(t0, job, 2); // 2 = 문서 열기 + 그림 하나 풀기
  assert.equal(seen.at(-1)!.total, 11, JSON.stringify(seen)); // 1 + 쪽 1 + 그림 2 + 1(과제 10 M7) + 마무리 1 + 결과 쪽 1 + 출처 걸음 4(B3 D14)
  t0.s.cancel(job.id);
  assert.equal(errorOf(await reply).code, "cancelled");
  const again = planOf(await t0.send({ type: "redact-plan", sourceId: "a", state, candidates: { "a:0": [added.id] }, assets: EMPTY }).reply);
  assert.equal(again.pages[0]!.areas[0]!.counts.imagesPartial, 2);
});

test("remnantStart(최종 고침 M7): 쓰기 총량을 받지 못한 채 남은 곳 구간에 들면 열기 칸으로 총량을 잡는다 — 받았으면 그대로", () => {
  assert.deepEqual(remnantStart(0, 0, 3), { total: 1 + 1 + 1 + 3 + 4, next: 1 }); // 열기 1 + 결과 칸 1 + 마무리 1 + 쪽 3 + 출처 4
  assert.deepEqual(remnantStart(12, 5, 3), { total: 12, next: 5 });
});
