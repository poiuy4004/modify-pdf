// 과제 12: 끼워 넣기 흐름(insert-flow.ts). 가짜 엔진·가짜 PDF.js·가짜 읽기(test-support/insert-fakes.ts), 실제 리듀서.
// 바탕 a 5쪽, 지금 쪽 자리 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FormSummary } from "../core/form-fields.ts";
import { createInsertFlow } from "./insert-flow.ts";
import {
  FOLDER_INSERT_TEXT, VIEW_ONLY_INSERT_REASON, insertEncryptionWarning, insertRefusalReason,
} from "./insert-text.ts";
import type { InsertState } from "./app-store.ts";
import { MB, RESTRICTED, commits, harness, order, pdfsOf, settle } from "./test-support/insert-fakes.ts";

const A = ["a:0", "a:1", "a:2", "a:3", "a:4"];

test("파일 하나(3쪽) 성공: insert-commit 한 번, a:2 뒤에, sources 에 새 원본, 끝나고 insert null·잠금 풀림·보고 없음", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf")], { afterId: "a:2" });
  assert.equal(h.state().editLock, "inserting", "부르는 즉시 잠근다");
  assert.equal(h.state().insert?.name, "b.pdf");
  await settle();
  assert.equal(commits(h), 1);
  const id = h.added[0]!.id;
  assert.deepEqual(order(h), ["a:0", "a:1", "a:2", `${id}:0`, `${id}:1`, `${id}:2`, "a:3", "a:4"]);
  const source = h.state().doc!.sources.get(id);
  assert.equal(source?.name, "b.pdf");
  assert.equal(source?.encrypted, false);
  assert.equal(h.state().insert, null);
  assert.equal(h.state().editLock, null);
  assert.equal(h.state().insertReport, null);
  // 원본 PDF.js 문서는 닫고, 정규화본은 문서가 쥔다(닫지 않는다). 엔진 원본은 놓지 않는다
  const [orig, norm] = [pdfsOf(h, "b.pdf").find((p) => p.kind === "original")!, pdfsOf(h, "b.pdf").find((p) => p.kind === "normalized")!];
  assert.equal(orig.closed, 1);
  assert.equal(norm.closed, 0);
  assert.equal(source?.pdf, norm as unknown);
  assert.deepEqual(h.dropped, []);
  assert.deepEqual(h.holds.get(id), { held: 1, released: 1 }, "넣는 동안 쥐고 커밋 뒤 놓는다(그 뒤는 sources 가 쥔다)");
});

test("afterId null → 맨 앞", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { pages: 2 })], { afterId: null });
  await settle();
  const id = h.added[0]!.id;
  assert.deepEqual(order(h), [`${id}:0`, `${id}:1`, ...A]);
  assert.equal(h.state().view.currentPage, 0, "첫 새 쪽으로 간다");
});

test("파일 둘: insert-commit 두 번(이력 두 칸), 둘째가 첫째의 마지막 쪽 바로 뒤, 진행 1/2 → 2/2", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { pages: 2 }), h.file("c.pdf", { pages: 1 })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 2);
  const [b, c] = h.added.map((x) => x.id);
  assert.deepEqual(order(h), ["a:0", "a:1", "a:2", `${b}:0`, `${b}:1`, `${c}:0`, "a:3", "a:4"]);
  assert.equal(h.state().doc!.history.past.length, 2);
  const states = h.dispatched.flatMap((a) => (a.type === "insert-state" && a.insert !== null ? [a.insert] : []));
  assert.ok(states.some((s) => s.index === 1 && s.total === 2 && s.name === "b.pdf"));
  assert.ok(states.some((s) => s.index === 2 && s.total === 2 && s.name === "c.pdf" && s.afterId === `${b}:1`));
  // 진행(단계)은 뒤로 가지 않는다
  const progress = states.map((s) => (s.index - 1) * 3 + s.step);
  assert.deepEqual(progress, [...progress].sort((x, y) => x - y));
});

test("첫 파일이 엔진에서 damaged: 순서 그대로, PDF.js 문서 닫힘, dropSource 없음, 둘째는 원래 afterId 뒤, 보고에 첫 파일", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { engineError: "damaged" }), h.file("c.pdf", { pages: 2 })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1);
  const c = h.added[1]!.id;
  assert.deepEqual(order(h), ["a:0", "a:1", "a:2", `${c}:0`, `${c}:1`, "a:3", "a:4"]);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => p.closed), [1]);
  assert.deepEqual(h.dropped, []);
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "b.pdf", reason: insertRefusalReason("damaged") }]);
  assert.deepEqual(h.holds.get(h.added[0]!.id), { held: 1, released: 1 });
});

