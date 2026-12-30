// 과제 12: 열린 문서의 안내(doc-notices.ts). 쪽 수 안내는 바탕 문서가 아니라 지금 편집 상태의 쪽 수 기준이다(설계 결정 15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { docNotices } from "./doc-notices.ts";
import { createDocState } from "../core/doc-state.ts";
import { commit, createHistory } from "../core/history.ts";
import { insertSource } from "../core/page-ops.ts";
import type { Diagnosis } from "../engine/protocol.ts";
import type { OpenDocument } from "./app-store.ts";
import { loadedSource, makeOpenDoc } from "./test-support/open-doc.ts";

const diagnosis: Diagnosis = {
  scan: { sampled: 5, noText: 0, invisibleOnly: 0, unknown: 0, total: 5 },
  signatureCount: 0,
  restricted: false,
  encryptedWithOpenPassword: false,
  oversize: { pages: false, bytes: false },
};

function docWith(pageCount: number, inserted: number): OpenDocument {
  const base = createDocState({ id: "a", name: "a.pdf", byteLength: 3, pageCount });
  let history = createHistory(base);
  const extra = [];
  if (inserted > 0) {
    history = commit(history, insertSource(base, { id: "b", name: "b.pdf", byteLength: 3, pageCount: inserted }, pageCount));
    extra.push(loadedSource("b", { pageCount: inserted }));
  }
  const doc = makeOpenDoc({ sourceId: "a", pageCount, history, extra });
  return { ...doc, diagnosis };
}

const pageNotice = (doc: OpenDocument) => docNotices(doc).find((n) => n.id === "oversize-pages");

test("바탕 5쪽 + 끼워 넣은 101쪽 = 106쪽 → 쪽 수 안내(106쪽)", () => {
  const n = pageNotice(docWith(5, 101));
  assert.ok(n !== undefined);
  assert.ok(n.text.includes("106쪽"), n.text);
});

test("넣지 않은 5쪽 문서는 쪽 수 안내 없음, 바탕만 120쪽이면 있다(120쪽)", () => {
  assert.equal(pageNotice(docWith(5, 0)), undefined);
  const big = docWith(120, 0);
  const n = pageNotice({ ...big, diagnosis: { ...diagnosis, oversize: { pages: true, bytes: false } } });
  assert.ok(n?.text.includes("120쪽"));
});

test("바탕 120쪽에서 쪽을 지워 90쪽이 되면 안내가 사라진다(지금 쪽 수 기준)", () => {
  const big = docWith(120, 0);
  const present = big.history.present;
  const order = present.order.slice(0, 90);
  const next = { ...present, order, pages: Object.fromEntries(order.map((id) => [id, present.pages[id]!])) };
  const doc: OpenDocument = { ...big, diagnosis: { ...diagnosis, oversize: { pages: true, bytes: false } }, history: commit(big.history, next) };
  assert.equal(pageNotice(doc), undefined);
});

test("엔진이 읽지 못해 빠지는 부분(바탕)의 안내는 그대로 끝에 붙는다", () => {
  const doc = docWith(5, 0);
  const base = doc.sources.get("a")!;
  const withDropped: OpenDocument = { ...doc, sources: new Map([["a", { ...base, droppedObjects: 3 }]]) };
  const notices = docNotices(withDropped);
  assert.equal(notices.at(-1)?.id, "dropped-objects");
});
