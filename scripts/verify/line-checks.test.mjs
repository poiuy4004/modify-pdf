import { test } from "node:test";
import assert from "node:assert/strict";
import { checkErased, checkKeepOrigins, checkNoOrphanContent, checkRetypeBytes, countCodeRuns } from "./line-checks.mjs";
import { compareOrigins } from "./line-pen.mjs";

const b = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

test("원점 견주기: 편집한 글자를 빼고 모두 같아야 한다", () => {
  const before = [{ k: 0, x: 100, y: 700 }, { k: 1, x: 106, y: 700 }, { k: 2, x: 112, y: 700 }];
  const same = before.map((g) => ({ ...g }));
  assert.deepEqual(compareOrigins(before, same, { map: (k) => k, tol: 1e-3 }), { same: true, worst: 0, firstDiff: null });
  const moved = [before[0], before[1], { k: 2, x: 112.01, y: 700 }];
  const r = compareOrigins(before, moved, { map: (k) => k, tol: 1e-3 });
  assert.equal(r.same, false);
  assert.equal(r.firstDiff, 2);
  assert.ok(Math.abs(r.worst - 0.01) < 1e-9);
});

test("원점 견주기: 글자 수가 달라지면 색인을 옮겨 견준다", () => {
  const before = [{ k: 0, x: 0, y: 0 }, { k: 1, x: 6, y: 0 }, { k: 2, x: 0, y: -20 }];
  const after = [{ k: 0, x: 0, y: 0 }, { k: 1, x: 0, y: -20 }]; // 글자 1 을 지웠다
  assert.equal(compareOrigins(before, after, { map: (k) => (k === 1 ? null : k > 1 ? k - 1 : k), tol: 1e-3 }).same, true);
});

test("같은 글자로 되쓰기: 바이트가 같아야 한다", () => {
  assert.equal(checkRetypeBytes(b("BT (AB) Tj ET\n"), b("BT (AB) Tj ET\n")).pass, true);
  assert.equal(checkRetypeBytes(b("BT (AB) Tj ET\n"), b("BT [(AB)] TJ ET\n")).pass, false);
  const r = checkRetypeBytes(b("BT (AB) Tj ET\n"), b("BT (AC) Tj ET\n")); // 길이가 같고 한 바이트만 다르다
  assert.equal(r.pass, false);
  assert.equal(r.detail.firstDiff, 5);
});

test("코드 열 세기: 표기와 무관하게 풀린 데이터에서 센다", () => {
  const content = b("BT (AB) Tj <4142> Tj [(A) 5 (B)] TJ (A\\102) Tj ET");
  assert.equal(countCodeRuns(content, Uint8Array.of(0x41, 0x42)), 3); // (AB), <4142>, (A\102) — TJ 로 갈린 A·B 는 이어진 열이 아니다
});

test("코드 열 세기: 글자 아닌 곳(이름·주석·인라인 그림)의 바이트는 세지 않는다", () => {
  const content = b("/AB gs % (AB)\nBT (xABy) Tj ET");
  assert.equal(countCodeRuns(content, Uint8Array.of(0x41, 0x42)), 1);
});

test("지운 글: 결과 횟수 = 원본 횟수 − 지운 횟수", () => {
  const before = b("BT (AB) Tj (AB) Tj ET"), after = b("BT () Tj (AB) Tj ET");
  assert.equal(checkErased(before, after, Uint8Array.of(0x41, 0x42), 1).pass, true);
  assert.equal(checkErased(before, before, Uint8Array.of(0x41, 0x42), 1).pass, false);
});

test("닿지 않는 내용 스트림: 깨끗한 파일은 통과하고 옛 스트림을 남긴 파일은 잡는다", async () => {
  const { PDFDocument, PDFName } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(b("BT ET"))));
  const clean = await doc.save({ useObjectStreams: false });
  assert.equal((await checkNoOrphanContent(clean)).pass, true);
  doc.context.register(doc.context.stream(b("BT (old text) Tj ET"))); // 어디서도 닿지 않는 내용 스트림
  const dirty = await doc.save({ useObjectStreams: false });
  const r = await checkNoOrphanContent(dirty);
  assert.equal(r.pass, false);
  assert.equal(r.detail.orphans.length, 1);
});

test("원점 유지: 결과 쪽의 글자가 하나 많으면(앞 원점이 모두 같아도) 실패", () => {
  const a = [{ k: 0, x: 0, y: 0 }, { k: 1, x: 6, y: 0 }];
  const ok = checkKeepOrigins(new Map([[0, a]]), new Map([[0, a.map((g) => ({ ...g }))]]));
  assert.equal(ok.pass, true);
  const more = checkKeepOrigins(new Map([[0, a]]), new Map([[0, [...a, { k: 2, x: 12, y: 0 }]]]));
  assert.equal(more.pass, false);
  assert.equal(more.detail.pages[0].firstDiff, 2);
});

