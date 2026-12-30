// 5단계 B3 최종 고침(앱 M-5·M-6·M-2): 찾은 곳이 없어 막힌 단추에도 까닭, 찾기 단추는 필요한 조각만 구독, 가리기 패널의 켠 지우기 줄.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIND_MARK_TEXT } from "../app/redact-find-text.ts";
import { scrubsOnText } from "../app/redact-remnant-text.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { makeOpenDoc } from "../app/test-support/open-doc.ts";
import { openedStore } from "../app/test-support/object-fixtures.ts";
import { findMarkSlice, findMarkView } from "./find-mark-view.ts";

test("M-5: 찾은 곳이 없어 막힌(none) 단추의 제목에 까닭", () => {
  const b = findMarkView({ kind: "idle", run: 0 }, "none", null, false).button;
  assert.equal(b.title, `${FIND_MARK_TEXT.button} — ${FIND_MARK_TEXT.noneWhy}`);
});

test("M-6: findMarkSlice 는 찾기 단추가 쓰는 값이 같으면 앞 조각을 그대로 돌려준다(쪽 넘김 등에는 다시 그리지 않는다)", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const a = findMarkSlice(store.getState(), null);
  const moved = { ...store.getState(), view: { ...store.getState().view, currentPage: 2 } };
  assert.equal(findMarkSlice(moved, a), a);
  const other = { ...moved, findMark: { kind: "idle" as const, run: 9 } };
  assert.notEqual(findMarkSlice(other, a), a);
});

test("M-2: 켠 지우기 줄 — 켠 것이 없으면 null, 있으면 이름만(말 없음)", () => {
  assert.equal(scrubsOnText(NO_SCRUBS), null);
  const t = scrubsOnText({ ...NO_SCRUBS, docInfo: true, found: true, terms: ["hong"] });
  assert.ok(t !== null && t.includes("문서 정보 지우기") && t.includes("찾은 것 지우기") && !t.includes("hong"), t ?? "");
});
