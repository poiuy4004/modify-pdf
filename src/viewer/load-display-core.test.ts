// 화면 표시용 열기의 흐름(과제 2 검토 M1): 암호 여부 판정이 실제로 결과에 실리는가, 판정하는 사이 취소되면 닫고 cancelled 인가.
// 판정은 실제 pdfjsSeesEncryption 에 가짜 문서 객체를 준다(PDF.js 워커 없이 Node 에서).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfjsSeesEncryption } from "./encryption-probe.ts";
import { loadWithDeps } from "./load-display-core.ts";
import type { DisplayLoadDeps } from "./load-display-core.ts";

const INCORRECT = 2;

interface Fake {
  deps: DisplayLoadDeps;
  pdf: PDFDocumentProxy;
  destroyed: number;
  closed: number;
  /** 판정 질문(getMetadata)이 나갔으면 그 답을 정한다 */
  answer: ((filter: string | null) => void) | null;
  /** onPassword 를 부른다(PDF.js 가 암호를 묻는 것처럼) */
  ask: ((reason: number) => Promise<string>) | null;
}

/** mode: plain(암호 없음)·encrypted(암호 필터)·reject(판정 질문 거절)·hang(답을 기다림) */
function fake(mode: "plain" | "encrypted" | "reject" | "hang", opts: { password?: boolean; quietDestroy?: boolean } = {}): Fake {
  let rejectMeta: ((e: unknown) => void) | null = null;
  const f: Fake = { deps: null as unknown as DisplayLoadDeps, pdf: null as unknown as PDFDocumentProxy, destroyed: 0, closed: 0, answer: null, ask: null };
  const pdf = {
    getMetadata: () => {
      if (mode === "reject") return Promise.reject(new Error("거절"));
      const info = (filter: string | null) => ({ info: { EncryptFilterName: filter }, metadata: null });
      if (mode === "plain") return Promise.resolve(info(null));
      if (mode === "encrypted") return Promise.resolve(info("Standard"));
      return new Promise((resolve, reject) => {
        rejectMeta = reject;
        f.answer = (filter) => resolve(info(filter));
      });
    },
    getPermissions: () => Promise.resolve(null),
  } as unknown as PDFDocumentProxy;
  f.pdf = pdf;
  let resolvePdf: (p: PDFDocumentProxy) => void = () => {};
  const promise = new Promise<PDFDocumentProxy>((resolve) => (resolvePdf = resolve));
  if (!opts.password) resolvePdf(pdf);
  f.deps = {
    open: () => ({
      promise,
      listenPassword: (handler) => {
        f.ask = (reason) =>
          new Promise((done) => {
            handler((pw) => {
              done(pw);
              resolvePdf(pdf);
            }, reason);
          });
      },
      destroy: async () => {
        f.destroyed++;
        if (!opts.quietDestroy) rejectMeta?.(new Error("destroyed")); // 실제 PDF.js 처럼 닫히면 남은 질문이 거절된다
      },
    }),
    seesEncryption: pdfjsSeesEncryption,
    close: async () => void f.closed++,
    incorrectPassword: INCORRECT,
  };
  return f;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("암호 없는 문서는 encrypted=false, 암호 문서는 true — 판정 결과가 그대로 실린다", async () => {
  const plain = await loadWithDeps(fake("plain").deps, new Uint8Array(1), async () => null);
  assert.equal(plain.ok && plain.encrypted, false);
  const enc = await loadWithDeps(fake("encrypted").deps, new Uint8Array(1), async () => null);
  assert.equal(enc.ok, true);
  assert.equal(enc.ok && enc.encrypted, true);
});

test("판정 질문이 거절되면 encrypted=true(막는 쪽)", async () => {
  const out = await loadWithDeps(fake("reject").deps, new Uint8Array(1), async () => null);
  assert.equal(out.ok && out.encrypted, true);
});

test("판정하는 사이 취소되면 ok 가 아니라 cancelled 이고, 열기 작업을 멈춘다", async () => {
  const f = fake("hang");
  const ac = new AbortController();
  const p = loadWithDeps(f.deps, new Uint8Array(1), async () => null, ac.signal);
  await tick();
  assert.ok(f.answer !== null, "판정 질문이 나갔다");
  ac.abort();
  assert.deepEqual(await p, { ok: false, reason: "cancelled" });
  assert.ok(f.destroyed >= 1);
});

test("판정 답이 취소 뒤에 와도(PDF.js 가 거절하지 않아도) cancelled 이고 문서를 닫는다", async () => {
  const f = fake("hang", { quietDestroy: true });
  const ac = new AbortController();
  const p = loadWithDeps(f.deps, new Uint8Array(1), async () => null, ac.signal);
  await tick();
  ac.abort();
  f.answer?.(null);
  assert.deepEqual(await p, { ok: false, reason: "cancelled" });
  assert.equal(f.closed, 1);
});

test("암호를 물으면 틀렸는지 알리고, 받아들여진 마지막 암호를 돌려준다. 암호 창을 닫으면 cancelled", async () => {
  const f = fake("encrypted", { password: true });
  const asked: boolean[] = [];
  const p = loadWithDeps(f.deps, new Uint8Array(1), async (wrong) => (asked.push(wrong), "test1234"));
  await tick();
  assert.equal(await f.ask?.(INCORRECT), "test1234");
  const out = await p;
  assert.deepEqual(asked, [true]);
  assert.equal(out.ok && out.password, "test1234");

  const g = fake("encrypted", { password: true });
  const q = loadWithDeps(g.deps, new Uint8Array(1), async () => null);
  await tick();
  void g.ask?.(1);
  await tick();
  assert.equal(g.destroyed, 1);
  void q; // 실제 PDF.js 는 destroy 로 promise 를 거절한다 — 가짜는 열린 채 두므로 결과를 기다리지 않는다
});
