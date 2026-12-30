import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createPreviewStore, type PreviewMaker } from "./preview-store.ts";
import { gateStep, initialGate, nextWake, SPINNER_DELAY_MS } from "../core/delay-gate.ts";
import { PREVIEW_LONG_WAIT_MS, PREVIEW_LONG_WAIT_TEXT, PREVIEW_WAIT_TEXT, PREVIEW_FAILED_TEXT, PREVIEW_FAILED_HINT, previewNoteParts, previewStatusText, previewWaiting, waitPreview } from "./preview-wait.ts";

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const fake = () => ({ loadingTask: { destroyed: false, destroy: () => Promise.resolve() } }) as unknown as PDFDocumentProxy;
const store = () => createPreviewStore(() => Promise.resolve(fake()));
const ok: PreviewMaker = () => Promise.resolve(new ArrayBuffer(1));

test("요청한 뒤 준비되면 참", async () => {
  const s = store();
  const done = waitPreview(s, "p#1", () => s.ensure("p#1", "p", ok), new AbortController().signal);
  assert.equal(await done, true);
});

test("이미 준비돼 있으면 바로 참, 실패면 거짓", async () => {
  const s = store();
  s.ensure("p#1", "p", ok);
  s.ensure("p#2", "p", () => Promise.reject(new Error("x")));
  await flush();
  assert.equal(await waitPreview(s, "p#1", () => {}, new AbortController().signal), true);
  assert.equal(await waitPreview(s, "p#2", () => {}, new AbortController().signal), false);
});

test("요청해도 항목이 생기지 않으면(만들 길 없음) 바로 거짓 — 끝없이 기다리지 않는다", async () => {
  assert.equal(await waitPreview(store(), "p#1", () => {}, new AbortController().signal), false);
});

test("기다리는 동안 항목이 사라지면(끊김·문서 닫힘) 거짓, 끊기(signal)면 거짓으로 바로 끝나고 구독을 뗀다", async () => {
  const s = store();
  const never: PreviewMaker = () => new Promise(() => {});
  const gone = waitPreview(s, "p#1", () => s.ensure("p#1", "p", never), new AbortController().signal);
  s.clear();
  assert.equal(await gone, false);
  const abort = new AbortController();
  const stopped = waitPreview(s, "p#2", () => s.ensure("p#2", "p", never), abort.signal);
  abort.abort();
  assert.equal(await stopped, false);
});

// 과제 9 수정 1회차(검토 M1·M2): 기다림 판정은 "그 쪽이 지금 판을 아직 보이지 못했다"로 센다 — 판(열쇠)이 바뀌어도, 효과가 돌기 전
// 한 렌더에서 새 열쇠의 상태가 없어도(undefined) 기다림이 끊기지 않아 지연 시계가 다시 세지 않는다
test("previewWaiting: 개체 있는 쪽이 지금 판을 못 보였으면 상태와 무관하게 기다림, 실패·보임·개체 없음은 아님", () => {
  assert.equal(previewWaiting("1", false, undefined), true);
  assert.equal(previewWaiting("1", false, "loading"), true);
  assert.equal(previewWaiting("1", false, "ready"), true, "준비됐지만 아직 그 그림이 붙지 않았다");
  assert.equal(previewWaiting("1", true, "ready"), false);
  assert.equal(previewWaiting("1", false, "failed"), false);
  assert.equal(previewWaiting("", false, undefined), false);
});