test("쪽 수 불일치(PDF.js 4·엔진 3): 넣지 않음, dropSource 1번, PDF.js 문서 닫힘", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { pages: 4, enginePages: 3 })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(order(h), A);
  assert.deepEqual(h.dropped, [h.added[0]!.id]);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => p.closed), [1]);
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "b.pdf", reason: insertRefusalReason("page-count-mismatch") }]);
});

test("암호 판정 어긋남(PDF.js 암호·엔진 암호 없음): 넣지 않음, 이유 encryption-mismatch, dropSource 1번", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { pdfjsEncrypted: true, encryption: null })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(h.dropped, [h.added[0]!.id]);
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "b.pdf", reason: insertRefusalReason("encryption-mismatch") }]);
});

test("정규화본을 만들지 못함(normalize-failed 꼴: 정규화본 쪽 수가 다름)은 거절 + dropSource + 두 문서 닫힘", async () => {
  const h = harness();
  // 엔진은 3쪽이라 하고 정규화본 PDF.js 도 3쪽이지만, 원본 PDF.js 는 3쪽 — 같은 꼴을 만들기 위해 pageGeometry 를 틀리게 한다
  h.deps.viewer.pageGeometry = async () => ({ box: [0, 0, 1, 1], rotation: 0, userUnit: 1 });
  createInsertFlow(h.deps).start([h.file("b.pdf")], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(h.dropped, [h.added[0]!.id]);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => [p.kind, p.closed]), [["original", 1], ["normalized", 1]]);
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "b.pdf", reason: insertRefusalReason("normalize-failed") }]);
});

test("PDF 가 아닌 파일·빈 파일: 읽지 않고 실패 목록에, 나머지는 넣는다", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("x.txt", { head: "hello" }), h.file("e.pdf", { size: 0 }), h.file("b.pdf")], { afterId: "a:2" });
  await settle();
  assert.deepEqual(h.reads, ["b.pdf"]);
  assert.equal(commits(h), 1);
  assert.deepEqual(h.state().insertReport?.failures, [
    { name: "x.txt", reason: insertRefusalReason("not-pdf") },
    { name: "e.pdf", reason: insertRefusalReason("empty") },
  ]);
});

test("PDF.js 가 열지 못함·읽기 실패: 실패 목록에(open-failed·read-failed), 엔진에 보내지 않음", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("d.pdf", { pdfjsFails: true }), h.file("r.pdf", { readFails: true })], { afterId: "a:2" });
  await settle();
  assert.deepEqual(h.added, []);
  assert.deepEqual(h.state().insertReport?.failures, [
    { name: "d.pdf", reason: insertRefusalReason("open-failed") },
    { name: "r.pdf", reason: insertRefusalReason("read-failed") },
  ]);
  assert.equal(h.state().insert, null);
});

test("암호 문서: phase password → 틀린 암호면 wrongPassword 로 다시 묻고, 맞으면 들어가며 addSource 에 그 암호, 경고 한 줄", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("p.pdf", { password: "test1234" })], { afterId: "a:2" });
  await settle();
  let s = h.state().insert as InsertState;
  assert.equal(s.phase, "password");
  assert.equal(s.wrongPassword, false);
  assert.equal(s.name, "p.pdf");
  const firstAttempt = s.attempt;
  flow.submitPassword("틀림");
  await settle();
  s = h.state().insert as InsertState;
  assert.equal(s.phase, "password");
  assert.equal(s.wrongPassword, true);
  assert.ok(s.attempt > firstAttempt, "다시 물을 때마다 attempt 가 오른다(대화상자를 새로 띄운다)");
  flow.submitPassword("test1234");
  await settle();
  assert.equal(commits(h), 1);
  assert.equal(h.added[0]!.password, "test1234");
  assert.deepEqual(h.state().insertReport?.warnings, [insertEncryptionWarning("p.pdf")]);
  assert.deepEqual(h.state().insertReport?.failures, []);
  assert.equal(h.state().doc!.sources.get(h.added[0]!.id)?.encrypted, true);
});

test("암호 창에서 건너뛰기: 그 파일만 실패(password-skipped), 다음 파일 계속", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("p.pdf", { password: "pw" }), h.file("b.pdf")], { afterId: "a:2" });
  await settle();
  assert.equal(h.state().insert?.phase, "password");
  flow.skipPassword();
  await settle();
  assert.equal(commits(h), 1);
  assert.equal(h.added.length, 1);
  assert.equal(h.added[0]!.name, "b.pdf");
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "p.pdf", reason: insertRefusalReason("password-skipped") }]);
});

