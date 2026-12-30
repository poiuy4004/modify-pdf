import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { previewTextKey } from "../core/view-pages.ts";
import { createPageTextCache } from "./page-text-cache.ts";

type RawItem = { str: string; hasEOL: boolean; transform?: number[] } | { type: string };

function fakePdf(pages: RawItem[][], opts: { fail?: Set<number> } = {}) {
  const calls: number[] = [];
  const loadingTask = { destroyed: false };
  const pdf = {
    loadingTask,
    async getPage(n: number) {
      if (loadingTask.destroyed) throw new Error("닫힘");
      return {
        async getTextContent(params?: object) {
          assert.equal(params, undefined); // 기본 옵션(글자층과 같은 항목 번호)
          calls.push(n - 1);
          if (opts.fail?.has(n - 1)) throw new Error("읽기 실패");
          return { items: pages[n - 1] ?? [] };
        },
      };
    },
  };
  return { pdf: pdf as unknown as PDFDocumentProxy, calls, loadingTask };
}

/** 원본 "a" 하나만 아는 문서 찾기 */
const only = (pdf: PDFDocumentProxy) => (source: string) => (source === "a" ? pdf : null);

test("쪽 글자를 str·hasEOL 만 남겨 돌려주고, 두 번째는 다시 읽지 않는다", async () => {
  const { pdf, calls } = fakePdf([[{ str: "가", hasEOL: true, transform: [1] }, { str: "나", hasEOL: false }]]);
  const cache = createPageTextCache(only(pdf));
  assert.deepEqual(await cache.get("a", 0), [
    { str: "가", hasEOL: true },
    { str: "나", hasEOL: false },
  ]);
  const again = await cache.get("a", 0);
  assert.equal(again, await cache.get("a", 0));
  assert.deepEqual(calls, [0]);
});

test("동시에 같은 쪽을 두 번 물어도 한 번만 읽는다", async () => {
  const { pdf, calls } = fakePdf([[{ str: "a", hasEOL: false }]]);
  const cache = createPageTextCache(only(pdf));
  const [a, b] = await Promise.all([cache.get("a", 0), cache.get("a", 0)]);
  assert.equal(a, b);
  assert.deepEqual(calls, [0]);
});

test("글자 항목이 아닌 것(표시 내용 묶음)은 뺀다", async () => {
  const { pdf } = fakePdf([[{ type: "beginMarkedContent" }, { str: "a", hasEOL: false }]]);
  assert.deepEqual(await createPageTextCache(only(pdf)).get("a", 0), [{ str: "a", hasEOL: false }]);
});

test("실패는 담아 두지 않는다(다시 물으면 다시 읽는다)", async () => {
  const fail = new Set([0]);
  const { pdf, calls } = fakePdf([[{ str: "a", hasEOL: false }]], { fail });
  const cache = createPageTextCache(only(pdf));
  await assert.rejects(cache.get("a", 0));
  fail.clear();
  assert.deepEqual(await cache.get("a", 0), [{ str: "a", hasEOL: false }]);
  assert.deepEqual(calls, [0, 0]);
});

test("글자 수 상한을 넘으면 오래 안 쓴 쪽부터 버리고, 필요하면 다시 읽는다", async () => {
  const pages = [0, 1, 2].map((i) => [{ str: "x".repeat(4) + i, hasEOL: false }]); // 쪽마다 5자
  const { pdf, calls } = fakePdf(pages);
  const cache = createPageTextCache(only(pdf), { maxChars: 10 });
  await cache.get("a", 0);
  await cache.get("a", 1);
  await cache.get("a", 0); // 0 을 최근으로
  await cache.get("a", 2); // 1 이 버려진다
  assert.deepEqual(cache.stats(), { pages: 2, chars: 10 });
  await cache.get("a", 0);
  await cache.get("a", 1);
  assert.deepEqual(calls, [0, 1, 2, 1]);
});

test("clear: 담은 것을 버리고, 그 전에 시작한 읽기의 결과도 담지 않는다", async () => {
  const { pdf, calls } = fakePdf([[{ str: "a", hasEOL: false }]]);
  const cache = createPageTextCache(only(pdf));
  const pending = cache.get("a", 0);
  cache.clear();
  await pending;
  assert.deepEqual(cache.stats(), { pages: 0, chars: 0 });
  await cache.get("a", 0);
  assert.deepEqual(calls, [0, 0]);
});

