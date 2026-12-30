import { test } from "node:test";
import assert from "node:assert/strict";
import { createLineFocusRequest, LINE_FOCUS_REQUEST_MS } from "./line-focus-request.ts";

test("속성 패널의 쪽 항목: 그 쪽에 한 번만 건네고, 다른 쪽·오래된 요청은 건네지 않는다", () => {
  let now = 1000;
  const req = createLineFocusRequest(() => now);
  let calls = 0;
  req.subscribe(() => void (calls += 1));
  assert.equal(req.take("a:0"), false);
  req.ask("a:1");
  assert.equal(calls, 1);
  assert.equal(req.take("a:0"), false);
  assert.equal(req.take("a:1"), true);
  assert.equal(req.take("a:1"), false);
  req.ask("a:2");
  now += LINE_FOCUS_REQUEST_MS + 1;
  assert.equal(req.take("a:2"), false);
});

test("pending: 그 쪽에 건넬 요청이 있는가(가져가지 않는다)", () => {
  const req = createLineFocusRequest(() => 0);
  req.ask("a:1");
  assert.equal(req.pending("a:1"), true);
  assert.equal(req.pending("a:1"), true);
  assert.equal(req.pending("a:0"), false);
});

test("요청 뒤 사용자 조작(누르기·키·포커스 이동)이 있으면 요청을 버리고 알린다 — 남은 요청이 나중에 포커스를 가져가지 않게(과제 14 재검토 m1 — 과제 16)", () => {
  for (const type of ["pointerdown", "keydown", "focusin"]) {
    const events = new EventTarget();
    const req = createLineFocusRequest(() => 0, events);
    let calls = 0;
    req.subscribe(() => void (calls += 1));
    req.ask("a:1");
    events.dispatchEvent(new Event(type));
    assert.equal(req.pending("a:1"), false, type);
    assert.equal(calls, 2, type); // ask 와 버림
    // 버린 뒤 다시 묻으면 다시 남는다(앞 감시는 풀렸다)
    req.ask("a:1");
    assert.equal(req.take("a:1"), true, type);
    events.dispatchEvent(new Event(type)); // 가져간 뒤의 조작은 아무것도 하지 않는다
    assert.equal(calls, 4, type); // 다시 묻기·가져가기의 알림 둘, 그 뒤 조작은 알리지 않는다
  }
});

test("take 도 알린다 — 가져간 뒤 pending 이 거짓이 된 것을 구독자가 알아야 같은 쪽을 다시 물을 때 다시 그린다(과제 16 브라우저 확인: 같은 항목을 두 번째 누르면 포커스가 가지 않았다)", () => {
  const req = createLineFocusRequest(() => 0);
  let calls = 0;
  req.subscribe(() => void (calls += 1));
  req.ask("a:1");
  assert.equal(req.take("a:1"), true);
  assert.equal(calls, 2);
  assert.equal(req.take("a:1"), false);
  assert.equal(calls, 2); // 가져갈 것이 없으면 알리지 않는다
});