test("편집 제한 문서(엔진 encryption 있음·열기 암호 없음): 들어가고 경고", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("r.pdf", { pdfjsEncrypted: true, encryption: RESTRICTED })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1);
  assert.deepEqual(h.state().insertReport?.warnings, [insertEncryptionWarning("r.pdf")]);
});

test("읽지 못해 빠지는 객체(droppedObjects)·큰 그림 쪽을 세지 못함: 들어가고 경고에 그 파일 이름", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("o.pdf", { dropped: 2, largeImagePages: null })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1);
  const w = h.state().insertReport?.warnings ?? [];
  assert.equal(w.length, 2);
  assert.ok(w[0]!.includes("o.pdf") && w[0]!.includes("2개"), w[0]);
  assert.ok(w[1]!.includes("o.pdf") && w[1]!.includes("확인하지 못했습니다"), w[1]);
  assert.equal(h.state().doc!.sources.get(h.added[0]!.id)?.droppedObjects, 2);
});

test("끼워 넣은 문서의 forms 는 저장하지 않는다(D6 — 칸 요약은 바탕 것만)", async () => {
  const forms: FormSummary = { fields: [], xfa: "none", tabs: {}, complete: true };
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { forms })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1);
  assert.equal(Object.hasOwn(h.state().doc!.sources.get(h.added[0]!.id)!, "forms"), false);
});

test("insertSource 가 거절(쪽 0개): 그 파일 실패(insert-failed), 정규화본 닫힘·dropSource", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("z.pdf", { pages: 0 }), h.file("b.pdf", { pages: 1 })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1);
  assert.deepEqual(pdfsOf(h, "z.pdf").map((p) => p.closed), [1, 1]);
  assert.deepEqual(h.dropped, [h.added[0]!.id]);
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "z.pdf", reason: insertRefusalReason("insert-failed") }]);
});

test("한도: 지금 원본 30MB + 넣을 파일 25MB → confirm-large, 아직 아무것도 읽지 않음. continueLarge → 진행", async () => {
  const h = harness({ baseBytes: 30 * MB });
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("big.pdf", { size: 25 * MB })], { afterId: "a:2" });
  await settle();
  assert.equal(h.state().insert?.phase, "confirm-large");
  assert.equal(h.state().insert?.largeBytes, 55 * MB);
  assert.deepEqual(h.reads, []);
  flow.continueLarge();
  await settle();
  assert.equal(commits(h), 1);
});

test("한도: declineLarge → 아무것도 넣지 않고 insert null. 합이 기준 이하면 묻지 않는다", async () => {
  const h = harness({ baseBytes: 30 * MB });
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("big.pdf", { size: 25 * MB })], { afterId: "a:2" });
  await settle();
  flow.declineLarge();
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(h.reads, []);
  assert.equal(h.state().insert, null);
  assert.equal(h.state().editLock, null);
  const g = harness({ baseBytes: 30 * MB });
  createInsertFlow(g.deps).start([g.file("ok.pdf", { size: 20 * MB })], { afterId: "a:2" });
  await settle();
  assert.ok(!g.dispatched.some((a) => a.type === "insert-state" && a.insert?.phase === "confirm-large"));
  assert.equal(commits(g), 1);
});

test("한도: 파일 둘(합이 기준을 넘음)을 넣을 때 확인은 한 번만", async () => {
  const h = harness({ baseBytes: 30 * MB });
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { size: 15 * MB }), h.file("c.pdf", { size: 15 * MB })], { afterId: "a:2" });
  await settle();
  flow.continueLarge();
  await settle();
  const asks = h.dispatched.filter((a) => a.type === "insert-state" && a.insert?.phase === "confirm-large").length;
  assert.equal(asks, 1);
  assert.equal(commits(h), 2);
});

test("cancel(): 읽는 중 → 신호가 끊기고 커밋 없음, insert null, 쥐지 않음", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { pause: "read" })], { afterId: "a:2" });
  await settle();
  assert.ok(h.paused("b.pdf", "read"));
  flow.cancel();
  assert.equal(h.signals[0]!.aborted, true);
  assert.equal(h.state().insert, null);
  assert.equal(h.state().editLock, null);
  h.release("b.pdf", "read");
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(h.added, []);
  assert.equal(h.pdfs.length, 0);
});

