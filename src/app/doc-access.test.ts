import { test } from "node:test";
import assert from "node:assert/strict";
import { commit, createHistory } from "../core/history.ts";
import { deletePages } from "../core/page-ops.ts";
import { initialAppState, type AppState } from "./app-store.ts";
import { baseSource, currentPageId, pageCountOf } from "./doc-access.ts";
import { baseState, loadedSource, makeOpenDoc } from "./test-support/open-doc.ts";

test("baseSource: 바탕 문서의 원본(끼워 넣은 원본이 있어도)", () => {
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 3, extra: [loadedSource("b")] });
  assert.equal(baseSource(doc).id, "a");
  assert.equal(baseSource(doc), doc.sources.get("a"));
});

test("baseSource: 바탕 원본이 sources 에 없으면 던진다(불변식 위반)", () => {
  const doc = makeOpenDoc({ sourceId: "a" });
  assert.throws(() => baseSource({ ...doc, sources: new Map() }));
});

test("pageCountOf: 원본 쪽 수가 아니라 지금 상태의 쪽 수", () => {
  const s0 = baseState("a", 5);
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 5, history: commit(createHistory(s0), deletePages(s0, ["a:0", "a:1"])) });
  assert.equal(pageCountOf(doc), 3);
  assert.equal(baseSource(doc).pages.length, 5);
});

test("currentPageId: 지금 자리의 쪽 번호, 문서가 없거나 범위 밖이면 undefined", () => {
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 3 });
  const at = (currentPage: number): AppState => ({ ...initialAppState, doc, view: { ...initialAppState.view, currentPage } });
  assert.equal(currentPageId(at(1)), "a:1");
  assert.equal(currentPageId(at(7)), undefined);
  assert.equal(currentPageId(initialAppState), undefined);
});
