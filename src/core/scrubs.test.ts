// 5단계 B3 과제 3: 지우기 선택 DocState.scrubs — 합치기(D13)·꼴 검사·효력과 떼어 낸 상태로 옮기기(D25 ①④)·열쇠 구간(D25 ②)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, type DocState } from "./doc-state.ts";
import { insertSource, subsetState } from "./page-ops.ts";
import { REMNANT_TERMS_MAX } from "./redact-limits.ts";
import { previewState } from "./preview-state.ts";
import { addRedaction, markApplied } from "./redactions.ts";
import { anyScrub, carryScrubs, isScrubs, mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS, previewScrubs, sameScrubs, scrubKeyOn, scrubsInEffect, termsHash, touches } from "./scrubs.ts";

const PAGES = { found: ["p2"], attachments: ["p3"] };
const OFF = NO_SCRUB_CHOICE;

test("mergeScrubs: 켠 것은 남고 새로 켤 수 있다, 말·쪽은 이번 계획의 것", () => {
  const ORDER = ["p1", "p2", "p3"];
  const a = mergeScrubs(NO_SCRUBS, { ...OFF, docInfo: true }, ["kim"], PAGES, ORDER);
  const b = mergeScrubs(a, { ...OFF, found: true }, ["kim", "lee"], PAGES, ORDER);
  assert.deepEqual([b.docInfo, b.found, b.terms, b.pages, b.known, b.scope], [true, true, ["kim", "lee"], ["p2"], ORDER, "doc"]);
  assert.deepEqual(mergeScrubs(NO_SCRUBS, OFF, ["kim"], PAGES, ORDER).terms, []); // 켠 것이 없으면 말을 싣지 않는다
  assert.equal(mergeScrubs(NO_SCRUBS, OFF, ["kim"], PAGES, ORDER), NO_SCRUBS);
  assert.deepEqual([touches(b, "p2"), touches(b, "p3"), touches(b, "p9")], [true, false, true]); // p9 = 적용 뒤 끼운 쪽(위험 12)
  // 끌 수 없다: 꺼진 선택으로 다시 합쳐도 켜진 채
  const c = mergeScrubs(b, OFF, ["kim", "lee"], PAGES, ORDER);
  assert.deepEqual([c.docInfo, c.found, c.altText, c.attachments], [true, true, false, false]);
  // 첨부를 켜면 첨부 쪽도 든다(겹침 없이)
  const d = mergeScrubs(b, { ...OFF, attachments: true }, ["kim"], { found: ["p2"], attachments: ["p2", "p3"] }, ORDER);
  assert.deepEqual(d.pages, ["p2", "p3"]);
});

test("mergeScrubs: docInfo·altText 만 켜면 건드리는 쪽이 없다(화소를 바꾸지 않음 — D25)", () => {
  const s = mergeScrubs(NO_SCRUBS, { ...OFF, docInfo: true, altText: true }, ["kim"], PAGES, ["p1"]);
  assert.deepEqual(s.pages, []);
  assert.equal(touches(s, "p9"), false);
  assert.equal(anyScrub(s), true);
});

test("isScrubs: 열쇠가 빠지거나 scope 가 틀리면 거짓", () => {
  assert.equal(isScrubs(NO_SCRUBS), true);
  assert.equal(isScrubs(mergeScrubs(NO_SCRUBS, { ...OFF, found: true }, ["kim"], PAGES, ["p1"])), true);
  assert.equal(isScrubs({ docInfo: true }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, scope: "all" }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, extra: 1 }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, found: 1 }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, terms: [1] }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, pages: [3] }), false);
  assert.equal(isScrubs({ ...NO_SCRUBS, known: "p1" }), false);
  assert.equal(isScrubs(null), false);
  assert.equal(isScrubs([]), false);
  // 말 수 상한(REMNANT_TERMS_MAX — 계획 D15 와 같은 수)
  assert.equal(isScrubs({ ...NO_SCRUBS, terms: Array<string>(REMNANT_TERMS_MAX).fill("x") }), true);
  assert.equal(isScrubs({ ...NO_SCRUBS, terms: Array<string>(REMNANT_TERMS_MAX + 1).fill("x") }), false);
});

test("sameScrubs: 값이 같으면 참(이력에 빈 칸을 만들지 않으려고)", () => {
  const a = mergeScrubs(NO_SCRUBS, { ...OFF, found: true }, ["kim"], PAGES, ["p1", "p2"]);
  const b = mergeScrubs(NO_SCRUBS, { ...OFF, found: true }, ["kim"], PAGES, ["p1", "p2"]);
  assert.equal(sameScrubs(a, b), true);
  assert.equal(sameScrubs(a, { ...b, terms: ["lee"] }), false);
  assert.equal(sameScrubs(a, { ...b, known: ["p1"] }), false);
  assert.equal(sameScrubs(a, NO_SCRUBS), false);
});

