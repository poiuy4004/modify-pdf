import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { previewKey } from "../core/view-pages.ts";
import { createPreviewStore, PREVIEW_CACHE_MAX, type PreviewMaker } from "./preview-store.ts";

// 가짜 PDF.js 문서: loadingTask.destroy 호출 수를 센다(closeDocument 와 같은 닫기)
interface FakePdf {
  readonly label: string;
  destroyed: number;
  loadingTask: { destroyed: boolean; destroy(): Promise<void> };
}

function fakePdf(label: string): FakePdf {
  const pdf: FakePdf = {
    label,
    destroyed: 0,
    loadingTask: {
      destroyed: false,
      destroy: () => {
        pdf.destroyed += 1;
        pdf.loadingTask.destroyed = true;
        return Promise.resolve();
      },
    },
  };
  return pdf;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** load: 바이트의 첫 바이트를 이름표로 가짜 문서를 만든다. 열린 문서를 모두 남긴다 */
function setup() {
  const opened: FakePdf[] = [];
  const load = (bytes: Uint8Array) => {
    const pdf = fakePdf(String(bytes[0]));
    opened.push(pdf);
    return Promise.resolve(pdf as unknown as PDFDocumentProxy);
  };
  const store = createPreviewStore(load);
  let notified = 0;
  store.subscribe(() => (notified += 1));
  return { store, opened, notified: () => notified };
}

/** 바로 끝나는 make(첫 바이트 = n). 부른 수를 센다 */
function maker(n: number) {
  const calls: AbortSignal[] = [];
  const make: PreviewMaker = (signal) => {
    calls.push(signal);
    return Promise.resolve(new Uint8Array([n]).buffer);
  };
  return { make, calls };
}

/** 손으로 끝내는 make */
function manual() {
  const calls: AbortSignal[] = [];
  let resolve!: (b: ArrayBuffer) => void;
  let reject!: (e: unknown) => void;
  const make: PreviewMaker = (signal) => {
    calls.push(signal);
    return new Promise<ArrayBuffer>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
  };
  return { make, calls, resolve: (n: number) => resolve(new Uint8Array([n]).buffer), reject: (e: unknown) => reject(e) };
}

test("ensure 두 번 → make 한 번, 준비되면 ready 와 문서", async () => {
  const { store } = setup();
  const m = maker(7);
  store.ensure("p1#1", "p1", m.make);
  store.ensure("p1#1", "p1", m.make);
  assert.equal(m.calls.length, 1);
  assert.equal(store.get("p1#1")?.status, "loading");
  await flush();
  const e = store.get("p1#1");
  assert.equal(e?.status, "ready");
  assert.equal((e?.pdf as unknown as FakePdf).label, "7");
  store.ensure("p1#1", "p1", m.make);
  assert.equal(m.calls.length, 1, "ready 면 다시 만들지 않는다");
});

test("latestReady: 그 쪽에서 마지막으로 요청한 준비된 항목(늦게 온 옛 판이 새 판을 덮지 않는다)", async () => {
  const { store } = setup();
  assert.equal(store.latestReady("p1"), null);
  const old = manual();
  store.ensure("p1#1", "p1", old.make);
  store.ensure("p1#1.2", "p1", maker(2).make);
  await flush();
  assert.equal(store.latestReady("p1")?.key, "p1#1.2");
  old.resolve(1);
  await flush();
  assert.equal(store.get("p1#1")?.status, "ready");
  assert.equal(store.latestReady("p1")?.key, "p1#1.2", "늦게 온 옛 판은 latestReady 가 아니다");
  store.ensure("p1#1", "p1", old.make); // 실행 취소로 옛 판으로 돌아감 = 다시 요청(만들지 않음)
  assert.equal(store.latestReady("p1")?.key, "p1#1");
  assert.equal(store.latestReady("p2"), null);
});

test("failed 뒤 ensure 는 다시 만들지 않고, retry 는 다시 만든다", async () => {
  const { store } = setup();
  let n = 0;
  const make: PreviewMaker = () => (++n === 1 ? Promise.reject(new Error("엔진 실패")) : Promise.resolve(new Uint8Array([3]).buffer));
  store.ensure("p1#1", "p1", make);
  await flush();
  const failed = store.get("p1#1");
  assert.equal(failed?.status, "failed");
  assert.equal((failed?.error as Error).message, "엔진 실패");
  assert.equal(failed?.pdf, null);
  store.ensure("p1#1", "p1", make);
  assert.equal(n, 1);
  assert.equal(store.latestReady("p1"), null, "실패는 준비된 것이 아니다");
  store.retry("p1#1");
  assert.equal(n, 2);
  assert.equal(store.get("p1#1")?.status, "loading");
  await flush();
  assert.equal(store.get("p1#1")?.status, "ready");
  store.retry("p1#1"); // ready 의 retry 는 아무것도 하지 않는다
  assert.equal(n, 2);
});

test(`keep: ${PREVIEW_CACHE_MAX + 1}번째가 들어오면 가장 오래된 비-keep 항목 하나만 닫힌다`, async () => {
  const { store, opened } = setup();
  for (let i = 0; i < PREVIEW_CACHE_MAX; i++) store.ensure(`p${i}#1`, `p${i}`, maker(i).make);
  await flush();
  store.keep(new Set(["p0#1"])); // 가장 오래된 것은 지킨다
  assert.equal(opened.filter((p) => p.destroyed > 0).length, 0, "상한 안에서는 닫지 않는다");
  store.ensure("new#1", "new", maker(99).make);
  await flush();
  const closed = opened.filter((p) => p.destroyed > 0);
  assert.deepEqual(closed.map((p) => p.label), ["1"], "지킨 p0 다음으로 오래된 p1");
  assert.equal(closed[0]?.destroyed, 1);
  assert.equal(store.get("p1#1"), undefined);
  assert.equal(store.get("p0#1")?.status, "ready");
  assert.equal(store.get("new#1")?.status, "ready");
});

test("keep: 진행 중 항목을 keep 밖으로 밀면 signal 이 끊기고 항목이 사라진다(늦은 결과는 닫는다)", async () => {
  const { store, opened } = setup();
  const m = manual();
  store.ensure("p1#1", "p1", m.make);
  store.ensure("p1#1.2", "p1", maker(2).make);
  store.keep(new Set(["p1#1.2"]));
  assert.equal(m.calls[0]?.aborted, true);
  assert.equal(store.get("p1#1"), undefined);
  m.resolve(1); // 끊긴 뒤 도착한 응답
  await flush();
  assert.equal(store.get("p1#1"), undefined, "늦게 온 응답은 버린다");
  assert.ok(opened.every((p) => p.label !== "1" || p.destroyed === 1), "혹시 열었다면 닫는다");
  // 끊긴 키를 다시 요청하면 새로 만든다
  store.ensure("p1#1", "p1", m.make);
  assert.equal(m.calls.length, 2);
});

test("keep: 준비된 항목은 상한 안이면 keep 밖이어도 둔다(실행 취소로 돌아올 때 다시 만들지 않게)", async () => {
  const { store, opened } = setup();
  store.ensure("p1#1", "p1", maker(1).make);
  await flush();
  store.keep(new Set());
  assert.equal(store.get("p1#1")?.status, "ready");
  assert.equal(opened[0]?.destroyed, 0);
});

test("늦은 실패: 끊긴 요청의 오류는 failed 로 남지 않는다", async () => {
  const { store } = setup();
  const m = manual();
  store.ensure("p1#1", "p1", m.make);
  store.keep(new Set());
  m.reject(new Error("세션에 없는 원본"));
  await flush();
  assert.equal(store.get("p1#1"), undefined);
});

test("clear: 준비된 문서는 닫고 진행 중은 끊는다. 그 뒤 온 결과는 닫고 담지 않는다", async () => {
  const { store, opened } = setup();
  store.ensure("a#1", "a", maker(1).make);
  await flush();
  const m = manual();
  store.ensure("b#1", "b", m.make);
  store.clear();
  assert.equal(opened[0]?.destroyed, 1);
  assert.equal(m.calls[0]?.aborted, true);
  assert.equal(store.get("a#1"), undefined);
  m.resolve(2);
  await flush();
  assert.equal(store.get("b#1"), undefined);
  assert.ok(opened.slice(1).every((p) => p.destroyed === 1));
});

test("문서를 여는(load) 동안 끊기면 연 문서를 닫는다", async () => {
  const opened: FakePdf[] = [];
  let finish!: () => void;
  const store = createPreviewStore((bytes) =>
    new Promise((ok) => {
      finish = () => {
        const pdf = fakePdf(String(bytes[0]));
        opened.push(pdf);
        ok(pdf as unknown as PDFDocumentProxy);
      };
    }),
  );
  store.ensure("p1#1", "p1", maker(5).make);
  await flush();
  store.keep(new Set());
  finish();
  await flush();
  assert.equal(opened[0]?.destroyed, 1);
  assert.equal(store.get("p1#1"), undefined);
});

test("get 은 상태가 바뀔 때만 새 객체(useSyncExternalStore 스냅샷), 바뀌면 알린다", async () => {
  const { store, notified } = setup();
  store.ensure("p1#1", "p1", maker(1).make);
  const a = store.get("p1#1");
  assert.equal(store.get("p1#1"), a);
  const before = notified();
  await flush();
  assert.ok(notified() > before);
  assert.notEqual(store.get("p1#1"), a);
});

test("닫기 함수를 주면 그것으로 닫는다(화면 부품이 먼저 손을 떼게 — close-hooks)", async () => {
  const closed: string[] = [];
  const store = createPreviewStore(
    (bytes) => Promise.resolve(fakePdf(String(bytes[0])) as unknown as PDFDocumentProxy),
    (pdf) => {
      closed.push((pdf as unknown as FakePdf).label);
      return Promise.resolve();
    },
  );
  store.ensure("p1#1", "p1", maker(4).make);
  await flush();
  store.clear();
  assert.deepEqual(closed, ["4"]);
});

// 과제 9 수정 1회차(C1): 열쇠에 더한 회전이 들어간다 — latestReady 는 회전을 주면 그 회전의 미리보기만 고른다
test("latestReady(page, rotation): 그 회전의 준비된 것만(돌린 쪽에 옛 방향 미리보기를 주지 않는다)", async () => {
  const { store } = setup();
  store.ensure(previewKey("p1", 0, "1"), "p1", maker(1).make);
  await flush();
  store.ensure(previewKey("p1", 90, "1"), "p1", manual().make);
  assert.equal(store.latestReady("p1", 90), null, "90 은 아직 만드는 중 — 0 의 미리보기를 주지 않는다");
  assert.equal(store.latestReady("p1", 0)?.key, previewKey("p1", 0, "1"));
  assert.equal(store.latestReady("p1")?.key, previewKey("p1", 0, "1"), "회전을 주지 않으면 회전과 무관하게");
});
