import { test } from "node:test";
import assert from "node:assert/strict";
import type { Match, TextItem } from "../core/find.ts";
import { isPreviewTextKey, previewTextKey, type ViewPage } from "../core/view-pages.ts";
import { RedactedPageSkipped, runSearch, viewPageItems, type SearchCallbacks, type SearchDeps } from "./find-search.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const page = (...strs: string[]): TextItem[] => strs.map((str) => ({ str, hasEOL: false }));

interface Log {
  events: string[];
  matches: Match[];
}

function recorder(): { log: Log; cb: SearchCallbacks } {
  const log: Log = { events: [], matches: [] };
  return {
    log,
    cb: {
      onPage(p, found, hasText) {
        log.events.push(`page ${p} ${found.length}${hasText ? "" : " empty"}`);
        log.matches.push(...found);
      },
      onFailed: (p) => void log.events.push(`failed ${p}`),
      onDone: (truncated) => void log.events.push(`done${truncated ? " truncated" : ""}`),
    },
  };
}

function deps(pages: TextItem[][], opts: { slow?: Record<number, number>; fail?: number[] } = {}): SearchDeps & { reads: number[] } {
  const reads: number[] = [];
  return {
    reads,
    async getItems(p) {
      reads.push(p);
      await sleep(opts.slow?.[p] ?? 0);
      if (opts.fail?.includes(p)) throw new Error("읽기 실패");
      return pages[p] ?? [];
    },
    waitTurn: () => Promise.resolve(),
  };
}

const doc = [page("ab"), page("x"), page("ab ab"), page("")];

test("현재 쪽부터 끝까지, 그다음 처음부터 돈다", async () => {
  const { log, cb } = recorder();
  const d = deps(doc);
  await runSearch({ query: "ab", pageCount: 4, startPage: 2, signal: new AbortController().signal }, d, cb);
  assert.deepEqual(d.reads, [2, 3, 0, 1]);
  assert.deepEqual(log.events, ["page 2 2", "page 3 0 empty", "page 0 1", "page 1 0", "done"]);
});

test("느린 쪽이 있어도 순서대로, 실패한 쪽은 알리고 건너뛴다", async () => {
  const { log, cb } = recorder();
  await runSearch({ query: "ab", pageCount: 4, startPage: 0, signal: new AbortController().signal }, deps(doc, { slow: { 0: 30 }, fail: [1] }), cb);
  assert.deepEqual(log.events, ["page 0 1", "failed 1", "page 2 2", "page 3 0 empty", "done"]);
});

test("도중 취소: 끊긴 뒤에는 아무것도 알리지 않고 더 읽지 않는다", async () => {
  const { log, cb } = recorder();
  const abort = new AbortController();
  const d = deps(doc, { slow: { 1: 40 } });
  const run = runSearch({ query: "ab", pageCount: 4, startPage: 0, signal: abort.signal }, d, cb);
  await sleep(15);
  abort.abort();
  await run;
  assert.deepEqual(log.events, ["page 0 1"]);
  assert.deepEqual(d.reads, [0, 1]);
});

test("도중 검색어 변경: 앞 검색을 끊고 새로 시작하면 앞 검색의 늦은 결과는 오지 않는다", async () => {
  const first = recorder();
  const second = recorder();
  const a = new AbortController();
  const d = deps(doc, { slow: { 0: 40 } });
  const run1 = runSearch({ query: "ab", pageCount: 4, startPage: 0, signal: a.signal }, d, first.cb);
  await sleep(5);
  a.abort();
  const run2 = runSearch({ query: "x", pageCount: 4, startPage: 0, signal: new AbortController().signal }, d, second.cb);
  await Promise.all([run1, run2]);
  assert.deepEqual(first.log.events, []);
  assert.deepEqual(second.log.events, ["page 0 0", "page 1 1", "page 2 0", "page 3 0 empty", "done"]);
});

test("일치 상한: 넘으면 상한까지만 넣고 멈춘다(truncated)", async () => {
  const { log, cb } = recorder();
  const many = [page("a a a"), page("a a a"), page("a")];
  const d = deps(many);
  await runSearch({ query: "a", pageCount: 3, startPage: 0, signal: new AbortController().signal, max: 4 }, d, cb);
  assert.equal(log.matches.length, 4);
  assert.deepEqual(log.events, ["page 0 3", "page 1 1", "done truncated"]);
  assert.deepEqual(d.reads, [0, 1]);
});

