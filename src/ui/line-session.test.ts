import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo } from "../core/line-info.ts";
import { createLineSession } from "./line-session.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const LINE: LineInfo = lineInfoOf({ line: 3, print: "0".repeat(16), text: "가격: 12,000원", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });

function counted() {
  const s = createLineSession();
  let calls = 0;
  const off = s.subscribe(() => void calls++);
  return { s, calls: () => calls, off };
}

test("openLayer·focus·closeLayer 가 알리고 값이 바뀐다", () => {
  const { s, calls } = counted();
  assert.equal(s.layer(), null);
  assert.equal(s.focused(), null);
  s.openLayer("p1", 4);
  assert.equal(s.layer(), "p1");
  assert.equal(s.focused(), 4);
  assert.equal(calls(), 1);
  s.focus(7);
  assert.equal(s.focused(), 7);
  assert.equal(calls(), 2);
  s.focus(7); // 같은 값이면 알리지 않는다
  assert.equal(calls(), 2);
  s.closeLayer();
  assert.equal(s.layer(), null);
  assert.equal(s.focused(), null);
  assert.equal(calls(), 3);
  s.closeLayer(); // 이미 닫혔으면 알리지 않는다
  assert.equal(calls(), 3);
});

test("openLayer 에 포커스가 없으면 null", () => {
  const s = createLineSession();
  s.openLayer("p1");
  assert.equal(s.focused(), null);
});

test("start 는 줄의 지금 글로 editing 을 시작한다", () => {
  const { s, calls } = counted();
  s.start("p1", LINE);
  assert.deepEqual(s.get(), { page: "p1", line: LINE, text: LINE.text, status: "editing", judgement: null, stale: false, progress: null, awaiting: null });
  assert.equal(calls(), 1);
});

test("patch 는 주어진 필드만 바꾸고, 같은 값이면 알리지 않는다", () => {
  const { s, calls } = counted();
  s.start("p1", LINE);
  const before = s.get()!;
  s.patch({ text: "가격: 13,000원", status: "judging" });
  const after = s.get()!;
  assert.equal(calls(), 2);
  assert.equal(after.text, "가격: 13,000원");
  assert.equal(after.status, "judging");
  assert.equal(after.line, before.line);
  assert.equal(after.page, "p1");
  assert.equal(after.judgement, null);
  s.patch({ text: "가격: 13,000원" });
  assert.equal(calls(), 2);
  assert.equal(s.get(), after);
  s.patch({ progress: { next: 1, total: 4 } });
  assert.equal(calls(), 3);
  // 진행은 값으로 견준다(같은 수치의 새 객체는 알리지 않는다)
  s.patch({ progress: { next: 1, total: 4 } });
  assert.equal(calls(), 3);
});

test("초안이 없으면 patch 는 아무것도 하지 않는다", () => {
  const { s, calls } = counted();
  s.patch({ text: "x" });
  assert.equal(s.get(), null);
  assert.equal(calls(), 0);
});

test("end 뒤 get() 은 null", () => {
  const { s, calls } = counted();
  s.start("p1", LINE);
  s.end();
  assert.equal(s.get(), null);
  assert.equal(calls(), 2);
  s.end();
  assert.equal(calls(), 2);
});

test("closeLayer 는 고치는 중이어도 층만 닫는다(초안은 남는다)", () => {
  const s = createLineSession();
  s.openLayer("p1", 3);
  s.start("p1", LINE);
  s.closeLayer();
  assert.equal(s.layer(), null);
  assert.notEqual(s.get(), null);
});

test("구독 해제 뒤에는 불리지 않는다", () => {
  const { s, calls, off } = counted();
  off();
  s.openLayer("p1");
  s.start("p1", LINE);
  assert.equal(calls(), 0);
});

test("snapshot 은 바뀔 때만 새 객체(useSyncExternalStore 용)", () => {
  const s = createLineSession();
  const a = s.snapshot();
  assert.equal(s.snapshot(), a);
  s.openLayer("p1", 1);
  const b = s.snapshot();
  assert.notEqual(b, a);
  assert.deepEqual(b, { layer: "p1", focused: 1, draft: null });
});

// 과제 12 수정 2(과제 13 준비): 비동기로 이어지는 곳(판정·끝내기 응답)이 "아직 같은 초안인가"를 묻는 도우미
test("start 는 초안 표지를 돌려주고, holds 는 그 초안이 아직 살아 있을 때만 참(patch 로는 바뀌지 않는다)", () => {
  const s = createLineSession();
  const a = s.start("p1", LINE);
  assert.equal(s.holds(a), true);
  s.patch({ text: "새 글" });
  assert.equal(s.holds(a), true, "patch 뒤에도 같은 초안");
  const b = s.start("p1", LINE);
  assert.notEqual(a, b);
  assert.equal(s.holds(a), false, "다시 시작하면 앞 표지는 거짓(같은 줄이어도)");
  assert.equal(s.holds(b), true);
  s.end();
  assert.equal(s.holds(b), false);
});