test("닿지 않는 내용 스트림: 트레일러(/Info)에서는 닿아도 쪽에서 닿지 않는 옛 내용 스트림을 잡는다", async () => {
  const { PDFDocument, PDFName } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(b("BT ET"))));
  doc.setTitle("t");
  const old = doc.context.register(doc.context.stream(b("BT (old text) Tj ET")));
  doc.getInfoDict().set(PDFName.of("Old"), old); // 쪽 밖 경로로만 매달린 옛 내용
  const r = await checkNoOrphanContent(await doc.save({ useObjectStreams: false }));
  assert.equal(r.pass, false);
  assert.deepEqual(r.detail.orphans.map((o) => o.via), ["page"]);
});

test("화면=저장의 저장본 줄 정보: 줄 전부 지움은 그 줄을 빼고 번호를 당겨 견준다", async () => {
  const { savedLinesAgree } = await import("./line-checks-flow.mjs");
  const info = { lines: [{ line: 0, print: "p0", text: "a" }, { line: 1, print: "p1", text: "b" }, { line: 2, print: "p2", text: "c" }] };
  const ok = { lines: [{ line: 0, print: "p0", text: "a" }, { line: 1, print: "p2", text: "c" }] };
  assert.equal(savedLinesAgree(info, ok, new Map([[1, ""]])), true);
  const changed = { lines: [{ line: 0, print: "p0", text: "a" }, { line: 1, print: "pX", text: "c" }] };
  assert.equal(savedLinesAgree(info, changed, new Map([[1, ""]])), false);
});

test("닿지 않는 내용 스트림: 쪽 밖에 매달린 JavaScript 동작 스트림(찍기 문자열 없음)은 옛 내용으로 치지 않는다(과제 15 재검토 Minor 2 — 과제 16)", async () => {
  const { PDFDocument, PDFName } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(b("BT ET"))));
  const js = doc.context.register(doc.context.stream(b("app.alert('x'); var t = (1) ;")));
  doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript", JS: js })); // 트레일러에서는 닿고 쪽에서는 닿지 않는다
  assert.equal((await checkNoOrphanContent(await doc.save({ useObjectStreams: false }))).pass, true);
});

test("화면=저장(B — 조정자 판정, 과제 12 수정 1): 줄 번호·글·첫 글자 원점(1e-3pt)으로 견주고, 지문만 다른 줄은 실패가 아니라 기록", async () => {
  const { savedLinesByOrigin } = await import("./line-checks-flow.mjs");
  const L = (line, print, text) => ({ line, print, text, box: [0, 100, 50, 110] });
  const firsts = (pairs) => new Map(pairs.map(([n, x, y]) => [n, [x, y]]));
  const info = { lines: [L(0, "p0", "a"), L(1, "p1", "b"), L(2, "p2", "c")] };
  const before = firsts([[0, 395.795, 100], [1, 10, 90], [2, 20, 80]]);
  const edited = new Map([[1, "B!"]]);
  const saved = { lines: [L(0, "pZ", "a"), L(1, "p1", "B!"), L(2, "p2", "c")] };
  // 1e-13 만큼 다른 x 로 지문이 갈린 줄(줄 0) — 통과, 기록에 남는다
  const drift = firsts([[0, 395.79499999999996, 100], [1, 10, 90], [2, 20, 80]]);
  assert.deepEqual(savedLinesByOrigin(info, saved, edited, { before, saved: drift }), { ok: true, printDiffs: [0] });
  // 첫 글자 원점이 x 로 0.01pt, 또는 y 로만 0.01pt 옮겨진 줄 — 실패
  assert.equal(savedLinesByOrigin(info, saved, edited, { before, saved: firsts([[0, 395.805, 100], [1, 10, 90], [2, 20, 80]]) }).ok, false);
  assert.equal(savedLinesByOrigin(info, saved, edited, { before, saved: firsts([[0, 395.795, 100.01], [1, 10, 90], [2, 20, 80]]) }).ok, false, "y 만 옮김");
  // 첫 글자 원점을 모르는 고치지 않은 줄 — 실패
  assert.equal(savedLinesByOrigin(info, saved, edited, { before, saved: firsts([[1, 10, 90], [2, 20, 80]]) }).ok, false);
  // 고치지 않은 줄의 글이 다름 — 실패
  const text = { lines: [L(0, "p0", "a"), L(1, "p1", "B!"), L(2, "p2", "x")] };
  assert.equal(savedLinesByOrigin(info, text, edited, { before, saved: before }).ok, false);
  // 편집한 줄의 글이 새 글과 다름 — 실패
  const editedWrong = { lines: [L(0, "p0", "a"), L(1, "p1", "b"), L(2, "p2", "c")] };
  assert.equal(savedLinesByOrigin(info, editedWrong, edited, { before, saved: before }).ok, false);
  // 고치지 않은 줄의 번호가 다름 — 실패
  const renumbered = { lines: [L(0, "p0", "a"), L(1, "p1", "B!"), L(5, "p2", "c")] };
  assert.equal(savedLinesByOrigin(info, renumbered, edited, { before, saved: before }).ok, false);
  // 줄 전부 지움은 빼고 번호를 당긴다(A 와 같다) — 저장본의 첫 글자 원점은 당긴 번호로 찾는다
  const gone = { lines: [L(0, "p0", "a"), L(1, "p2", "c")] };
  assert.deepEqual(savedLinesByOrigin(info, gone, new Map([[1, ""]]), { before, saved: firsts([[0, 395.795, 100], [1, 20, 80]]) }), { ok: true, printDiffs: [] });
});
