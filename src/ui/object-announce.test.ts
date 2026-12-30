import { test } from "node:test";
import assert from "node:assert/strict";
import { initialSeen, planAnnouncement, type AnnounceInput } from "./object-announce.ts";

const base: AnnounceInput = { status: null, error: null, tool: "select", docKey: "d1", blocked: null, focusInTools: false, quietStatus: false };

test("planAnnouncement: 새 상태 알림은 읽고, 처음부터 있던 알림은 읽지 않는다", () => {
  const seen = initialSeen({ ...base, status: { seq: 3, text: "옛 알림" } });
  const r = planAnnouncement(seen, { ...base, status: { seq: 4, text: "바꿨습니다: 사각형" } });
  assert.deepEqual(r.texts, ["바꿨습니다: 사각형"]);
  assert.deepEqual(r.retract, []);
  assert.deepEqual(planAnnouncement(seen, { ...base, status: { seq: 3, text: "옛 알림" } }).texts, []);
});

test("planAnnouncement: 숫자 칸이 낸 상태 알림(quietStatus)은 읽지 않는다 — 칸 자체가 값을 읽는다", () => {
  const seen = initialSeen(base);
  const r = planAnnouncement(seen, { ...base, status: { seq: 1, text: "바꿨습니다: 사각형" }, quietStatus: true });
  assert.deepEqual(r.texts, []);
  assert.equal(r.seen.status, 1);
});

test("planAnnouncement: 롤백 알림이 오면 앞서 낸 그 상태 알림을 거둔다(아직 읽히지 않았으면 빠진다)", () => {
  const s1 = planAnnouncement(initialSeen(base), { ...base, status: { seq: 1, text: "넣었습니다: 이미지" } });
  const s2 = planAnnouncement(s1.seen, { ...base, status: { seq: 1, text: "넣었습니다: 이미지" }, error: { seq: 1, text: "되돌렸습니다" } });
  assert.deepEqual(s2.retract, ["넣었습니다: 이미지"]);
  assert.deepEqual(s2.texts, ["되돌렸습니다"]);
  // 같은 차례에 함께 오면 상태 알림은 넣지 않는다
  const both = planAnnouncement(initialSeen(base), { ...base, status: { seq: 1, text: "넣었습니다: 이미지" }, error: { seq: 1, text: "되돌렸습니다" } });
  assert.deepEqual(both.texts, ["되돌렸습니다"]);
});

test("planAnnouncement: 도구 바뀜은 마지막 것만 — 앞서 읽으려던 도구 이름을 거둔다. 포커스가 도구 줄 안이면 읽지 않는다", () => {
  const a = planAnnouncement(initialSeen(base), { ...base, tool: "rect" });
  assert.deepEqual(a.texts, ["사각형 도구"]);
  const b = planAnnouncement(a.seen, { ...base, tool: "ellipse" });
  assert.deepEqual(b.retract, ["사각형 도구"]);
  assert.deepEqual(b.texts, ["타원 도구"]);
  const c = planAnnouncement(b.seen, { ...base, tool: "line", focusInTools: true });
  assert.deepEqual(c.texts, []);
  // 문서가 바뀌어 도구가 처음 값으로 돌아간 것은 읽지 않는다
  assert.deepEqual(planAnnouncement(b.seen, { ...base, tool: "select", docKey: "d2" }).texts, []);
});

test("planAnnouncement: 도구 줄에 포커스가 있을 때 막힘이 시작되면 그 까닭을 한 번 읽는다", () => {
  const s = initialSeen({ ...base, focusInTools: true });
  const r = planAnnouncement(s, { ...base, focusInTools: true, blocked: "끼워 넣는 동안…" });
  assert.deepEqual(r.texts, ["끼워 넣는 동안…"]);
  assert.deepEqual(planAnnouncement(r.seen, { ...base, focusInTools: true, blocked: "끼워 넣는 동안…" }).texts, []);
  // 포커스가 도구 줄 밖이면(패널·문서) 읽지 않는다 — 막힌 동작을 하면 그때 까닭을 읽는다
  assert.deepEqual(planAnnouncement(s, { ...base, blocked: "끼워 넣는 동안…" }).texts, []);
  // 처음 연 문서가 보기 전용인 것(문서 바뀜)은 읽지 않는다
  assert.deepEqual(planAnnouncement(s, { ...base, focusInTools: true, blocked: "보기 전용", docKey: "d2" }).texts, []);
});