const S3 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const OTHER = { id: "b", name: "b.pdf", byteLength: 10, pageCount: 1 };

/** a:0 에만 적용 영역 */
function appliedDoc(): DocState {
  const added = addRedaction(S3, "a:0", [10, 10, 50, 50])!;
  return markApplied(added.state, { "a:0": [added.id] });
}
const withFound = (s: DocState): DocState => ({ ...s, scrubs: mergeScrubs(s.scrubs, { ...OFF, found: true }, ["kim"], { found: ["a:1"], attachments: ["a:2"] }, s.order) });

test("scrubsInEffect·carryScrubs·previewScrubs (D25 ④)", () => {
  const on = withFound(appliedDoc());
  const noApplied = withFound(S3);
  assert.equal(scrubsInEffect(on), true);
  // 효력 = anyScrub(최종 고침 판정 1): 적용 영역이 없어도 켜진 것이 있으면 효력이 있다(적용 영역이 있던 쪽을 지운 문서). 앱은 [적용] 커밋만 켠다
  assert.equal(scrubsInEffect(noApplied), true);
  assert.equal(scrubsInEffect(subsetState(noApplied, ["a:1"])), true);
  assert.equal(scrubsInEffect(S3), false); // 켜진 것이 없으면 효력이 없다(16-①)
  assert.equal(subsetState(S3, ["a:1"]).scrubs, NO_SCRUBS);
  assert.equal(subsetState(on, ["a:1"]).scrubs.scope, "subset");
  assert.equal(scrubsInEffect(subsetState(on, ["a:1"])), true); // 떼어 낸 상태에는 영역이 없어도 효력이 있다
  assert.equal(carryScrubs(subsetState(on, ["a:1", "a:2"])).scope, "subset"); // 이미 subset 이면 그대로
  const pv = previewState(on, "a:1");
  assert.deepEqual([pv.scrubs.scope, pv.scrubs.docInfo, scrubsInEffect(pv)], ["preview", false, true]);
  assert.deepEqual(previewState(pv, "a:1").scrubs, pv.scrubs); // 다시 불러도 같다(엔진 buildPreview)
  assert.equal(previewState(on, "a:2").scrubs, NO_SCRUBS); // pages 에 있지 않고 known 에 있는 쪽
  assert.equal(previewState(S3, "a:1").scrubs, NO_SCRUBS);
  assert.equal(previewState(noApplied, "a:1").scrubs.scope, "preview");
  const inserted = insertSource(on, OTHER, 0); // 적용 뒤 다른 문서의 쪽을 끼움(새 PageId)
  const newId = inserted.order[0]!;
  assert.equal(previewState(inserted, newId).scrubs.scope, "preview"); // 모르는 쪽 → 건드리는 쪽
  assert.equal(previewScrubs(inserted, "a:2"), NO_SCRUBS);
});

test("scrubKeyOn(D25 ②): 효력이 있고 건드리는 쪽만 \"s\" + 깃발 + 해시 16자, 말은 들지 않는다", () => {
  const on = withFound(appliedDoc());
  const key = scrubKeyOn(on, "a:1");
  assert.match(key, /^sf[0-9a-f]{16}$/);
  assert.equal(key.includes("kim"), false);
  assert.equal(scrubKeyOn(on, "a:2"), "");
  assert.equal(scrubKeyOn(S3, "a:1"), "");
  assert.equal(scrubKeyOn(withFound(S3), "a:1"), key); // 효력 = anyScrub — 적용 영역 유무와 무관(최종 고침 판정 1)
  const other = { ...on, scrubs: { ...on.scrubs, terms: ["lee"] } };
  assert.notEqual(scrubKeyOn(other, "a:1"), key);
  const both = { ...on, scrubs: { ...on.scrubs, attachments: true } };
  assert.match(scrubKeyOn(both, "a:1"), /^sfa[0-9a-f]{16}$/);
  const onlyA = { ...on, scrubs: { ...on.scrubs, found: false, attachments: true } };
  assert.match(scrubKeyOn(onlyA, "a:1"), /^sa[0-9a-f]{16}$/);
});

test("termsHash(최종 고침 M6): 같은 말 배열은 기억한 값(WeakMap — 겉으로는 같은 값), 내용이 같은 다른 배열도 같은 값", () => {
  const terms = ["kim7731", "hong"];
  const a = termsHash(terms);
  assert.equal(termsHash(terms), a);
  assert.equal(termsHash([...terms]), a);
  assert.notEqual(termsHash(["kim7731"]), a);
});