test("M1: 지연 300ms 미리보기·16ms 마다 판이 1.5초 바뀌어도 스피너는 기다리기 시작한 지 200ms 쯤 나온다(가짜 시계)", () => {
  // useDelayGate 와 같은 차례: 기다림 값이 바뀔 때 start/stop, 그 사이는 nextWake 에 tick
  let gate = initialGate;
  let waitingBefore = false;
  let shownAt: number | null = null;
  const feed = (now: number, waiting: boolean) => {
    if (waiting !== waitingBefore) gate = gateStep(gate, { type: waiting ? "start" : "stop", now });
    waitingBefore = waiting;
    const wake = nextWake(gate, now);
    if (wake !== null && wake <= now) gate = gateStep(gate, { type: "tick", now });
    if (gate.visible && shownAt === null) shownAt = now;
  };
  for (let now = 0; now <= 1500; now += 8) {
    // 판이 바뀐 직후 렌더(효과 전 — 새 열쇠 상태 없음)와 효과 뒤 렌더(loading)가 번갈아 온다
    const status = now % 16 === 0 ? undefined : "loading";
    feed(now, previewWaiting(`k${Math.floor(now / 16)}`, false, status));
  }
  assert.notEqual(shownAt, null, "스피너가 나온다");
  assert.ok(shownAt! >= SPINNER_DELAY_MS && shownAt! <= SPINNER_DELAY_MS + 16, `200ms 쯤(${shownAt})`);
});

test("M2: 긴 기다림 문턱은 10초(전역 로딩 규칙 3절)", () => {
  assert.equal(PREVIEW_LONG_WAIT_MS, 10_000);
});

// 과제 9 수정 2회차(m2): 기다림이 끝나면 스피너가 최소 유지로 남아 있어도 상태 알림은 곧바로 빈다(짧은 문구로 되돌아가지 않는다)
test("previewStatusText: 실패 > 긴 기다림 > 기다림, 기다림이 끝난 렌더는 빈 문자열", () => {
  const w = { failed: false, waiting: true, spinner: true, long: false };
  assert.equal(previewStatusText(w), PREVIEW_WAIT_TEXT);
  assert.equal(previewStatusText({ ...w, long: true }), PREVIEW_LONG_WAIT_TEXT);
  assert.equal(previewStatusText({ ...w, spinner: false }), "", "스피너가 아직 안 보임(지연)");
  assert.equal(previewStatusText({ ...w, waiting: false, long: false }), "", "긴 기다림이 끝난 직후 — spinner 는 아직 참");
  assert.equal(previewStatusText({ ...w, waiting: false, failed: true }), `${PREVIEW_FAILED_TEXT}. ${PREVIEW_FAILED_HINT}`, "빠져나오는 길까지 읽는다(과제 14 검토 Minor 6)");
});

// ── 과제 10 수정 1회차(검토가 찾은 과제 9 결함): 쪽의 상태 알림 자리는 늘 있고 글만 바뀐다 ──
test("previewNoteParts: 개체 없는 쪽도 상태 알림 자리(빈 글)를 두고, 실패로 돌아오면 같은 자리의 글만 바뀐다", () => {
  const idle = { active: false, waiting: false, spinner: false, long: false, failed: false };
  assert.deepEqual(previewNoteParts(idle), { status: "", spinner: false, error: false });
  const failed = { ...idle, active: true, failed: true };
  assert.deepEqual(previewNoteParts(failed), { status: `${PREVIEW_FAILED_TEXT}. ${PREVIEW_FAILED_HINT}`, spinner: false, error: true });
  assert.deepEqual(previewNoteParts({ ...idle, active: true, waiting: true, spinner: true }), { status: PREVIEW_WAIT_TEXT, spinner: true, error: false });
  // 한 경계에 표시 하나: 실패면 스피너를 얹지 않는다
  assert.equal(previewNoteParts({ ...failed, waiting: true, spinner: true }).spinner, false);
  // 개체가 없어진 쪽(active 거짓)은 남은 실패·기다림을 보이지 않는다
  assert.deepEqual(previewNoteParts({ ...failed, active: false, spinner: true }), { status: "", spinner: false, error: false });
});

test("previewNoteParts(5단계 B1 과제 10): 실패 알림 글을 바꿔 줄 수 있다(가린 쪽 — 화면 문구는 redact-text). 실패가 아니면 쓰지 않는다", () => {
  const w = { active: true, failed: true, waiting: false, spinner: false, long: false };
  assert.deepEqual(previewNoteParts(w, "가린 쪽 실패"), { status: "가린 쪽 실패", spinner: false, error: true });
  assert.deepEqual(previewNoteParts({ ...w, failed: false, waiting: true, spinner: true }, "가린 쪽 실패"), { status: PREVIEW_WAIT_TEXT, spinner: true, error: false });
});