test("cancel(): 첫 파일 커밋 뒤 둘째를 엔진이 확인하는 중 → 첫 파일은 남고 둘째는 dropSource·닫힘(각 한 번)", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf"), h.file("c.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  assert.ok(h.paused("c.pdf", "add"));
  assert.equal(commits(h), 1);
  flow.cancel();
  const c = h.added[1]!.id;
  assert.deepEqual(h.dropped, [c], "엔진에 보낸 원본을 놓는다(요청은 차례대로라 addSource 뒤에 처리된다)");
  assert.deepEqual(pdfsOf(h, "c.pdf").map((p) => p.closed), [1]);
  h.release("c.pdf", "add");
  await settle();
  assert.equal(commits(h), 1);
  assert.deepEqual(h.dropped, [c], "늦게 끝난 addSource 뒤에 다시 놓지 않는다");
  assert.deepEqual(pdfsOf(h, "c.pdf").map((p) => p.closed), [1], "정규화본은 만들지 않았다");
  assert.deepEqual(h.holds.get(c), { held: 1, released: 1 });
  assert.equal(h.state().doc!.history.present.order.length, 8);
});

test("cancel(): 취소 뒤 늦게 끝난 로드 → 커밋되지 않고 그 문서가 닫힌다", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  // 가짜 로드가 신호를 보지 않고 끝나는 경우(PDF.js 가 이미 연 뒤 abort 가 닿는 경합)
  const load = h.deps.viewer.load;
  h.deps.viewer.load = (bytes, ask) => load(bytes, ask, new AbortController().signal);
  flow.start([h.file("b.pdf", { pause: "load" })], { afterId: "a:2" });
  await settle();
  flow.cancel();
  h.release("b.pdf", "load");
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => p.closed), [1]);
  assert.deepEqual(h.added, []);
});

test("cancel(): 정규화본을 받는 중 → 원본 닫힘·dropSource 각 한 번, 늦게 온 정규화본도 닫힘", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { pause: "normalize" })], { afterId: "a:2" });
  await settle();
  assert.ok(h.paused("b.pdf", "normalize"));
  flow.cancel();
  h.release("b.pdf", "normalize");
  await settle();
  assert.equal(commits(h), 0);
  assert.deepEqual(h.dropped, [h.added[0]!.id]);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => [p.kind, p.closed]), [["original", 1]], "abort 된 정규화본 로드는 열지 않는다");
});

test("cancel(): 암호를 기다리는 중 → 커밋 없음, 보고에 그 파일을 실패로 넣지 않는다(사용자가 멈췄다)", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("p.pdf", { password: "pw" })], { afterId: "a:2" });
  await settle();
  flow.cancel();
  await settle();
  assert.equal(commits(h), 0);
  assert.equal(h.state().insert, null);
  assert.equal(h.state().insertReport, null);
});

test("stale: 엔진이 확인하는 중 문서가 닫힘(doc-released) → 커밋 없음, 원본 닫힘·dropSource·쥐기 놓기 각 한 번", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  h.store.dispatch({ type: "doc-released" });
  h.release("b.pdf", "add");
  await settle();
  assert.equal(h.state().doc, null);
  assert.equal(commits(h), 0);
  const id = h.added[0]!.id;
  assert.deepEqual(h.dropped, [id]);
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => p.closed), [1]);
  assert.deepEqual(h.holds.get(id), { held: 1, released: 1 });
  // 새 넣기를 받을 수 있다(잠금이 남지 않음)
  assert.equal(h.state().editLock, null);
});

test("보기 전용 문서에서 start → 아무것도 하지 않고 VIEW_ONLY_INSERT_REASON 보고", async () => {
  const h = harness({ viewOnly: true });
  createInsertFlow(h.deps).start([h.file("b.pdf")], { afterId: "a:2" });
  await settle();
  assert.deepEqual(h.heads, []);
  assert.equal(h.state().insert, null);
  assert.deepEqual(h.state().insertReport?.warnings, [VIEW_ONLY_INSERT_REASON]);
});

test("끼워 넣는 중 start 를 또 부름 → 무시", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { pause: "read" })], { afterId: "a:2" });
  await settle();
  const before = h.dispatched.length;
  flow.start([h.file("c.pdf")], { afterId: null });
  assert.equal(h.dispatched.length, before);
  h.release("b.pdf", "read");
  await settle();
  assert.deepEqual(h.added.map((x) => x.name), ["b.pdf"]);
});