test("빈 검색어나 쪽이 없으면 바로 끝", async () => {
  const { log, cb } = recorder();
  await runSearch({ query: "", pageCount: 4, startPage: 0, signal: new AbortController().signal }, deps(doc), cb);
  await runSearch({ query: "a", pageCount: 0, startPage: 0, signal: new AbortController().signal }, deps(doc), cb);
  assert.deepEqual(log.events, ["done", "done"]);
});

test("범위 밖 시작 쪽은 가까운 쪽으로", async () => {
  const { cb } = recorder();
  const d = deps(doc);
  await runSearch({ query: "ab", pageCount: 4, startPage: 9, signal: new AbortController().signal }, d, cb);
  assert.deepEqual(d.reads, [3, 0, 1, 2]);
});

test("차례 기다리기(waitTurn)는 쪽마다 부르고, 그 사이 끊기면 읽지 않는다", async () => {
  const { log, cb } = recorder();
  const abort = new AbortController();
  const d = deps(doc);
  let turns = 0;
  d.waitTurn = async () => {
    turns += 1;
    if (turns === 2) abort.abort();
  };
  await runSearch({ query: "ab", pageCount: 4, startPage: 0, signal: abort.signal }, d, cb);
  assert.deepEqual(d.reads, [0]);
  assert.deepEqual(log.events, ["page 0 1"]);
});

test("일치 상한: 딱 상한이면 멈추지 않고 끝까지(truncated 아님)", async () => {
  const { log, cb } = recorder();
  await runSearch({ query: "a", pageCount: 2, startPage: 0, signal: new AbortController().signal, max: 3 }, deps([page("a a a"), page("b")]), cb);
  assert.deepEqual(log.events, ["page 0 3", "page 1 0", "done"]);
});

test("실패하는 마지막 쪽을 읽는 중 끊기면 실패도 끝도 알리지 않는다", async () => {
  const { log, cb } = recorder();
  const abort = new AbortController();
  const run = runSearch({ query: "ab", pageCount: 2, startPage: 0, signal: abort.signal }, deps(doc, { slow: { 1: 40 }, fail: [1] }), cb);
  await sleep(15);
  abort.abort();
  await run;
  assert.deepEqual(log.events, ["page 0 1"]);
});

const vpage = (id: string, source: string | null, sourceIndex: number, content = ""): ViewPage => ({
  id,
  kind: source === null ? "blank" : "source",
  source,
  sourceIndex,
  drawRotation: 0,
  rotation: 0,
  geometry: { box: [0, 0, 1, 1], userUnit: 1, rotation: 0 },
  content,
});

test("편집 순서 [a:2, 빈 쪽, b:0]: 자리 1(빈 쪽)은 글자 없음·일치 없음, 자리 2 는 원본 b 쪽0 의 글자에서 찾는다. Match.page 는 자리", async () => {
  const texts: Record<string, TextItem[][]> = { a: [page("x"), page("x"), page("ab")], b: [page("ab ab")] };
  const reads: string[] = [];
  const getItems = viewPageItems([vpage("a:2", "a", 2), vpage("blank-1", null, -1), vpage("b:0", "b", 0)], async (source, index) => {
    reads.push(`${source}:${index}`);
    return texts[source]?.[index] ?? [];
  });
  const { log, cb } = recorder();
  await runSearch({ query: "ab", pageCount: 3, startPage: 0, signal: new AbortController().signal }, { getItems, waitTurn: () => Promise.resolve() }, cb);
  assert.deepEqual(log.events, ["page 0 1", "page 1 0 empty", "page 2 2", "done"]);
  assert.deepEqual(reads, ["a:2", "b:0"], "빈 쪽은 읽지 않는다");
  assert.deepEqual(log.matches.map((m) => m.page), [0, 2, 2]);
});