test("key: 살아 있는 초안의 표지(없으면 null) — holds 와 같은 값", () => {
  const s = createLineSession();
  assert.equal(s.key(), null);
  const k = s.start("p1", LINE);
  assert.equal(s.key(), k);
  assert.equal(s.holds(s.key()!), true);
  s.end();
  assert.equal(s.key(), null);
});

test("ended: 마지막 초안이 어떻게 끝났는가 — 끝내기로 닫으면 done, 그 밖(Esc·원래대로·문서 바뀜)은 dropped, 새로 시작하면 null(과제 13 수정 1 I1)", () => {
  const s = createLineSession();
  assert.equal(s.ended(), null);
  s.start("p1", LINE);
  s.end("done");
  assert.equal(s.ended(), "done");
  s.start("p1", LINE);
  assert.equal(s.ended(), null, "시작하면 지난 결과를 지운다");
  s.end();
  assert.equal(s.ended(), "dropped", "기본은 버림");
});

test("초안의 format 이 patch 로 바뀌고 스냅숏에 남는다 — 들어갈 때는 그 줄의 지금 서식, 같은 서식이면 알리지 않고, undefined 로 걷을 수 있다 (4단계 B 과제 10)", () => {
  const { s, calls } = counted();
  s.start("p1", { ...LINE, format: { bold: true } });
  assert.deepEqual(s.get()!.format, { bold: true }, "들어갈 때 줄의 서식");
  const n = calls();
  s.patch({ format: { bold: true, color: "#ff0000" } });
  assert.deepEqual(s.snapshot().draft!.format, { bold: true, color: "#ff0000" });
  assert.equal(calls(), n + 1);
  s.patch({ format: { color: "#ff0000", bold: true } });
  assert.equal(calls(), n + 1, "값이 같은 서식은 바뀜이 아니다");
  s.patch({ format: undefined });
  assert.equal(s.get()!.format, undefined);
  assert.equal(calls(), n + 2);
  s.patch({ text: "x" });
  assert.equal(s.get()!.format, undefined, "다른 필드의 patch 는 서식을 건드리지 않는다");
  s.start("p1", LINE);
  assert.equal(Object.hasOwn(s.get()!, "format"), false, "서식이 없는 줄은 format 키가 없다");
});

test("초안의 font(글꼴 선택 — 4단계 C 과제 11): patch 로 담고, 같은 값이면 알리지 않고, undefined 로 걷는다. 들어갈 때는 없다", () => {
  const { s, calls } = counted();
  s.start("p1", LINE);
  assert.equal(Object.hasOwn(s.get()!, "font"), false);
  const n = calls();
  s.patch({ font: { key: "owned:serif-400", tag: "imported", name: "나눔명조" } });
  assert.deepEqual(s.get()!.font, { key: "owned:serif-400", tag: "imported", name: "나눔명조" });
  assert.equal(calls(), n + 1);
  s.patch({ font: { key: "owned:serif-400", tag: "imported", name: "나눔명조" } });
  assert.equal(calls(), n + 1, "값이 같은 선택은 바뀜이 아니다");
  s.patch({ font: { key: "owned:serif-400", tag: "fallback", name: "나눔명조" } });
  assert.equal(calls(), n + 2, "갈래가 다르면 바뀜");
  s.patch({ font: undefined });
  assert.equal(s.get()!.font, undefined);
  assert.equal(calls(), n + 3);
  s.patch({ font: undefined });
  assert.equal(calls(), n + 3, "이미 없으면 바뀜이 아니다");
});

test("초안의 fontSlots(고를 때의 조각 열쇠 — 과제 11 수정 2 I2): 값으로 견준다(같은 열쇠 목록이면 알리지 않는다), undefined 로 걷는다", () => {
  const { s, calls } = counted();
  s.start("p1", LINE);
  const n = calls();
  s.patch({ fontSlots: ["A"] });
  assert.equal(calls(), n + 1);
  s.patch({ fontSlots: ["A"] });
  assert.equal(calls(), n + 1, "같은 목록");
  s.patch({ fontSlots: ["A", "B"] });
  assert.equal(calls(), n + 2);
  s.patch({ fontSlots: undefined });
  assert.equal(s.get()!.fontSlots, undefined);
  assert.equal(calls(), n + 3);
});