test("폴더만 놓음 → 폴더 안내를 보고, 아무것도 읽지 않는다. 파일이 없으면 아무 일 없음", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([], { afterId: "a:2" }, { folders: 1 });
  assert.deepEqual(h.state().insertReport?.failures, [{ name: "", reason: FOLDER_INSERT_TEXT }]);
  const before = h.dispatched.length;
  flow.start([], { afterId: "a:2" });
  assert.equal(h.dispatched.length, before);
});

test("원본 번호는 nextSourceId 로 새로 받는다(같은 번호를 다시 쓰지 않는다)", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { engineError: "damaged" }), h.file("b.pdf")], { afterId: "a:2" });
  await settle();
  const ids = h.added.map((x) => x.id);
  assert.equal(new Set(ids).size, 2);
});

test("같은 파일을 두 번·바탕과 같은 이름의 파일을 넣어도 원본이 따로 생긴다", async () => {
  const h = harness();
  const flow = createInsertFlow(h.deps);
  const same = h.file("a.pdf");
  flow.start([same, same], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 2);
  assert.equal(h.state().doc!.sources.size, 3);
});

test("과제 12 검토 Minor 5: 여러 파일을 넣고 끝나면 첫 파일의 첫 새 쪽으로 가고, 알림은 넣은 파일 전부를 말한다(선택 없이 시작 → 선택 없음)", async () => {
  const h = harness();
  createInsertFlow(h.deps).start([h.file("b.pdf", { pages: 2 }), h.file("c.pdf", { pages: 1 }), h.file("d.pdf", { pages: 3 })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 3);
  const b = h.added[0]!.id;
  assert.equal(h.state().view.currentPage, order(h).indexOf(`${b}:0`), "첫 파일의 첫 새 쪽(4번째 자리)");
  assert.equal(h.state().view.currentPage, 3);
  assert.equal(h.state().editScroll?.goTo, 3);
  assert.equal(h.state().editScroll?.keep, null);
  assert.equal(h.state().editNotice?.text, "파일 3개의 쪽 6개를 4번째 자리부터 넣었습니다");
  assert.equal(h.state().editNotice?.undoable, false, "[실행 취소] 한 번은 마지막 파일만 되돌리므로 요약 알림에는 두지 않는다");
  assert.equal(h.state().selection.ids.size, 0);
});

test("과제 12 검토 Minor 5: 선택이 있던 채 여러 파일을 넣으면 넣은 쪽 전부를 고른다. 한 파일만 들어갔으면 그 파일의 알림 그대로", async () => {
  const h = harness();
  h.store.dispatch({ type: "select", mode: "only", id: "a:1" });
  createInsertFlow(h.deps).start([h.file("b.pdf", { pages: 2 }), h.file("x.pdf", { pdfjsFails: true }), h.file("c.pdf", { pages: 1 })], { afterId: "a:1" });
  await settle();
  const [b, c] = h.added.map((x) => x.id);
  assert.deepEqual([...h.state().selection.ids].sort(), [`${b}:0`, `${b}:1`, `${c}:0`].sort());
  assert.equal(h.state().editNotice?.text, "파일 2개의 쪽 3개를 3번째 자리부터 넣었습니다");
  const g = harness();
  createInsertFlow(g.deps).start([g.file("b.pdf", { pages: 2 }), g.file("x.pdf", { pdfjsFails: true })], { afterId: "a:1" });
  await settle();
  assert.equal(g.state().editNotice?.text, "b.pdf 의 쪽 2개를 3번째 자리에 넣었습니다");
  assert.equal(g.state().editNotice?.undoable, true);
});

test("과제 12 검토 Minor 9: 큰 합계 확인은 실행 취소로 이력에만 남은 원본(메모리에 그대로 있음)도 센다", async () => {
  const h = harness({ baseBytes: 20 * MB });
  const flow = createInsertFlow(h.deps);
  flow.start([h.file("b.pdf", { size: 20 * MB })], { afterId: "a:2" });
  await settle();
  assert.equal(commits(h), 1, "40MB 라 묻지 않는다");
  h.store.dispatch({ type: "undo" });
  assert.deepEqual(Object.keys(h.state().doc!.history.present.sources), ["a"]);
  flow.start([h.file("c.pdf", { size: 15 * MB })], { afterId: "a:2" });
  await settle();
  assert.equal(h.state().insert?.phase, "confirm-large", "present 만 세면 35MB 지만 쥔 원본은 55MB");
  assert.equal(h.state().insert?.largeBytes, 55 * MB);
});