test("닫힌 문서는 바로 거절한다(getPage 의 동기 예외 대신)", async () => {
  const { pdf, loadingTask } = fakePdf([[{ str: "a", hasEOL: false }]]);
  loadingTask.destroyed = true;
  await assert.rejects(createPageTextCache(only(pdf)).get("a", 0));
});

test("원본마다 따로 읽는다: a 의 1쪽과 b 의 1쪽은 다른 항목이고, 두 번째 get 은 다시 읽지 않는다", async () => {
  const a = fakePdf([[{ str: "a0", hasEOL: false }], [{ str: "a1", hasEOL: false }]]);
  const b = fakePdf([[{ str: "b0", hasEOL: false }], [{ str: "b1", hasEOL: false }]]);
  const docs: Record<string, PDFDocumentProxy> = { a: a.pdf, b: b.pdf };
  const cache = createPageTextCache((s) => docs[s] ?? null);
  assert.deepEqual(await cache.get("a", 1), [{ str: "a1", hasEOL: false }]);
  assert.deepEqual(await cache.get("b", 1), [{ str: "b1", hasEOL: false }]);
  await cache.get("a", 1);
  assert.deepEqual(a.calls, [1]);
  assert.deepEqual(b.calls, [1]);
  assert.deepEqual(cache.stats(), { pages: 2, chars: 4 });
});

test("상한은 원본을 합쳐 하나로 센다", async () => {
  const a = fakePdf([[{ str: "aaaaa", hasEOL: false }]]);
  const b = fakePdf([[{ str: "bbbbb", hasEOL: false }]]);
  const docs: Record<string, PDFDocumentProxy> = { a: a.pdf, b: b.pdf };
  const cache = createPageTextCache((s) => docs[s] ?? null, { maxChars: 5 });
  await cache.get("a", 0);
  await cache.get("b", 0);
  assert.deepEqual(cache.stats(), { pages: 1, chars: 5 });
  await cache.get("a", 0);
  assert.deepEqual(a.calls, [0, 0], "a 가 버려져 다시 읽었다");
});

test("dropSource: 놓인 원본의 항목을 지우고, 그 전에 시작한 그 원본의 읽기 결과도 담지 않는다. 다른 원본은 그대로", async () => {
  const a = fakePdf([[{ str: "a", hasEOL: false }]]);
  const b = fakePdf([[{ str: "b", hasEOL: false }], [{ str: "bb", hasEOL: false }]]);
  const docs: Record<string, PDFDocumentProxy> = { a: a.pdf, b: b.pdf };
  const cache = createPageTextCache((s) => docs[s] ?? null);
  await cache.get("a", 0);
  await cache.get("b", 0);
  const late = cache.get("b", 1);
  cache.dropSource("b");
  await late;
  assert.deepEqual(cache.stats(), { pages: 1, chars: 1 });
  await cache.get("a", 0);
  assert.deepEqual(a.calls, [0]);
});

test("문서를 찾지 못하는 원본(놓임)은 거절한다", async () => {
  const cache = createPageTextCache(() => null);
  await assert.rejects(cache.get("x", 0));
});

// 3단계 과제 9: 미리보기 글자 열쇠(view-pages.ts previewTextKey — 쪽·더한 회전·판)도 받는다 — 그 미리보기 문서의 첫 쪽
test("preview: 열쇠는 resolve 가 준 미리보기 문서의 첫 쪽을 읽고, 같은 열쇠는 다시 읽지 않는다", async () => {
  const { pdf, calls } = fakePdf([[{ str: "넣은 글", hasEOL: false }]]);
  const asked: string[] = [];
  const cache = createPageTextCache((source) => {
    asked.push(source);
    return source === previewTextKey("p1", 90, "1.2") ? pdf : null;
  });
  assert.deepEqual(await cache.get(previewTextKey("p1", 90, "1.2"), 0), [{ str: "넣은 글", hasEOL: false }]);
  await cache.get(previewTextKey("p1", 90, "1.2"), 0);
  assert.deepEqual(calls, [0]);
  assert.deepEqual(asked, [previewTextKey("p1", 90, "1.2")]);
  assert.equal(cache.stats().pages, 1);
  await assert.rejects(cache.get(previewTextKey("p1", 90, "9"), 0), "준비되지 않은 미리보기(null)는 거절");
});
