import { test } from "node:test";
import assert from "node:assert/strict";
import { initialAppState, reduceApp, type AppState, type OpenDocument } from "./app-store.ts";

const fakeDoc = { name: "a.pdf", sourceId: "doc-1", pages: [{}, {}] } as unknown as OpenDocument;
const opening: AppState = { ...initialAppState, phase: { kind: "opening", name: "a.pdf" } };
const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
const withQuery = reduceApp(reduceApp(ready, { type: "find-open" }), { type: "find-query", query: "계약" });

test("문서가 없으면 찾기 동작을 받지 않는다", () => {
  assert.equal(reduceApp(initialAppState, { type: "find-open" }), initialAppState);
});

test("문서가 있으면 찾기 상태가 바뀐다", () => {
  assert.equal(withQuery.find.open, true);
  assert.equal(withQuery.find.status, "searching");
});

test("새 파일 거절·큰 파일 질문 취소로 문서에 돌아와도 찾기 상태는 그대로", () => {
  const s = reduceApp(withQuery, { type: "failed", reason: "not-pdf", name: "b.txt" });
  assert.equal(s.find, withQuery.find);
});

test("새 문서를 읽기 시작하거나 문서를 놓으면 찾기는 처음 값(검색어도 지운다)", () => {
  assert.equal(reduceApp(withQuery, { type: "read-started", name: "b.pdf", total: 1 }).find, initialAppState.find);
  assert.equal(reduceApp(withQuery, { type: "doc-released" }).find, initialAppState.find);
});
