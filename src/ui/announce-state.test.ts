// 앱 수준 상태 알림의 문구 고르기(최종 검토 Minor 2·8): 바탕 문구, 일회성 알림, 조용히 비우기
import { test } from "node:test";
import assert from "node:assert/strict";
import { AnnounceBatcher, announce, announcedText, initialAnnounce, quiet, retract, withBase } from "./announce-state.ts";

test("일회성 알림은 바탕 문구를 가리고, 같은 문구여도 번호(nonce)가 올라 다시 읽힌다", () => {
  let s = initialAnnounce("a.pdf 문서를 열었습니다.");
  assert.equal(announcedText(s), "a.pdf 문서를 열었습니다.");
  s = announce(s, "모든 쪽을 지울 수는 없습니다");
  const first = s.nonce;
  assert.equal(announcedText(s), "모든 쪽을 지울 수는 없습니다");
  s = announce(s, "모든 쪽을 지울 수는 없습니다");
  assert.equal(s.nonce, first + 1);
});

test("Minor 8: 조용히 비우기 — 남은 알림(찾기 문구)을 지우되 바탕 문구를 다시 읽히지 않는다(빈 문구). 다음 알림은 그대로 읽힌다", () => {
  let s = announce(initialAnnounce("a.pdf 문서를 열었습니다."), "27건을 찾았습니다.");
  s = quiet(s);
  assert.equal(announcedText(s), "");
  s = announce(s, "3쪽을 삭제했습니다");
  assert.equal(announcedText(s), "3쪽을 삭제했습니다");
});

test("바탕 문구가 바뀌면 일회성 알림·조용히는 버리고 새 바탕 문구", () => {
  let s = quiet(announce(initialAnnounce("a"), "x"));
  s = withBase(s, "b");
  assert.equal(announcedText(s), "b");
  assert.equal(withBase(s, "b"), s);
  // 바탕 문구가 막 바뀐 뒤(남은 알림 없음)의 조용히는 아무것도 하지 않는다 — 새 바탕 문구(「파일을 읽는 중」 등)를 가리지 않는다
  assert.equal(quiet(s), s);
});

/** 손으로 흘리는 가짜 시계 */
function fakeTimers() {
  let now = 0;
  let seq = 0;
  const due = new Map<number, { at: number; cb: () => void }>();
  return {
    timers: {
      set: (cb: () => void, ms: number) => {
        due.set(++seq, { at: now + ms, cb });
        return seq;
      },
      clear: (h: unknown) => void due.delete(h as number),
    },
    advance(ms: number) {
      now += ms;
      for (const [h, t] of [...due].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at > now) continue;
        due.delete(h);
        t.cb();
      }
    },
  };
}

function batcherLog() {
  const clock = fakeTimers();
  const log: string[] = [];
  const b = new AnnounceBatcher(100, (t) => log.push(t), () => log.push("(비움)"), clock.timers);
  return { b, log, clock };
}

test("3단계 지적 3·4: 같은 100ms 묶음에 온 글은 덮지 않고 이어 붙여 한 번에 읽는다", () => {
  const { b, log, clock } = batcherLog();
  b.push("A");
  clock.advance(30);
  b.push("B");
  clock.advance(70);
  assert.deepEqual(log, ["(비움)", "A B"]);
});

test("3단계 지적 3·4: 같은 묶음 안의 같은 글은 한 번만", () => {
  const { b, log, clock } = batcherLog();
  b.push("A");
  clock.advance(30);
  b.push("A");
  clock.advance(100);
  assert.deepEqual(log, ["(비움)", "A"]);
});

test("묶음이 읽힌 뒤 온 글은 새 묶음이다(같은 글도 다시 읽힌다). 묶음은 첫 글에서 100ms — 뒤의 글이 늦추지 않는다", () => {
  const { b, log, clock } = batcherLog();
  b.push("A");
  clock.advance(60);
  b.push("B");
  clock.advance(40);
  assert.deepEqual(log, ["(비움)", "A B"], "첫 글에서 100ms 에 읽는다");
  b.push("A");
  clock.advance(100);
  assert.deepEqual(log, ["(비움)", "A B", "(비움)", "A"]);
});