// 3단계 과제 9: 개체 있는 쪽은 미리보기 PDF 의 글(원래 글 + 넣은 텍스트 상자)로 찾는다
test("개체 있는 쪽: 미리보기가 준비되면 미리보기 글자 열쇠(previewTextKey — 쪽·더한 회전·판, 0쪽)로, 실패하면 원래 쪽 글로 찾는다", async () => {
  const texts: Record<string, TextItem[]> = { "a:0": page("원래"), [previewTextKey("a:0", 0, "1")]: page("원래", "넣은 글"), "a:1": page("둘째"), [previewTextKey("blank-1", 90, "2")]: page("빈 쪽 글") };
  const reads: string[] = [];
  const waited: string[] = [];
  const getItems = viewPageItems(
    [vpage("a:0", "a", 0, "1"), vpage("a:1", "a", 1, "3"), { ...vpage("blank-1", null, -1, "2"), rotation: 90 }, vpage("blank-2", null, -1, "4")],
    async (source, index) => {
      const key = isPreviewTextKey(source) ? source : `${source}:${index}`;
      reads.push(key);
      return texts[key] ?? [];
    },
    async (p) => {
      waited.push(`${p.id}#${p.content}`);
      return p.content === "1" || p.content === "2"; // a:1(판 3)·blank-2(판 4)는 미리보기 실패
    },
  );
  assert.deepEqual(await getItems(0), page("원래", "넣은 글"));
  assert.deepEqual(await getItems(1), page("둘째"), "실패하면 원래 쪽 글");
  assert.deepEqual(await getItems(2), page("빈 쪽 글"));
  assert.deepEqual(await getItems(3), [], "빈 쪽의 미리보기가 실패하면 글자 없음");
  assert.deepEqual(waited, ["a:0#1", "a:1#3", "blank-1#2", "blank-2#4"]);
  assert.deepEqual(reads, [previewTextKey("a:0", 0, "1"), "a:1", previewTextKey("blank-1", 90, "2")], "글자 열쇠에 그 쪽의 더한 회전");
});

test("개체 없는 쪽은 미리보기를 기다리지 않는다", async () => {
  let waited = 0;
  const getItems = viewPageItems([vpage("a:0", "a", 0)], async () => page("x"), async () => {
    waited += 1;
    return true;
  });
  assert.deepEqual(await getItems(0), page("x"));
  assert.equal(waited, 0);
});

// 5단계 B1 과제 10(약속 ⑩·D24): 가린 쪽은 미리보기가 없으면 원본 글로 돌아가지 않고 건너뛴다
test("가린 쪽(⑩): 미리보기가 준비되면 그 글로 찾고, 실패하면 원본 글을 읽지 않고 건너뛴다(RedactedPageSkipped)", async () => {
  const RA = "__i_r1.2.3.4.5";
  const reads: string[] = [];
  const getItems = viewPageItems(
    [vpage("a:0", "a", 0, RA), vpage("a:1", "a", 1, `7${RA}`), vpage("blank-1", null, -1, RA)],
    async (source, index) => {
      reads.push(isPreviewTextKey(source) ? source : `${source}:${index}`);
      return page("가린 뒤 글");
    },
    async (p) => p.id === "a:0",
  );
  assert.deepEqual(await getItems(0), page("가린 뒤 글"));
  await assert.rejects(getItems(1), RedactedPageSkipped);
  await assert.rejects(getItems(2), RedactedPageSkipped, "빈 쪽도 같은 규칙");
  assert.deepEqual(reads, [previewTextKey("a:0", 0, RA)], "원본 쪽 글(a:1)은 읽지 않는다");
});

test("가린 쪽(⑩): 미리보기를 기다릴 길이 없어도(preview 없음) 원본 글을 읽지 않고 건너뛴다", async () => {
  const getItems = viewPageItems([vpage("a:0", "a", 0, "__i_r1.2.3.4.5")], async () => page("원본 글"));
  await assert.rejects(getItems(0), RedactedPageSkipped);
});

test("runSearch: 건너뛴 가린 쪽은 onSkipped 로 알리고(읽기 실패가 아니다) 다음 쪽을 찾는다", async () => {
  const { log, cb } = recorder();
  const skipped: number[] = [];
  const d: SearchDeps = {
    async getItems(p) {
      if (p === 1) throw new RedactedPageSkipped();
      return page("ab");
    },
    waitTurn: () => Promise.resolve(),
  };
  await runSearch({ query: "ab", pageCount: 3, startPage: 0, signal: new AbortController().signal }, d, { ...cb, onSkipped: (p) => void skipped.push(p) });
  assert.deepEqual(log.events, ["page 0 1", "page 2 1", "done"]);
  assert.deepEqual(skipped, [1]);
});