test("빈 글은 묶음을 버리고 바로 비운다(진행 문구를 물릴 때)", () => {
  const { b, log, clock } = batcherLog();
  b.push("A");
  clock.advance(30);
  b.push("");
  clock.advance(200);
  assert.deepEqual(log, ["(비움)", "(비움)"]);
});

test("3단계 지적 4·6: retract — 남은 일회성 알림이 걷는 글 가운데 하나일 때만 비운다(빈 문구, 바탕 문구로 돌아가지 않음)", () => {
  const s = announce(initialAnnounce("a.pdf 문서를 열었습니다."), "b.pdf 넣는 중.");
  assert.equal(announcedText(retract(s, ["b.pdf 읽는 중.", "b.pdf 넣는 중."])), "");
  const later = announce(s, "b.pdf 의 쪽 3개를 2번째 자리에 넣었습니다");
  assert.equal(announcedText(retract(later, ["b.pdf 넣는 중."])), "b.pdf 의 쪽 3개를 2번째 자리에 넣었습니다", "다른 알림이 이미 덮었으면 그 글은 그대로");
  assert.equal(retract(later, []), later, "걷을 글이 없으면 그대로");
});

test("과제 0 검토 M2: withdraw 는 기다리는 묶음에서 그 글만 뺀다 — 같은 묶음의 다른 글(⌘S 의 막힌 이유)은 읽힌다", () => {
  const { b, log, clock } = batcherLog();
  b.push("내려받을 수 없습니다");
  clock.advance(10);
  b.push("b.pdf 넣는 중.");
  clock.advance(20);
  b.withdraw(["b.pdf 넣는 중."], true);
  clock.advance(100);
  assert.deepEqual(log, ["(비움)", "내려받을 수 없습니다"]);
});

test("과제 0 재검토 R-M1: withdraw 는 그 넣기의 진행 문구를 모두 뺀다 — 취소 뒤에 「읽는 중」이 읽히지 않는다", () => {
  const { b, log, clock } = batcherLog();
  b.push("b.pdf 읽는 중.");
  clock.advance(10);
  b.push("내려받을 수 없습니다");
  clock.advance(10);
  b.push("b.pdf 넣는 중.");
  clock.advance(20);
  b.withdraw(["b.pdf 읽는 중.", "b.pdf 넣는 중."], true);
  clock.advance(100);
  assert.deepEqual(log, ["(비움)", "내려받을 수 없습니다"]);
});

test("과제 0 검토 M2: withdraw 로 묶음이 비면 묶음을 버리고 비운다. 기다리는 묶음이 없으면 clearIdle 일 때만 보이는 글을 비운다", () => {
  const { b, log, clock } = batcherLog();
  b.push("b.pdf 넣는 중.");
  clock.advance(30);
  b.withdraw(["b.pdf 넣는 중."], true);
  clock.advance(200);
  assert.deepEqual(log, ["(비움)", "(비움)"]);
  b.push("A");
  clock.advance(100);
  b.withdraw(["A"], false);
  assert.deepEqual(log, ["(비움)", "(비움)", "(비움)", "A"], "다른 알림이 남아 있으면(clearIdle 거짓) 그대로");
  b.withdraw(["A"], true);
  assert.deepEqual(log, ["(비움)", "(비움)", "(비움)", "A", "(비움)"]);
});

test("과제 0 재검토 R-M1: retract 는 걷은 글 목록과 함께 걷기 번호를 올린다(LiveStatus 가 번호가 바뀔 때만 묶음에서 뺀다)", () => {
  const s = announce(initialAnnounce("a.pdf 문서를 열었습니다."), "b.pdf 넣는 중.");
  const r = retract(s, ["b.pdf 읽는 중.", "b.pdf 넣는 중."]);
  assert.deepEqual([r.withdrawn, r.withdrawNonce], [["b.pdf 읽는 중.", "b.pdf 넣는 중."], s.withdrawNonce + 1]);
  const other = announce(s, "다른 알림");
  const r2 = retract(other, ["b.pdf 넣는 중."]);
  assert.equal(r2.withdrawNonce, other.withdrawNonce + 1, "덮인 뒤에도 묶음에서는 뺀다");
  assert.equal(announcedText(r2), "다른 알림");
});
